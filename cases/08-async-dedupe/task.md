# Concurrent cache loads are duplicated and failures stick

`src/cache.mjs` exports `createCache(loadAsync)`:

- `get(key)` returns a Promise resolving to the value from `loadAsync(key)`.
- While a load for `key` is in flight, further `get(key)` calls must share that same load: `loadAsync` is called only once for that key until it settles.
- A successful result is cached; later `get(key)` resolve to it without calling `loadAsync` again.
- If `loadAsync(key)` rejects, `get(key)` rejects with the same error, the failure is **not** cached, and a later `get(key)` calls `loadAsync` again.
- `invalidate(key)` removes a cached value; if a load for that key is in flight, its result must not be cached when it settles. `get(key)` after `invalidate` starts a fresh load.
- `loadAsync` returns a Promise and only rejects with an `Error`.
- `stats(key)` returns `{ loads }`, the number of times `loadAsync(key)` was called for that key.

Fix `src/cache.mjs` in place, keep the export name. Verify with `node verify.mjs src/cache.mjs`.
