# Frozen offline cases

Each folder is one small, self-contained task with a programmatic verifier.

- `task.md`: the only thing a solver sees (along with the other files in the folder except `solution/`).
- `verify.mjs`: `node verify.mjs <candidate>` prints `{"pass":bool,"failures":[...]}` and exits non-zero on failure. No network, no dependencies.
- `solution/`: one reference answer. It is part of the frozen record; do not edit after freezing.

The intended use is to hand `task.md` and the input files to an agent under a fixed time and tool budget, then run the verifier on whatever it produced. A case is "won" only when the verifier passes. The initial (unsolved) files are expected to fail, which `tests/cases.test.mjs` checks so a case cannot silently become trivial.

`holdout/` holds prompts without code verifiers. They are for checking behaviour change, not correctness, and need a human or a scripted rubric scorer.

Do not edit anything here to make a run pass. If a case is wrong, that is a finding: record it in the run notes and replace the case in a new frozen set.

## 02: why the answer is exactly those four rules

The data is a function of five switches: `F = (alpha & beta) | (!beta & gamma) | (delta & !epsilon)`.
The four rules in `solution/answer.json` are the complete set of prime implicants. The exercise is
deliberately the same failure mode as the historical test described in `ACTRELL_INTENT.md`:

- A search that only considers "switch is on" rules finds `{alpha,beta}` and `{alpha,gamma}`, covering 12 of
  the 20 failing rows.
- Adding more on-only rules never reaches the remaining rows: every failing row with `beta=0` needs
  `{beta:off,gamma:on}`, and every failing row with `delta=1,epsilon=0` needs `{delta:on,epsilon:off}`.
- Every failing row *can* be matched by a set of valid rules that misses at least one minimal rule, so
  "all observed failures are explained" is not the same as "all minimal rules are listed". `verify.mjs`
  checks the complete set, not just coverage.
