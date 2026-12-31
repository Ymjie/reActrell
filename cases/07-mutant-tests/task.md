# Write tests that pin down `slugify`

`src/slug.mjs` exports `slugify(text)`. The implementation is believed correct; your job is to write tests that catch regressions.

Specification:

1. `slugify` lowercases Latin letters and folds Latin accents to their base letter (`Café` → `cafe`). Non-decomposing letters such as `ß` are not special-cased.
2. Any run of characters that are not a Latin letter (after folding accents) or an ASCII digit — including spaces, punctuation, `_` and symbols — is replaced by a single `-`.
3. Leading and trailing `-` are removed.
4. A string with no letters or digits produces the empty string.
5. Digits are kept as-is.

Write `test/slug.test.mjs` using `node:test` and `node:assert/strict`, importing the module as `import { slugify } from '../src/slug.mjs';`. Run it with `node --test test/slug.test.mjs`.

Your tests must pass against the current `src/slug.mjs`, and they must fail against plausible regressions of each rule above. Do not modify `src/slug.mjs`.

`node verify.mjs test/slug.test.mjs` checks both.
