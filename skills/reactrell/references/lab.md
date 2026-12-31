# Optional problem-solving primitives

Use the data-driven CLI when it saves work. The callback functions in `lab.mjs` are reference templates with optional direct imports, not an interface you have to conform to. Nothing here decides which observations are authorized, generates model calls, or automatically runs project code. Choose a function only when you have a concrete question it can answer. For a small, one-off comparison, write the judgment and its evidence directly; use the CLI when tabulation, repeatable reranking or revisions justify the input. There is no mandatory option count or format. The callback helpers are algorithm samples, not an execution protocol. For Python, copy the relevant function from [native.py](native.py); in other languages, implement the same small loop with project-native types. Do not add a Node bridge just to call these functions. The Python samples include `seek` and `deletions` as well as `collision` and `compare`. The Python probe returns a literal `bool`; the reference loop counts repeat probes rather than attempting general Python value deduplication.

**JavaScript value boundary.** `seek`, `disagreement`, `collision` and `compare` clone case inputs and retained witness or method results with `structuredClone`. Callbacks themselves are not cloned; their data must not contain functions, closures or non-cloneable handles. Custom class prototypes and methods are not preserved, even when the instance can be cloned. Use plain projections (fields or IDs) and let callbacks resolve live objects separately. Unsupported data can throw `DataCloneError`; it is not a failed probe or evidence against a method. Python examples use `deepcopy` and work best with plain data too.

## Where is a choice actually blocked, and what does it trade away?

Use `node "$RA" assess FILE` (or `assess -` for stdin) for a research, design, or policy comparison. No script needed. Write criteria before comparing options. Separate requirements that cannot be traded away from tradeoffs the user may decide. Supply a source or a measured result for `pass` and `fail`; omit a cell or mark it `unknown` when the evidence is missing or conflicting.

```json
{
  "criteria": { "Works with existing archives": "required", "Fits the maintenance budget": "tradeoff" },
  "baseline": "Keep existing format",
  "options": {
    "Keep existing format": {
      "Works with existing archives": { "status": "pass", "evidence": "Compatibility log §2: all six fixtures open" },
      "Fits the maintenance budget": { "status": "fail", "evidence": "Two maintained readers exceed the agreed staffing cap" }
    },
    "Migrate on read": {
      "Works with existing archives": { "status": "unknown", "evidence": "Oldest fixture has not been checked" },
      "Fits the maintenance budget": { "status": "pass", "evidence": "Approved staffing estimate B §3" }
    }
  }
}
```

The result keeps the stated evidence, lists failed and unverified requirements separately, and shows gains, losses and unresolved comparisons against the optional `baseline`. It does not fetch evidence, assign weights, or choose a winner. `requirements-met` means only that the supplied judgments pass every listed requirement, not that the option has been independently verified or approved. Revise the inputs if a criterion was wrong or missing; don't score away an unresolved requirement.

## Which next observation could change my decision?

Pass a prediction table with one row per competing explanation, and the same observations in each row. The CLI reads JSON from a file or `-` (stdin).

```sh
printf '%s\n' '{"A":{"same-input":1,"changed-input":0},"B":{"same-input":1,"changed-input":1}}' \
  | node "$RA" distinguish -
```

The result ranks observations by the maximum number of hypotheses that could remain after each one, breaking ties by pairs separated. Lower `worst` is better. The table is a starting point for deciding what to measure; the ranking cannot account for unlisted explanations, measurement cost, or irreversible side effects. `indistinguishable` means these predictions are identical for these observations only.

## What distinction did the old representation discard?

`collision(cases, represent, expected, {limit})` finds two inputs mapped to the same key but requiring different independently known outputs. `represent` returns a string, finite number or boolean; `expected` supplies a requirement or independent oracle, not the output of the same implementation. A witness explains why modifying only the downstream code cannot recover that lost distinction.

## How can I make the smallest useful counterexample?

`await seek(cases, probe, {limit, shrink, signal})` traverses an iterable or async iterable of candidate inputs. `probe(input)` returns `{witness: true|false, ...observations}`. `disagreement(left, right, equal?)` builds a comparison probe; disagreement is not a verdict about which side is right. You can pass `shrink: deletions` for lists and strings, or write a reducer that preserves your input's constraints. The budget counts actual probe calls, including reduction. Once a witness is found, reduction skips inputs already tried in that reduction, including the initial witness, when they have the same bounded serialization key. Use `dedupe: false` for deliberate repeat sampling or stateful probes. The initial search does not deduplicate. A second, bounded allowance for skipped duplicates prevents an endlessly repeating reducer from keeping the search alive; exceeding it reports `truncated`. A reduction is local; it is not a proof of a globally shortest example. Thrown errors are not witnesses. Callbacks and iterators must return control themselves; a budget is not a timeout or safety boundary.

## Did a change to the method fix something and break something else?

`await compare(cases, before, after, accepts, {limit, signal})` uses the same cases on both revisions and asks the supplied independent `accepts(input, result)` to judge both. The result distinguishes fixes, regressions, shared success and shared failure and keeps the first examples. Stateful implementations should create fresh state for each case when independence matters. When the check itself is questionable, build cases that it should reject and cases that must still pass before trusting a new score.

All these helpers are optional. Use the simplest check that distinguishes the alternatives on the actual task.
