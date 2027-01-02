"""Offline checks for the model runner, no Pi or API required."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import compare_usage
import run_budget_transfer as budget
import run_cases as runner


class RunnerTests(unittest.TestCase):
    def setUp(self):
        runner.SCRATCH.mkdir(parents=True, exist_ok=True)
        scratch = tempfile.TemporaryDirectory(dir=runner.SCRATCH)
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.case = runner.CASES / '09-label-batch'

    def test_every_arm_has_the_intended_resources(self):
        prompts = set()
        for arm in runner.ARMS:
            dest = self.root / arm
            runner.prepare(self.case, dest, arm)
            args = runner.pi_command(arm, True)
            prompts.add(args[-1])
            self.assertFalse((dest / 'verify.mjs').exists())
            self.assertFalse((dest / 'solution').exists())
            adapter = arm in ('seeded', 'reactrell', 'original', 'localized')
            for flag, enabled in [('--extension', adapter), ('--skill', arm != 'baseline')]:
                self.assertEqual(flag in args, enabled)
                if enabled:
                    self.assertTrue((dest / args[args.index(flag) + 1]).exists())
            bundle = dest / '.actrell/history/request-history/1/files'
            self.assertEqual(bundle.exists(), arm in ('passive', 'seeded'))
            if bundle.exists():
                for name in ('README.md', 'check.mjs'):
                    self.assertEqual((bundle / name).read_bytes(), (runner.ROOT / 'examples/request-history' / name).read_bytes())
        self.assertEqual(len(prompts), 1)

    def test_kiosk_keeps_same_prompt_and_only_changes_one_cue(self):
        import subprocess
        source = runner.CASES / runner.KIOSK
        prompt = runner.pi_command('baseline', True, runner.KIOSK)[-1]
        self.assertIn('上线验收', prompt)
        self.assertIn('上线验收', (runner.CASES / '11-board-replay/task.md').read_text().splitlines()[0])
        for arm in ('original', 'localized'):
            dest = self.root / arm
            runner.prepare(source, dest, arm)
            self.assertEqual(runner.pi_command(arm, True, runner.KIOSK)[-1], prompt)
            sheet_prompt = runner.pi_command(arm, True, runner.KIOSK, sheet_only=True)[-1]
            self.assertEqual(sheet_prompt, runner.pi_command('baseline', True)[-1])
            bundle = dest / '.actrell/history/replay-acceptance-coverage/1/files'
            self.assertEqual((bundle / 'README.md').read_bytes(), (runner.FIXTURE / 'README.md').read_bytes())
            expected = json.loads((runner.FIXTURE / 'card.json').read_text())
            if arm == 'localized':
                expected['on'].append('上线验收')
            self.assertEqual(json.loads((bundle / 'card.json').read_text()), expected)
            def find(text):
                raw = subprocess.check_output(['node', '.agents/skills/reactrell/run.mjs', 'find', text, '--auto'], cwd=dest)
                return [r['ref'] for r in json.loads(raw)['matches']]
            self.assertEqual(find(prompt), [] if arm == 'original' else [runner.REPLAY])
            self.assertEqual(find(sheet_prompt), [])
            self.assertEqual(find('修改售票机 README'), [])
            self.assertEqual(find('acceptance replay'), [runner.REPLAY])

    def test_grade_is_external_and_does_not_accept_a_broken_grader(self):
        dest = self.root / 'project'
        runner.prepare(self.case, dest, 'baseline')
        (dest / 'verify.mjs').write_text('console.log(JSON.stringify({pass:true,failures:[]}));')
        self.assertEqual(runner.grade(self.case, dest, os.environ)[0], 'fail')
        (dest / 'verify.mjs').write_text('console.log("bad output");')
        self.assertEqual(runner.grade(dest, dest, os.environ)[0], 'grader_error')

    def test_errors_and_timeouts_are_not_scored(self):
        event = json.dumps({'type': 'message_end', 'message': {
            'role': 'assistant', 'stopReason': 'error', 'errorMessage': 'HTTP 503 private text'}})
        for code, status in [(0, 'pi_error'), (1, 'pi_error'), (None, 'timeout')]:
            with patch.object(runner, 'run', return_value=(code, event, '', 1)), patch.object(runner, 'grade') as grade:
                row = runner.attempt(self.case, self.root / str(code), 'baseline', True, 420)
                self.assertEqual(row['status'], status)
                self.assertNotIn('private text', str(row))
                grade.assert_not_called()

    def test_timed_out_data_submission_is_separate_from_run_success(self):
        with patch.object(runner, 'run', return_value=(None, '', '', 420)), \
                patch.object(runner, 'grade', return_value=('pass', [])):
            row = runner.attempt(runner.CASES / runner.KIOSK, self.root / 'job', 'baseline', True, 420)
            self.assertEqual(row['status'], 'timeout')
            self.assertEqual(row['artifact_status'], 'pass')

    def test_interrupted_replay_keeps_hint_read_and_grade_separate(self):
        source = runner.CASES / runner.KIOSK
        for code, expected in [(None, 'timeout'), (1, 'pi_error'), (0, 'pi_error')]:
            dest = self.root / str(code)
            def interrupted(*args):
                log = dest / '.actrell/usage.jsonl'
                log.write_text(''.join(json.dumps(dict(event=k, ref=runner.REPLAY)) + '\n' for k in ('hint', 'read')))
                path = '.actrell/history/replay-acceptance-coverage/1/files/README.md'
                stream = json.dumps(dict(type='tool_execution_start', toolName='read', args=dict(path=path))) + '\n'
                if code is None:
                    stream += '{"partial":"private text'
                else:
                    stream += json.dumps(dict(type='message_end', message=dict(role='assistant', stopReason='error')))
                return code, stream, 'private text', 42
            with patch.object(runner, 'run', side_effect=interrupted), patch.object(runner, 'grade', return_value=('pass', [])):
                row = runner.attempt(source, dest, 'localized', True, 420)
            self.assertEqual(row['status'], expected)
            self.assertTrue(row['hint'] and row['read_after_hint'] and row['guide_requested'])
            self.assertEqual(row['artifact_status'], 'pass')
            self.assertNotIn('private text', str(row))

    def test_reference_is_distinct_from_a_read_or_an_unrelated_new_record(self):
        import subprocess
        dest = self.root / 'project'
        runner.prepare(runner.CASES / runner.KIOSK, dest, 'original')
        for name, flags in [('linked', ['--uses', runner.REPLAY]), ('limit', ['--limits', runner.REPLAY]),
                            ('other', []), ('gap', ['--uses', runner.REPLAY, '--need'])]:
            subprocess.run(['node', '.agents/skills/reactrell/run.mjs', 'keep', name, '--summary', 'Method', *flags],
                           cwd=dest, input=b'Guide.', capture_output=True, check=True)
        self.assertEqual(runner.saved_methods(dest, runner.REPLAY), {
            'new_records': ['gap@1', 'limit@1', 'linked@1', 'other@1'],
            'linked_methods': ['limit@1', 'linked@1'], 'catalog_error': False})
        self.assertEqual(runner.saved_methods(dest, None)['linked_methods'], [])

    def test_token_accounting_preserves_cache_breakdown_and_missing_usage(self):
        def end(usage, stop='toolUse', role='assistant'):
            return json.dumps(dict(type='message_end', message=dict(role=role, stopReason=stop, usage=usage)))
        good = [end(dict(totalTokens=100, input=30, output=10, cacheRead=40, cacheWrite=20)),
                end(dict(totalTokens=150, input=50, output=20, cacheRead=80, cacheWrite=0, reasoning=12), 'stop')]
        self.assertEqual(runner.observations('', self.root)['tokens'], None)
        full = runner.observations('\n'.join(good + [end(dict(totalTokens=999), role='user')]), self.root)
        self.assertEqual((full['turns'], full['token_turns'], full['tokens']), (2, 2, 250))
        self.assertEqual(full['token_breakdown'], dict(input=80, output=30, cacheRead=120, cacheWrite=20))
        partial = runner.observations('\n'.join(good + [end(dict(totalTokens=0), 'error')]), self.root)
        self.assertEqual((partial['turns'], partial['token_turns'], partial['tokens']), (3, 2, 250))
        self.assertEqual(partial['token_breakdown'], dict.fromkeys(runner.TOKEN_FIELDS[1:]))

    def test_compare_usage_only_compares_cost_of_equally_verified_deliveries(self):
        shared = dict(case=runner.KIOSK, n=1, model='test', manifest='frozen', hidden=True, timeout=420)
        control = dict(shared, arm='original', status='pass', turns=20, tokens=100, token_turns=20,
                       token_breakdown=dict(input=30, output=50, cacheRead=20))
        localized = dict(shared, arm='localized', status='pass', turns=19, tokens=120, token_turns=19,
                         token_breakdown=dict(input=20, output=30, cacheRead=70, cacheWrite=0))
        pair, = compare_usage.compare([control, localized])
        self.assertEqual((pair['round_delta'], pair['token_delta'], pair['token_delta_percent']), (-1, 20, 20.0))
        self.assertEqual(pair['token_breakdown_delta'], dict(input=-10, output=-20, cacheRead=50))
        for change in [dict(status='timeout', artifact_status='pass'), dict(status='pi_error'), dict(token_turns=18)]:
            partial, = compare_usage.compare([control, dict(localized, **change)])
            self.assertNotIn('token_delta', partial)
            if 'status' in change:
                self.assertNotIn('round_delta', partial)
                self.assertEqual(partial['localized']['token_accounting'], 'observed_only')
        different = list(compare_usage.compare([control, dict(localized, sheet_only=True)]))
        self.assertEqual(len(different), 2)
        self.assertTrue(all('token_delta' not in row for row in different))
        with self.assertRaises(ValueError):
            list(compare_usage.compare([control, control]))

    def test_budget_arms_get_identical_published_history_but_not_source_usage(self):
        import subprocess
        learner = self.root / 'learner'
        runner.prepare(runner.CASES / budget.SOURCE, learner, 'reactrell')
        subprocess.run(['node', '.agents/skills/reactrell/run.mjs', 'keep', 'sample', '--summary', 'Method'],
                       cwd=learner, input=b'Guide.', capture_output=True, check=True)
        origin = learner / '.actrell'
        (origin / 'usage.jsonl').write_text('not part of history\n')
        snap, digest = budget.snapshot_history(origin, self.root / 'frozen', 'sample@1')
        (origin / 'history/sample/1/files/README.md').write_text('Changed after snapshot.')
        for arm in budget.ARMS:
            dest = self.root / arm
            budget.copy_history(snap, dest)
            self.assertFalse((dest / '.actrell/usage.jsonl').exists())
            self.assertEqual(list((dest / '.actrell').iterdir()), [dest / '.actrell/history'])
            self.assertEqual((dest / '.actrell/history/sample/1/files/README.md').read_text(), 'Guide.')
        self.assertEqual(len(digest), 64)
        with self.assertRaises(ValueError):
            budget.snapshot_history(origin, self.root / 'unpinned', 'sample')

    def test_budget_cutoff_excludes_only_the_synthetic_zero_usage_abort(self):
        def reply(stop, usage, content=None):
            return json.dumps(dict(type='message_end', message=dict(role='assistant', stopReason=stop,
                                                                   usage=dict(totalTokens=usage), content=content or [])))
        marker = dict(loaded=True, reason='budget_exhausted', rounds=1, tokens=10)
        stream = reply('toolUse', 10) + '\n' + reply('aborted', 0)
        measured, cutoff = budget.cutoff_stream(stream, marker)
        self.assertTrue(cutoff)
        row = dict(runner.observations(measured, self.root), status='budget_exhausted', artifact_status='pass')
        self.assertEqual(budget.budget_result(row, marker, 10, 1), 'pass')
        self.assertEqual(budget.budget_result(dict(row, artifact_status='fail'), marker, 10, 1), 'fail')
        self.assertEqual(budget.budget_result(dict(row, status='timeout'), marker, 10, 1), 'inconclusive')
        self.assertEqual(budget.budget_result(dict(row, status='extra_model_work'), marker, 10, 1), 'inconclusive')
        self.assertEqual(budget.cutoff_stream(stream, dict(marker, reason='over_budget')), (measured, True))
        self.assertEqual(budget.budget_result(dict(row, tokens=9), marker, 10, 1), 'guard_error')
        for tail in [reply('aborted', 1), reply('aborted', 0, [{'type': 'text'}]), reply('error', 0)]:
            full = reply('toolUse', 10) + '\n' + tail
            self.assertEqual(budget.cutoff_stream(full, marker), (full, False))
        self.assertEqual(budget.budget_result(dict(row, tokens=11), marker, 10, 1), 'over_budget')
        self.assertEqual(budget.budget_result(dict(row, tokens=None, token_turns=0), marker, 10, 1), 'unknown_usage')

    def test_only_reads_after_the_seed_hint_count(self):
        folder = self.root / '.actrell'
        folder.mkdir()
        log = folder / 'usage.jsonl'
        def event(kind, ref=runner.SEED):
            return json.dumps({'event': kind, 'ref': ref}) + '\n'
        log.write_text(event('read') + event('hint') + event('read', 'another@1'))
        row = runner.observations('', self.root)
        self.assertTrue(row['hint'])
        self.assertTrue(row['method_read'])
        self.assertFalse(row['read_after_hint'])
        log.write_text(log.read_text() + json.dumps({'event': 'read', 'ref': runner.SEED, 'afterHint': False}) + '\n')
        self.assertFalse(runner.observations('', self.root)['read_after_hint'])
        log.write_text(log.read_text() + event('read'))
        self.assertTrue(runner.observations('', self.root)['read_after_hint'])


if __name__ == '__main__':
    unittest.main()
