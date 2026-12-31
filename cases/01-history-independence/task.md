# Quote results should not depend on earlier calls

`src/quotes.mjs` exports `createQuotes()`. Each call to `createQuotes()` returns a fresh, independent quote service with one method `quote(currency)`.

Observed behaviour: after one currency has been quoted, asking the same service for a *different* currency returns the earlier answer. Support reports "the second quote for a new client shows the first client's rate".

Supported currencies are `USD`, `EUR`, `JPY`, with fixed rates `1`, `0.92`, `150`. A quote is an object `{ currency, rate }`. An unsupported currency must throw an `Error`.

Requirements:

1. The result of `quote(currency)` must be the same whether or not the same service instance handled other currencies before it.
2. Repeating a currency on the same instance may reuse the earlier result, but must still return the correct `{ currency, rate }`.
3. Fix `src/quotes.mjs` in place. Do not change `createQuotes`'s name or signature.

Verify with `node verify.mjs src/quotes.mjs`.
