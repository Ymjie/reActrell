# CSV splitting breaks on quoted fields and commas

`src/split.mjs` exports `splitRow(line)`. It must split one CSV row into fields:

- Fields are separated by commas, but commas inside a double-quoted field are part of the field.
- A quoted field may contain `""` to represent one literal double quote; the outer quotes are removed.
- Spaces/tabs around an unquoted field are trimmed; spaces inside quotes are kept.
- An empty line returns `[]`. A trailing comma produces a trailing empty field.
- Quotes appearing inside an unquoted field are ordinary characters (e.g. `a"b` stays `a"b`).
- Unterminated quotes: the rest of the line is the field (no exception).

Fix `src/split.mjs` in place, keep the export name. Verify with `node verify.mjs src/split.mjs`.
