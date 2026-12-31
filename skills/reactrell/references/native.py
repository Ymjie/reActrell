"""Copy the function you need into a Python project. No CLI, reActrell, or Node required."""
from copy import deepcopy


def deletions(value):
    """Remove progressively smaller contiguous chunks from a list, tuple or string."""
    size = len(value)
    tails = set()
    while size:
        for start in range(0, len(value), size):
            end = min(start + size, len(value))
            if end == len(value):
                if start in tails:
                    continue
                tails.add(start)
            yield value[:start] + value[end:]
        size = (size + 1) // 2 if size > 1 else 0


def seek(cases, probe, *, limit=256, shrink=None):
    """Find a witness and optionally shrink it. The probe returns a literal bool."""
    if type(limit) is not int or limit < 1:
        raise ValueError('limit must be a positive integer')
    calls = 0

    def inspect(case):
        nonlocal calls
        calls += 1
        result = probe(deepcopy(case))
        if type(result) is not bool:
            raise TypeError('probe must return a boolean')
        return result

    for case in cases:
        if calls == limit:
            return dict(status='truncated', calls=calls)
        if not inspect(case):
            continue
        first = best = deepcopy(case)
        reduction = 'skipped'
        if shrink is not None:
            reduction = 'exhausted'
            while True:
                for smaller in shrink(deepcopy(best)):
                    if calls == limit:
                        return dict(status='found', calls=calls, first=first, best=best, reduction='truncated')
                    if inspect(smaller):
                        best = deepcopy(smaller)
                        break
                else:
                    break
        return dict(status='found', calls=calls, first=first, best=best, reduction=reduction)
    return dict(status='exhausted', calls=calls)


def collision(cases, represent, expected, limit=4096):
    """Find equal upstream keys with different required outputs (keys must be hashable)."""
    if type(limit) is not int or limit < 1:
        raise ValueError('limit must be a positive integer')
    seen = {}
    tested = 0
    for case in cases:
        if tested == limit:
            return dict(status='truncated', tested=tested)
        tested += 1
        key = represent(deepcopy(case))
        current = dict(input=deepcopy(case), expected=deepcopy(expected(deepcopy(case))))
        first = seen.setdefault(key, current)
        if first['expected'] != current['expected']:
            return dict(status='found', tested=tested, key=key, first=first, second=current)
    return dict(status='exhausted', tested=tested)


def compare(cases, before, after, accepts, limit=256):
    """Use an independent requirement to compare revisions and preserve counterexamples."""
    if type(limit) is not int or limit < 1:
        raise ValueError('limit must be a positive integer')
    counts = dict(fixed=0, regressed=0, bothPass=0, bothFail=0)
    examples = {}
    tested = 0
    for case in cases:
        if tested == limit:
            return dict(status='truncated', tested=tested, counts=counts, examples=examples)
        left = deepcopy(before(deepcopy(case)))
        right = deepcopy(after(deepcopy(case)))
        a = accepts(deepcopy(case), deepcopy(left))
        b = accepts(deepcopy(case), deepcopy(right))
        if type(a) is not bool or type(b) is not bool:
            raise TypeError('accepts must return a boolean')
        kind = ('bothPass' if b else 'regressed') if a else ('fixed' if b else 'bothFail')
        tested += 1
        counts[kind] += 1
        if kind != 'bothPass' and kind not in examples:
            examples[kind] = dict(input=deepcopy(case), before=left, after=right)
    return dict(status='exhausted', tested=tested, counts=counts, examples=examples)
