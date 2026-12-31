#!/usr/bin/env python3
"""在相同 token／轮次预算下，比较同一份项目历史开启和静音提示。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from run_cases import (CASES, MODEL, PROVIDER, ROOT, SCRATCH, check_manifest,
                       grade, observations, pi_command, prepare, run, saved_methods)

SOURCE, TARGET = '06-reentrant-cache', '08-async-dedupe'
ARMS = ('muted', 'active')
UNMETERED_EVENTS = {'compaction_start', 'compaction_end', 'summarization_retry_attempt_start', 'auto_retry_start'}


def copy_history(history, dest):
    for name in ('history', 'recall'):
        origin = history / name
        if origin.is_symlink():
            raise ValueError(f'expected an ordinary history tree: {origin}')
        if not origin.exists():
            continue
        if not origin.is_dir() or any(not (p.is_file() or p.is_dir()) or p.is_symlink() for p in origin.rglob('*')):
            raise ValueError(f'expected an ordinary history tree: {origin}')
        shutil.copytree(origin, dest / '.actrell' / name)


def snapshot_history(history, folder, ref):
    # Both arms must start from the same bytes, even if the source project changes.
    copy_history(history, folder)
    frozen = folder / '.actrell'
    def workshop(*args):
        return json.loads(subprocess.check_output(['node', ROOT / 'skills/reactrell/run.mjs', *args],
                                                  cwd=folder, timeout=10))
    catalog = workshop('list')
    if catalog['errors'] or [record['ref'] for record in catalog['records']] != [ref]:
        raise ValueError('pin the only active record as name@revision')
    if workshop('show', ref)['card']['kind'] != 'method':
        raise ValueError('the active record must be a verified workshop method snapshot')
    files = [(p.relative_to(frozen).as_posix(), hashlib.sha256(p.read_bytes()).hexdigest())
             for p in sorted(frozen.rglob('*')) if p.is_file()]
    return frozen, hashlib.sha256(json.dumps(files).encode()).hexdigest()


def cutoff_stream(stream, marker):
    # Pi can emit a terminal zero-usage assistant abort after a deliberate stop.
    # Keep every real reply and preserve the original event count separately.
    if marker.get('reason') not in ('budget_exhausted', 'over_budget', 'missing_usage'):
        return stream, False
    lines = stream.split('\n')
    replies = []
    for i, line in enumerate(lines):
        if not line.strip():
            continue
        event = json.loads(line)
        message = event.get('message', {})
        if event['type'] == 'message_end' and message.get('role') == 'assistant':
            replies.append((i, message))
    if len(replies) != marker['rounds'] + 1:
        return stream, False
    i, last = replies[-1]
    usage = last.get('usage') or {}
    if last.get('stopReason') != 'aborted' or last.get('content') or any(
            usage.get(key, 0) != 0 for key in ('totalTokens', 'input', 'output', 'cacheRead', 'cacheWrite')):
        return stream, False
    return '\n'.join(lines[:i] + lines[i+1:]), True


def budget_result(row, marker, max_tokens, max_rounds):
    if not marker.get('loaded'):
        return 'guard_error'
    if row['status'] in ('timeout', 'pi_error', 'log_error', 'extra_model_work'):
        return 'inconclusive'
    if marker.get('reason') == 'over_budget' or (row['tokens'] or 0) > max_tokens or row['turns'] > max_rounds:
        return 'over_budget'
    if marker.get('reason') == 'missing_usage' or row['token_turns'] != row['turns'] or not row['tokens']:
        return 'unknown_usage'
    if marker.get('reason') == 'budget_exhausted' and (row['turns'], row['tokens']) != (marker['rounds'], marker['tokens']):
        return 'guard_error'
    return row.get('artifact_status', 'inconclusive')


def attempt(dest, history, ref, arm, max_tokens, max_rounds, timeout, *, interface_recall=False):
    source = CASES / TARGET
    prepare(source, dest, 'reactrell')
    copy_history(history, dest)
    if arm == 'muted':
        subprocess.run(['node', ROOT / 'skills/reactrell/run.mjs', 'mute', ref], cwd=dest,
                       check=True, capture_output=True, timeout=10)
    # Remove hidden summarization/retry calls from the measured budget.
    (dest / '.pi/settings.json').write_text(json.dumps({
        'compaction': {'enabled': False}, 'retry': {'enabled': False, 'provider': {'maxRetries': 0}},
    }))
    scratch = dest / '.tmp'
    scratch.mkdir()
    marker_path = scratch / 'budget.json'
    env = dict(os.environ, TMPDIR=str(scratch), TMP=str(scratch), TEMP=str(scratch),
               EVAL_MAX_TOKENS=str(max_tokens), EVAL_MAX_ROUNDS=str(max_rounds), EVAL_BUDGET_MARKER=str(marker_path),
               REACTRELL_INTERFACE_RECALL='1' if interface_recall else '0')
    env.pop('NODE_TEST_CONTEXT', None)
    cmd = pi_command('reactrell', True, TARGET, sheet_only=True)
    cmd[-1:-1] = ['--extension', ROOT / 'evals/budget_guard.mjs']
    code, out, _, _ = run(cmd, dest, timeout, env)
    marker = json.loads(marker_path.read_text()) if marker_path.is_file() else {}
    row = dict(arm=arm, pi_exit=code, guard=marker, **saved_methods(dest, ref))
    try:
        if code is None and not out.endswith('\n'):
            out = out.rpartition('\n')[0]
        measured, cutoff_abort = cutoff_stream(out, marker) if code == 0 else (out, False)
        row.update(observations(measured, dest, ref))
        unexpected = sorted({json.loads(line)['type'] for line in measured.split('\n') if line.strip()} & UNMETERED_EVENTS)
        if cutoff_abort:
            row['cutoff_abort_event'] = True
            row['assistant_end_events'] = row['turns'] + 1
    except (ValueError, KeyError, TypeError, OSError) as exc:
        row.update(status='log_error', diagnostic=type(exc).__name__, budget_result='inconclusive')
        return row
    reason = marker.get('reason')
    if unexpected:
        row.update(status='extra_model_work', extra_events=unexpected)
    elif code is None:
        row['status'] = 'timeout'
    elif code:
        row['status'] = 'pi_error'
    elif reason in ('budget_exhausted', 'over_budget', 'missing_usage'):
        row['status'] = reason
    elif row['stop'] not in ('stop', 'length'):
        row['status'] = 'pi_error'
    else:
        row['status'] = 'completed' if row['stop'] == 'stop' else 'truncated'
    # As in the standard runner, use the unchanged repository verifier. At an
    # exact controlled cutoff, a submitted passing artifact counts as a delivery.
    if row['status'] in ('completed', 'budget_exhausted', 'truncated') and marker.get('loaded'):
        grade_env = {key: value for key, value in env.items() if key not in
                     ('EVAL_MAX_TOKENS', 'EVAL_MAX_ROUNDS', 'EVAL_BUDGET_MARKER')}
        row['artifact_status'], row['artifact_failures'] = grade(source, dest, grade_env)
    row['budget_result'] = budget_result(row, marker, max_tokens, max_rounds)
    return row


def positive(value):
    n = int(value)
    if not 1 <= n <= 2**53 - 1:
        raise argparse.ArgumentTypeError('must be a positive safe integer')
    return n


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('history', type=Path, help='source project’s .actrell directory')
    parser.add_argument('ref', help='one agent-published method, name@revision')
    parser.add_argument('--tokens', type=positive, default=150_000)
    parser.add_argument('--rounds', type=positive, default=12)
    parser.add_argument('--repeats', type=positive, default=1)
    parser.add_argument('--interface-recall', action='store_true',
                        help='enable experimental task-sheet API matching in both arms')
    args = parser.parse_args()
    if os.environ.get('REACTRELL_RECALL') == '0':
        parser.error('unset REACTRELL_RECALL=0 before comparing hints')
    timeout = positive(os.environ.get('PI_TIMEOUT', '600'))
    history = args.history.resolve()
    if not (history / 'history').is_dir():
        parser.error('history must contain published methods')
    manifest = check_manifest([SOURCE, TARGET])
    SCRATCH.mkdir(parents=True, exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix='budget-transfer-', dir=SCRATCH))
    frozen, history_sha256 = snapshot_history(history, folder, args.ref)
    print(folder, flush=True)
    with (folder / 'results.jsonl').open('x') as results:
        for n in range(1, args.repeats + 1):
            for arm in ARMS if n % 2 else reversed(ARMS):
                row = attempt(folder / f'{arm}__{n}', frozen, args.ref, arm, args.tokens, args.rounds, timeout,
                              interface_recall=args.interface_recall)
                row.update(n=n, source=SOURCE, case=TARGET, ref=args.ref, model=f'{PROVIDER}/{MODEL}',
                           manifest=manifest, history_sha256=history_sha256, interface_recall=args.interface_recall,
                           max_tokens=args.tokens, max_rounds=args.rounds, timeout=timeout)
                print(json.dumps(row, ensure_ascii=False), file=results, flush=True)
                print(arm, n, row['status'], row['budget_result'], row.get('tokens'), row.get('turns'),
                      'hint:', row.get('hint'), 'read:', row.get('method_read'), flush=True)


if __name__ == '__main__':
    main()
