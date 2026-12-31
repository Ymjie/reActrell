#!/usr/bin/env python3
"""Paired Pi runs. Each attempt gets its own project; the grader stays in cases/."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
CASES = ROOT / 'cases'
SCRATCH = ROOT / '.tmp' / 'eval-runs'
PROVIDER, MODEL = 'magpie', 'icompify/qwen4-35b'
BOARD = '11-board-replay'
REPLAY_ARMS = ('original', 'localized', 'auto_recall')
ADAPTER_ARMS = ('reactrell', 'seeded', *REPLAY_ARMS)
ARMS = ('baseline', 'skill', 'reactrell', 'passive', 'seeded', *REPLAY_ARMS)
SEED = 'request-history@1'
REPLAY = 'replay-acceptance-coverage@1'
FIXTURE = ROOT / 'evals/fixtures/board-method'
KIOSK = '14-ticket-kiosk'
PROMPT = ('Read task.md and deliver the requested change. Work only inside this project. '
          'Do not look for any external tests or answers. Report the result.')
TOKEN_FIELDS = ('totalTokens', 'input', 'output', 'cacheRead', 'cacheWrite')


def prepare(source, dest, arm, hidden=True):
    if arm not in ARMS:
        raise ValueError(arm)
    excluded = ['solution', 'verify.mjs'] if hidden else ['solution']
    shutil.copytree(source, dest, ignore=shutil.ignore_patterns(*excluded))
    if hidden:
        # Older case sheets advertised a verifier that is not part of the handout.
        sheet = dest / 'task.md'
        text = sheet.read_text()
        if 'node verify.mjs' in text:
            sheet.write_text(re.sub(r'(?:Verify with )?`node verify\.mjs[^`]*`[^\n]*', '', text))
    if arm == 'baseline':
        return
    install = ['node', ROOT / 'install.mjs', dest]
    if arm in ADAPTER_ARMS:
        install.append('--pi')
    subprocess.run(install, cwd=ROOT, capture_output=True, check=True, timeout=30)
    entry = dest / '.agents/skills/reactrell/run.mjs'
    if arm in REPLAY_ARMS:
        card = json.loads((FIXTURE / 'card.json').read_text())
        # This cue comes from the source task's title, not the target's answer.
        if arm == 'localized':
            card['on'].append('上线验收')
        args = ['node', entry, 'keep', REPLAY.split('@')[0], '--summary', card['summary'],
                '--file', FIXTURE / 'README.md']
        for cue in card['on']:
            args.extend(['--on', cue])
        subprocess.run(args, cwd=dest, capture_output=True, check=True, timeout=30)
        if arm == 'auto_recall':
            # Simulate the source task's heading only; never use target wording to build the index.
            heading = (CASES / BOARD / 'task.md').read_text().splitlines()[0].lstrip('# ')
            subprocess.run(['node', ROOT / 'evals/build_recall_index.mjs', dest, REPLAY, heading],
                           cwd=dest, check=True, timeout=30, stdout=subprocess.DEVNULL)
    if arm in ('passive', 'seeded'):

        def workshop(*args):
            out = subprocess.check_output(['node', entry, *args], cwd=dest, timeout=30)
            return json.loads(out)

        # Intentionally broad for both positive and negative transfer. Same files in both arms.
        draft = workshop('new', 'request-history', '--summary', '检查同一请求是否被前置请求意外改变',
                         '--on', '缓存串值', '--path', 'src/**/*.mjs',
                         '--avoid', '前置操作本来就应该改变当前结果时不适用')
        for name in ('README.md', 'check.mjs'):
            shutil.copyfile(ROOT / 'examples/request-history' / name, dest / draft['path'] / name)
        workshop('publish', SEED, '--note', 'Generic example; applicability to this project is unverified.')
        workshop('discard', SEED, '--yes')


def pi_command(arm, hidden, case=None, *, sheet_only=False):
    # Explicit paths still work with discovery disabled (Pi 1.12). No global add-ons.
    flags = ['pi', '-p', '--mode', 'json', '--provider', PROVIDER, '--model', MODEL,
             '--no-session', '--approve', '--no-mcp', '--no-context-files', '--no-prompt-templates',
             '--no-extensions', '--no-skills']
    if arm != 'baseline':
        flags += ['--skill', '.agents/skills/reactrell']
    if arm in ADAPTER_ARMS:
        flags += ['--extension', '.pi/extensions/reactrell/index.ts']
    # Preserve the historical kiosk prompt by default. Sheet-only runs measure
    # discovery after a normal read, without repeating the title in the user prompt.
    title = (CASES / case / 'task.md').read_text().splitlines()[0].lstrip('# ') + '。' if case == KIOSK and not sheet_only else ''
    return flags + [title + PROMPT + (' Grading happens separately; no verifier is provided.' if hidden else '')]


def run(cmd, cwd, seconds, env):
    started = time.monotonic()
    with subprocess.Popen(cmd, cwd=cwd, env=env, text=True, errors='replace', stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True) as child:
        try:
            out, err = child.communicate(timeout=seconds)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            out, err = child.communicate()
            return None, out, err, round(time.monotonic() - started, 1)
        return child.returncode, out, err, round(time.monotonic() - started, 1)


def observations(stream, dest, seed=SEED):
    # Never store the raw model stream or tool payloads. Distinguish a guide read from
    # an unrelated record read, and a read before the hint from one after it.
    totals = dict.fromkeys(TOKEN_FIELDS, 0)
    reported = dict.fromkeys(TOKEN_FIELDS, 0)
    turns, reads = 0, set()
    last_stop, error_type = None, None
    for line in stream.split('\n'):
        if not line.strip():
            continue
        event = json.loads(line)
        msg = event.get('message', {})
        if event['type'] == 'message_end' and msg.get('role') == 'assistant':
            turns += 1
            usage = msg.get('usage') or {}
            total = usage.get('totalTokens')
            # Zero-filled error events don't establish a measured zero-cost request.
            if type(total) is int and total > 0:
                for field in TOKEN_FIELDS:
                    value = usage.get(field)
                    if type(value) is int and value >= 0:
                        totals[field] += value
                        reported[field] += 1
            last_stop = msg.get('stopReason')
            if last_stop == 'error':
                # Only retain an error category, never provider payloads or request headers.
                match = re.search(r'\b(?:[45]\d\d|ETIMEDOUT|ECONNRESET|timeout|quota|rate limit|overloaded|aborted|connection error)\b',
                                  str(msg.get('errorMessage', '')), re.I)
                error_type = match[0] if match else 'unspecified provider error'
        if event['type'] == 'tool_execution_start' and event.get('toolName') == 'read':
            path = event['args'].get('path', '')
            reads.add((dest / path).resolve())
    hinted = after = method_read = False
    log = dest / '.actrell/usage.jsonl'
    if log.is_file() and not log.is_symlink():
        for line in log.read_text().splitlines():
            event = json.loads(line)
            if event.get('ref') == seed:
                hinted |= event['event'] == 'hint'
                method_read |= event['event'] == 'read'
                after |= hinted and event['event'] == 'read'
    name, revision = seed.split('@')
    guide = dest / '.actrell/history' / name / revision / 'files/README.md'
    return dict(turns=turns, tokens=totals['totalTokens'] if reported['totalTokens'] else None,
                token_turns=reported['totalTokens'],
                token_breakdown={field: totals[field] if turns and reported[field] == turns else None
                                 for field in TOKEN_FIELDS[1:]},
                stop=last_stop, error_type=error_type if last_stop == 'error' else None,
                hint=hinted, method_read=method_read, read_after_hint=after, guide_requested=guide.resolve() in reads,
                skill_requested=(dest / '.agents/skills/reactrell/SKILL.md').resolve() in reads)


def grade(source, dest, env):
    code, out, err, _ = run(['node', source / 'verify.mjs'], dest, 30, env)
    try:
        result = json.loads(out)
        ok, failures = result['pass'], result['failures']
        if (type(ok) is bool and isinstance(failures, list) and ok == (not failures)
                and code == (0 if ok else 1)):
            return ('pass' if ok else 'fail'), failures
    except (ValueError, TypeError, KeyError):
        pass
    return 'grader_error', [f'exit={code}: {err[-300:]}']


def saved_methods(dest, prior):
    # Inspect metadata with the repository's CLI, not a script in the candidate project.
    if not (dest / '.actrell').is_dir():
        return dict(new_records=[], linked_methods=[])
    try:
        raw = subprocess.check_output(['node', ROOT / 'skills/reactrell/run.mjs', 'list', '--all'],
                                      cwd=dest, stderr=subprocess.DEVNULL, timeout=10)
        catalog = json.loads(raw)
    except (OSError, ValueError, subprocess.SubprocessError):
        return dict(catalog_error=True)
    new = [r for r in catalog['records'] if r['ref'] != prior]
    linked = [r['ref'] for r in new if prior and r['active'] and r['card']['kind'] == 'method'
              and (prior == r['card'].get('from') or prior in r['card']['uses'])]
    return dict(new_records=sorted(r['ref'] for r in new), linked_methods=sorted(linked),
                catalog_error=bool(catalog['errors']))


def attempt(source, dest, arm, hidden, timeout, *, sheet_only=False):
    prepare(source, dest, arm, hidden)
    scratch = dest / '.tmp'
    scratch.mkdir(exist_ok=True)
    env = dict(os.environ, TMPDIR=str(scratch), TEMP=str(scratch), TMP=str(scratch))
    env.pop('NODE_TEST_CONTEXT', None)
    code, out, _, seconds = run(pi_command(arm, hidden, source.name, sheet_only=sheet_only), dest, timeout, env)
    prior = REPLAY if arm in REPLAY_ARMS else SEED if arm in ('seeded', 'passive') else None
    row = dict(pi_exit=code, seconds=seconds, **saved_methods(dest, prior))
    # An interrupted stream can end mid-event. Keep complete observations and the
    # independent usage log, without turning an interrupted run into a completion.
    if code != 0 and out and not out.endswith('\n'):
        prefix, _, tail = out.rpartition('\n')
        try:
            json.loads(tail)
        except ValueError:
            out = prefix
            row['partial_stream'] = True
    try:
        row.update(observations(out, dest, REPLAY if arm in REPLAY_ARMS else SEED))
    except (KeyError, ValueError, TypeError, OSError) as exc:
        row['observation_error'] = type(exc).__name__
    if code is None:
        row['status'] = 'timeout'
    elif code:
        row.update(status='pi_error', diagnostic=row.get('error_type') or f'Pi exit {code}')
    elif 'observation_error' in row:
        row['status'] = 'log_error'
    elif row['stop'] == 'length':
        row['status'] = 'truncated'
    elif row['stop'] != 'stop':
        row.update(status='pi_error', diagnostic=row['error_type'] or 'unexpected stop')
    if 'status' in row:
        # Only inspect data submissions. Never run unfinished candidate code.
        if source.name in (BOARD, KIOSK):
            row['artifact_status'], row['artifact_failures'] = grade(source, dest, env)
        return row
    status, failures = grade(source, dest, env)
    return dict(row, status=status, failures=failures)


def check_manifest(cases):
    raw = (CASES / 'MANIFEST.sha256').read_bytes()
    frozen = {line[66:]: line[:64] for line in raw.decode().splitlines()}
    for case in cases:
        prefix = f'cases/{case}/'
        expected = {p: h for p, h in frozen.items() if p.startswith(prefix)}
        actual = {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                  for p in (CASES / case).rglob('*') if p.is_file()}
        if not expected or actual != expected:
            raise SystemExit(f'Case does not match frozen manifest: {case}')
    return hashlib.sha256(raw).hexdigest()


def main(default_cases=None, default_arms=None, default_repeats=1):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cases', nargs='?', default=default_cases)
    parser.add_argument('arms', nargs='?', default=default_arms or 'baseline,skill,reactrell')
    parser.add_argument('repeats', nargs='?', type=int, default=default_repeats)
    parser.add_argument('--sheet-only', action='store_true', help='omit the kiosk title from the user prompt in every arm')
    args = parser.parse_args()
    cases, arms = (args.cases or '').split(','), args.arms.split(',')
    allowed = {d.name for d in CASES.iterdir() if d.is_dir() and (d / 'verify.mjs').is_file()}
    if not set(cases) <= allowed or not set(arms) <= set(ARMS) or args.repeats < 1:
        parser.error(f'choose case directories and arms from {ARMS}; repeats must be positive')
    if set(arms).intersection(REPLAY_ARMS) and cases != [KIOSK]:
        parser.error(f'{REPLAY_ARMS} require {KIOSK} alone')
    if 'auto_recall' in arms and os.environ.get('REACTRELL_RECALL') == '0':
        parser.error('auto_recall requires task wording recall; unset REACTRELL_RECALL=0')
    hidden = os.environ.get('HIDE_VERIFIER', '1') != '0'
    timeout = int(os.environ.get('PI_TIMEOUT', '420'))
    if timeout < 1:
        parser.error('PI_TIMEOUT must be positive')
    if len(set(arms)) != len(arms) or len(set(cases)) != len(cases):
        parser.error('duplicate case or arm; use repeats instead')
    SCRATCH.mkdir(parents=True, exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix='batch-', dir=SCRATCH))
    manifest = check_manifest([*cases, BOARD] if 'auto_recall' in arms else cases)
    print(folder, flush=True)
    with (folder / 'results.jsonl').open('x') as results:
        for n in range(args.repeats):
            for index, case in enumerate(cases):
                shift = (index + n) % len(arms)
                for arm in arms[shift:] + arms[:shift]:
                    dest = folder / f'{case}__{arm}__{n + 1}'
                    row = dict(case=case, arm=arm, n=n + 1, hidden=hidden, timeout=timeout,
                               model=f'{PROVIDER}/{MODEL}', manifest=manifest, sheet_only=args.sheet_only)
                    row.update(attempt(CASES / case, dest, arm, hidden, timeout, sheet_only=args.sheet_only))
                    print(json.dumps(row, ensure_ascii=False), file=results, flush=True)
                    tokens, turns, counted = (row.get(key) for key in ('tokens', 'turns', 'token_turns'))
                    usage = tokens if counted == turns else f'{tokens} ({counted}/{turns} turns reported)'
                    print(case, arm, n + 1, row['status'], 'tokens:', usage, 'rounds:', turns,
                          'hint:', row.get('hint', '—'), 'read_after_hint:', row.get('read_after_hint', '—'),
                          'guide_requested:', row.get('guide_requested', '—'),
                          'linked_methods:', row.get('linked_methods', '—'),
                          'artifact:', row.get('artifact_status', '—'), flush=True)
                    if row['status'].endswith('_error'):
                        raise SystemExit(f'Run invalid; see {folder}/results.jsonl')


if __name__ == '__main__':
    main()
