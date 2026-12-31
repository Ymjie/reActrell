#!/usr/bin/env python3
"""
任务措辞召回机制验证：case 11 → 14 两组对比

  original     预装英文触发词方法，无召回索引（对照组）
  auto_recall  预装英文触发词方法，从 case 11 任务标题预建召回索引（实验组）

用法：
  python3 -B evals/run_recall_eval.py           # 各跑 1 次
  RECALL_REPEATS=3 python3 -B evals/run_recall_eval.py
  PI_TIMEOUT=600 python3 -B evals/run_recall_eval.py
  HIDE_VERIFIER=0 python3 -B evals/run_recall_eval.py  # 对模型开放验收器

衡量指标：
  hint               usage.jsonl 中出现该方法的 hint 事件
  read_after_hint    提示出现后模型读取了方法指南
  guide_requested    Pi read 工具访问了方法 README.md
  status             pass / fail / timeout / pi_error
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import signal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).parent))
from run_cases import (
    CASES, FIXTURE, REPLAY, KIOSK, SCRATCH,
    PROVIDER, MODEL, PROMPT,
    check_manifest, run, grade, observations,
)

# case 11 的 Pi 提示词首句与任务单标题（用于预建召回索引）
_CASE11_HEADING = (CASES / '11-board-replay' / 'task.md').read_text().splitlines()[0].lstrip('# ')
_CASE11_PROMPT_PREFIX = _CASE11_HEADING + '。'  # Pi 实际发出的提示词以此开头

BUILDER = Path(__file__).parent / 'build_recall_index.mjs'


def _install(root: Path, pi: bool):
    cmd = ['node', str(ROOT / 'install.mjs'), str(root)]
    if pi:
        cmd.append('--pi')
    subprocess.run(cmd, cwd=str(ROOT), capture_output=True, check=True, timeout=30)


def _keep_method(root: Path, card: dict, readme: Path):
    entry = root / '.agents/skills/reactrell/run.mjs'
    args = ['node', str(entry), 'keep', REPLAY.split('@')[0],
            '--summary', card['summary'],
            '--file', str(readme)]
    for cue in card['on']:
        args.extend(['--on', cue])
    r = subprocess.run(args, cwd=str(root), capture_output=True, text=True, timeout=30)
    if r.returncode:
        raise RuntimeError(f'keep 失败: {r.stderr[:300]}')


def _build_index(root: Path, texts: list[str]):
    """调用 build_recall_index.mjs，以 texts 为来源建立召回索引。"""
    result = subprocess.run(
        ['node', str(BUILDER), str(root), REPLAY, *texts],
        cwd=str(root), capture_output=True, text=True, timeout=30,
    )
    if result.returncode:
        raise RuntimeError(f'build_recall_index 失败: {result.stderr[:300]}')
    return json.loads(result.stdout)


def _prepare(source: Path, dest: Path, arm: str, hidden: bool):
    excluded = ['solution', 'verify.mjs'] if hidden else ['solution']
    shutil.copytree(str(source), str(dest), ignore=shutil.ignore_patterns(*excluded))
    if hidden:
        sheet = dest / 'task.md'
        text = sheet.read_text()
        if 'node verify.mjs' in text:
            sheet.write_text(re.sub(r'(?:Verify with )?`node verify\.mjs[^`]*`[^\n]*', '', text))

    _install(dest, pi=True)

    card = json.loads((FIXTURE / 'card.json').read_text())
    _keep_method(dest, card, FIXTURE / 'README.md')

    if arm == 'auto_recall':
        info = _build_index(dest, [_CASE11_PROMPT_PREFIX, _CASE11_HEADING])
        print(f'  [auto_recall] 召回索引：{info["keys"]} 个指纹', flush=True)


def _pi_cmd(hidden: bool) -> list:
    # 与 original/localized 一致：在提示词前加 case 14 任务标题
    title = (CASES / KIOSK / 'task.md').read_text().splitlines()[0].lstrip('# ') + '。'
    suffix = ' Grading happens separately; no verifier is provided.' if hidden else ''
    return [
        'pi', '-p', '--mode', 'json',
        '--provider', PROVIDER, '--model', MODEL,
        '--no-session', '--approve', '--no-mcp',
        '--no-context-files', '--no-prompt-templates',
        '--no-extensions', '--no-skills',
        '--skill', '.agents/skills/reactrell',
        '--extension', '.pi/extensions/reactrell/index.ts',
        title + PROMPT + suffix,
    ]


def _attempt(source: Path, dest: Path, arm: str, hidden: bool, timeout: int) -> dict:
    _prepare(source, dest, arm, hidden)

    scratch = dest / '.tmp'
    scratch.mkdir(exist_ok=True)
    env = dict(os.environ, TMPDIR=str(scratch), TEMP=str(scratch), TMP=str(scratch))
    env.pop('NODE_TEST_CONTEXT', None)

    code, out, err, seconds = run(_pi_cmd(hidden), dest, timeout, env)
    row: dict = dict(pi_exit=code, seconds=seconds)

    if code is None:
        status, failures = grade(source, dest, env)
        return dict(row, status='timeout', artifact_status=status,
                    artifact_failures=failures[:3] if failures else [])
    if code:
        return dict(row, status='pi_error', diagnostic=err[-300:])

    try:
        row.update(observations(out, dest, REPLAY))
    except (KeyError, ValueError, TypeError, OSError) as exc:
        return dict(row, status='log_error', diagnostic=str(exc)[:300])

    if row['stop'] not in ('stop', 'length'):
        return dict(row, status='pi_error',
                    diagnostic=row.get('error_type') or err[-300:])
    if row['stop'] == 'length':
        return dict(row, status='truncated')

    status, failures = grade(source, dest, env)
    history = dest / '.actrell/history'
    saved = sorted(f'{p.parent.parent.name}@{p.parent.name}'
                   for p in history.glob('*/*/record.json'))
    row['new_records'] = [r for r in saved if r != REPLAY]
    return dict(row, status=status, failures=failures[:3] if failures else [])


def _summarize(rows: list[dict]):
    print('\n── 汇总 ──')
    for arm in ('original', 'auto_recall'):
        arm_rows = [r for r in rows if r['arm'] == arm]
        if not arm_rows:
            continue
        n = len(arm_rows)
        passes  = sum(1 for r in arm_rows if r['status'] == 'pass')
        hints   = sum(1 for r in arm_rows if r.get('hint'))
        reads   = sum(1 for r in arm_rows if r.get('read_after_hint'))
        guides  = sum(1 for r in arm_rows if r.get('guide_requested'))
        avg_s   = sum(r['seconds'] for r in arm_rows) / n
        print(f'  {arm:12s}  通过={passes}/{n}  hint={hints}/{n}  '
              f'read_after_hint={reads}/{n}  guide_requested={guides}/{n}  '
              f'平均耗时={avg_s:.0f}s')


def main():
    hidden  = os.environ.get('HIDE_VERIFIER', '1') != '0'
    timeout = int(os.environ.get('PI_TIMEOUT', '420'))
    repeats = int(os.environ.get('RECALL_REPEATS', '1'))

    SCRATCH.mkdir(parents=True, exist_ok=True)
    folder = Path(tempfile.mkdtemp(prefix='recall-eval-', dir=SCRATCH))
    manifest = check_manifest([KIOSK])

    print(f'输出目录: {folder}')
    print(f'题目: {KIOSK}  模型: {PROVIDER}/{MODEL}')
    print(f'case 11 任务标题（建索引来源）: {_CASE11_HEADING}')
    print(f'case 14 提示词首句（召回查询）: '
          f'{(CASES/KIOSK/"task.md").read_text().splitlines()[0].lstrip("# ")}')
    print(f'预期重叠指纹: 上线验收 (hash 33ac0e53...)')
    print(f'重复次数: {repeats}  超时: {timeout}s  隐藏验收器: {hidden}\n')

    source = CASES / KIOSK
    results_path = folder / 'results.jsonl'
    rows: list[dict] = []

    with results_path.open('x') as f:
        for n in range(repeats):
            arms = ['original', 'auto_recall'] if n % 2 == 0 else ['auto_recall', 'original']
            for arm in arms:
                print(f'[{n+1}/{repeats}] {arm} ...', flush=True)
                dest = folder / f'{KIOSK}__{arm}__{n+1}'
                try:
                    result = _attempt(source, dest, arm, hidden, timeout)
                except Exception as e:
                    result = dict(status='setup_error', diagnostic=str(e)[:300],
                                  seconds=0, pi_exit=None)
                row = dict(case=KIOSK, arm=arm, n=n+1, hidden=hidden,
                           timeout=timeout, model=f'{PROVIDER}/{MODEL}',
                           manifest=manifest, **result)
                rows.append(row)
                print(json.dumps(row, ensure_ascii=False), file=f, flush=True)
                print(f'  status={row["status"]}  hint={row.get("hint","—")}  '
                      f'read_after_hint={row.get("read_after_hint","—")}  '
                      f'guide_requested={row.get("guide_requested","—")}  '
                      f'{row["seconds"]}s', flush=True)
                if row['status'].endswith('_error'):
                    print(f'  diagnostic: {row.get("diagnostic","")}', flush=True)

    print(f'\n结果文件: {results_path}')
    _summarize(rows)


if __name__ == '__main__':
    main()
