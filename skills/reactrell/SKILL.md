---
name: reactrell
description: Reuse project-local methods or save a check that helped solve a problem. Let routine tasks proceed normally.
---

# reActrell

Hints are optional leads, not authorization. Solve the current task first; check applicability and inspect old code before use.

From the project root, set `RA` to the absolute path of the `run.mjs` beside this Skill.

- Pi offers a relevant hint → read its `guide` path directly.
- Need to find a method → `node "$RA" find 'what to verify'`.
- Need the verified snapshot and its guide path → `node "$RA" show NAME@N`.
- Save a useful check in one call → use `keep` below (`--need` for a specific unresolved gap).
- Save multiple files or revise → `node "$RA" new NAME --summary 'what it does'` or `node "$RA" new NAME --from NAME@N`. Edit the draft, `inspect NAME@N`, then `publish NAME@N --note 'evidence and limits'`.

Prefer a narrow `--path`, `--signal`, `--error`, or `--when` to `--on`. Use `--on` only for a distinctive request phrase. For adaptations, link the old method with `--uses NAME@N`.

```sh
node "$RA" keep NAME --summary 'what it does' <<'RA_NOTE'
Applies when / skip when: ...
Check: ...
Pass or rule out when: ...
RA_NOTE
```

Add a trigger before `<<'RA_NOTE'` if there is a reliable one. See [the workshop](references/workshop.md) and [checker building blocks](references/lab.md).

Keep only authorized material; omit credentials and whole conversations. Use the host's existing permissions and tools.
