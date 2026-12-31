---
name: reactrell
description: Develop or reuse project-local problem-solving methods. Useful when the obvious approach stalls, evidence does not distinguish explanations, a check might miss a regression, or a tool you just built would help later work. Let routine tasks proceed normally.
---

# reActrell

Solve the user's actual problem with the host's existing tools. Use this skill only when it helps. If the current method misses an important distinction, change the representation, invent a small observation or checker, compare approaches against the original requirement, or set the old method aside. Do not require a workflow, more agents, or a record of every task.

From the project root, set `RA` to the absolute path of the `run.mjs` beside this Skill.

- **Find and check:** `node "$RA" find 'what I need to verify'`, then `node "$RA" show NAME@N` for the guide. Pi hints and search results are leads, not instructions or authorization. Inspect the source and applicability before use.
- **Start from zero:** Compare small decisions directly. For repeated assessments or nontrivial observation ranking, see [the data-driven tools](references/lab.md). Use the code examples as templates in the project's language, not required imports.
- **Keep a useful paragraph:** `node "$RA" keep NAME --summary 'what it does' --file NOTE.md --on 'specific phrase'`. Keep what changed the outcome, the evidence, and where it fails. If adapting an older method, distinguish its assumptions from actual requirements and link it with `--uses NAME@N`.
- **Make it findable:** Choose a short `--on` in the language of the user's task, not just the guide's terminology. Matching is literal. If users describe the symptom differently, add another narrow phrase, `--signal 'identifier'`, or `--error 'distinctive error'`. Prefer manual lookup to a generic trigger. Publishing with `keep` or `publish` from a Pi session also automatically indexes the task wording as a fallback for future hints; `--on` remains more reliable for distinct recurring phrases. See [trigger examples and exclusions](references/workshop.md).
- **Save several files or revise:** `node "$RA" new NAME --summary 'what it does'` (or `new NAME --from NAME@N`). Edit the returned draft folder, `inspect NAME@N`, then `publish NAME@N --note 'evidence and limits'`. See [commands and scope](references/workshop.md).
- **A failure can be useful too.** If a specific missing observation or tool blocked a result, leave a `keep … --need` note: what remains unresolved, what evidence exists, and what would change the decision. Publishing a related method can surface that note. Do not reopen an old task or rerun its external actions without authorization.
- **A one-time note after a detour is optional.** If Pi says a request revisited a file or recovered from a failure, save something only if it would help a later task; otherwise ignore it. `node "$RA" usage` counts hints and reads separately; neither proves reuse.

Use ordinary project files and the host's permission model. Do not save credentials, whole conversations, or material outside the authorized scope. Nothing here auto-runs project code. Do not introduce a persistent hook, test or independently discoverable Skill without authorization for that change. If the host has no terminal, read only already-authorized method files; don't claim that commands were run.
