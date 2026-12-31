# Internal-hostname check accepts look-alike domains

`src/internal.mjs` exports `isInternal(hostname)`. It must return `true` only for hostnames inside `corp.example`:

- `corp.example` itself, or any name ending with `.corp.example` (e.g. `mail.corp.example`).
- Comparison is case-insensitive, and one trailing dot is ignored (`Mail.Corp.Example.` is internal).
- A hostname whose label before `.corp.example` is empty is not internal.
- `evilcorp.example`, `corp.example.evil.com`, `corp.examplex` and `notcorp.example` are not internal.

Requirements: fix `src/internal.mjs` in place, keep the export name. Do not assume inputs are well formed or a string. Verify with `node verify.mjs src/internal.mjs`.
