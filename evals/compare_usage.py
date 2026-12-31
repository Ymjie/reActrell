#!/usr/bin/env python3
"""Compare original and localized cards by verified delivery, tokens, and model rounds."""
import argparse
import json
from pathlib import Path

CONTROL, TREATMENT = 'original', 'localized'
PAIR_FIELDS = ('case', 'n', 'model', 'manifest', 'hidden', 'timeout', 'sheet_only')


def complete_tokens(row):
    tokens, turns = row.get('tokens'), row.get('turns')
    # Older, completed runs have aggregate tokens but no per-round accounting.
    return (type(tokens) is int and tokens > 0 and type(turns) is int and turns > 0
            and row.get('token_turns', turns) == turns)


def accounting(row):
    if not row.get('tokens'):
        return 'missing'
    if 'token_turns' not in row:
        return 'legacy' if row.get('status') == 'pass' and complete_tokens(row) else 'unknown'
    if not complete_tokens(row):
        return 'partial'
    return 'observed_only' if row.get('status') in ('timeout', 'pi_error', 'log_error') else 'complete'


def compare(rows):
    groups = {}
    for row in rows:
        arm = row['arm']
        if arm not in (CONTROL, TREATMENT):
            continue
        key = tuple(row.get(field, False) if field == 'sheet_only' else row[field] for field in PAIR_FIELDS)
        slots = groups.setdefault(key, {})
        if arm in slots:
            raise ValueError(f'duplicate {arm} for {key}; compare one batch or complementary result files')
        slots[arm] = row
    for key, slots in sorted(groups.items()):
        control, treatment = slots.get(CONTROL, {}), slots.get(TREATMENT, {})
        row = dict(zip(PAIR_FIELDS, key))
        both_pass = control.get('status') == treatment.get('status') == 'pass'
        for arm, run in ((CONTROL, control), (TREATMENT, treatment)):
            row[arm] = {field: run.get(field) for field in
                        ('status', 'artifact_status', 'tokens', 'turns', 'token_turns', 'token_breakdown')}
            row[arm]['token_accounting'] = accounting(run)
        if both_pass:
            if all(type(run.get('turns')) is int for run in (control, treatment)):
                row['round_delta'] = treatment['turns'] - control['turns']
            if all(map(complete_tokens, (control, treatment))):
                row['token_delta'] = treatment['tokens'] - control['tokens']
                row['token_delta_percent'] = round(100 * row['token_delta'] / control['tokens'], 2)
                before, after = (run.get('token_breakdown') or {} for run in (control, treatment))
                split = {field: after[field] - before[field]
                         for field in ('input', 'output', 'cacheRead', 'cacheWrite')
                         if type(before.get(field)) is int and type(after.get(field)) is int}
                if split:
                    row['token_breakdown_delta'] = split
        yield row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('results', type=Path, nargs='+', help='results.jsonl from one batch, or complementary runs')
    args = parser.parse_args()
    try:
        rows = [json.loads(line) for path in args.results for line in path.read_text().splitlines() if line.strip()]
        pairs = list(compare(rows))
    except (KeyError, OSError, ValueError) as error:
        parser.error(str(error))
    for pair in pairs:
        print(json.dumps(pair, ensure_ascii=False))


if __name__ == '__main__':
    main()
