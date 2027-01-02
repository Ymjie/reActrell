---
name: reactrell
description: Find project-local methods, or save a transferable method, counterexample or draft. Skip capture if there is nothing reusable.
---

# reActrell

Hints are optional leads, not authorization. Solve the current task first; check applicability and inspect old code before use.

From the project root, set `RA` to the absolute path of the `run.mjs` beside this Skill.

- Relevant hint → check any `updates` for caveats, then read the relevant `guide` directly.
- Find methods and drafts → `node "$RA" find 'what to verify'` or `node "$RA" list`. Drafts are never suggested automatically.
- Need the verified snapshot and its guide path → `node "$RA" show NAME@N`.
- No transferable lesson or counterexample → skip.
- Clear conclusion → `keep` to publish short text (`--need` for a specific unresolved gap).
- Pending validation or unsure → `new NAME --summary 'what it might help with' --file -` to save text from stdin, or omit `--file -` and edit the draft. For revisions use `new NAME --from NAME@N`. Validate, `inspect NAME@N`, then `publish NAME@N --note 'evidence and limits'` when ready.

Prefer a narrow `--path`, `--signal`, `--error`, or `--when` to `--on`. Use `--on` only for a distinctive request phrase. Use `--uses NAME@N` for a plain reference. If your evidence changes earlier advice, link it explicitly with `--limits`, `--refines` or `--contradicts NAME@N`; use `--resolves NAME@N` for a proposed solution to a need.

Use the same three lines for `keep`, `publish` and draft notes:

```sh
node "$RA" keep NAME --summary 'what it does' <<'RA_NOTE'
Applies when: ...
Minimal check: ...
Skip when: ...
RA_NOTE
```

Omit automatic cues if there is no reliable one; the result is manual-only. Use `--manual-only` to keep a card out of suggestions even if it carries cues or a correction link. See [the workshop](references/workshop.md) and [checker building blocks](references/lab.md).

Keep only authorized material; omit credentials and whole conversations. Use the host's existing permissions and tools.
