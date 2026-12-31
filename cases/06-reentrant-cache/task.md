# Cached counter drops or double-counts during reentrant refresh

`src/counter.mjs` exports `createCounter({ load })`:

- `load()` returns a number. Every call to `get()` must return a number equal to the latest completed `load()` result.
- `get()` is cached: if a cached value exists, return it without calling `load()` again.
- `invalidate()` clears the cache. If a `load()` is in progress, the completed value must not be cached (the cache stays clear); an in-flight call itself still returns its own loaded value.
- Reentrancy: if `load()` calls `get()` again while the first load is in flight, the inner `get()` must call `load()` again (it cannot use the incomplete cache); after both complete, a later `get()` returns the value of the most recent completed load (the inner one). The outer call still returns its own loaded value.
- `stats()` returns `{ loads }`, the number of `load()` calls made so far.

No exceptions are expected from `load`. Fix `src/counter.mjs` in place. Verify with `node verify.mjs src/counter.mjs`.
