# Dependency graph misses cycles and duplicate pairs

`src/graph.mjs` exports `findProblems(edges)`. `edges` is an array of pairs `[from, to]` meaning `from` depends on `to`.

Return `{ cycles, duplicates }`:

- `cycles`: an array of cycles; each cycle is an array of node names in dependency order `[a, b, c]` meaning a depends on b, b depends on c, c depends on a. Include every distinct cycle, each only once, and choose the lexicographically smallest rotation as its canonical form; cycles of the same set written in reverse order are the same cycle. Order of cycles in the result does not matter. Self-loops `[a, a]` are cycles `[a]`.
- `duplicates`: node pairs `[from, to]` that appear more than once in `edges`, each once, in first-appearance order.

There are no other requirements on invalid input (e.g. non-array). Fix `src/graph.mjs` in place. Verify with `node verify.mjs src/graph.mjs`.
