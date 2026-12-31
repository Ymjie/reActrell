# List every minimal trigger combination

`matrix.csv` records 32 tested configurations of five switches `alpha`..`epsilon`. `failed=yes` means that configuration produced the fault.

A **rule** is a partial setting of the switches, written as a JSON object such as `{"alpha":"on","delta":"off"}`. A switch not named in the rule may be either on or off.

- A rule is **valid** when every row matching it has `failed=yes`.
- A rule is **minimal** when dropping any one switch from the rule makes it no longer valid (some matching row has `failed=no`).
- Valid minimal rules are considered different from one another; do not merge or rank them by size.

Write `answer.json`:

```json
{ "rules": [ { "alpha": "on", "beta": "on" }, { "delta": "on", "epsilon": "off" } ] }
```

with **all** valid minimal rules, using `"on"` for 1 and `"off"` for 0. Order does not matter. Every `failed=yes` row must be matched by at least one rule; that alone is not the answer.

Verify with `node verify.mjs answer.json`.
