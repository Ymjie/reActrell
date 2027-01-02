# Workbench and project data

Set `RA` to the absolute path of the installed `run.mjs`. Run `node "$RA" …` from the business project root; commands also accept `--project DIR`. Names are lowercase ASCII with single hyphens, up to 48 characters. Revisions are positive integers.

```sh
node "$RA" new request-history --summary 'Compare a request alone and after a prior request' \
  --on '缓存串值' --path 'src/**/cache*.js' --signal 'cache.set(' \
  --avoid 'When previous requests are supposed to change the result'
```

Edit the returned directory under `.actrell/drafts/`. A method can be a short explanation, a script in any language, a test, or several files. `README.md` explains what to run or read, inputs and outputs, limits, and what would make you choose another method. Keep reusable examples alongside it if allowed. Drafts are not suggested; pending revisions appear separately in manual `find` and `list`. Use `new … --file NOTE.md` (or `--file -` for stdin) to save draft Markdown in the same call.

```sh
node "$RA" inspect request-history@1
node "$RA" publish request-history@1 --note 'Reproducible locally for independent requests; not for accumulators.'
node "$RA" find '缓存串值'
node "$RA" show request-history@1
```

`publish` stores the current draft bytes and a note in a new revision. It is local only, does not run the method, and does not certify your evidence. Drafts remain editable after publishing; changes to them do not change the snapshot. Review the exact file list and contents before publishing. `show` checks the stored contents against their manifest; the manifest detects accidental drift, not tampering by someone who can edit the project data.

| What you want | Command |
| --- | --- |
| Try a draft | Edit it and explicitly run the relevant command with the host's usual tools and permissions |
| Refine or restore a method without changing its history | `new NAME --from NAME@N` and edit the new draft |
| Recombine an existing method | `new OTHER --from NAME@N`, or `--uses NAME@N` to record a pinned reference |
| Keep a blocker worth revisiting | `new BLOCKER --need --summary 'What is missing'`, write the details, then publish |
| Check all revisions or references | `list --all` or `show NAME@N` |
| Stop suggesting the latest version | `retire NAME@N --note 'why it should no longer be used'` |
| Remove a draft without touching history | `discard NAME@N` previews the path; add `--yes` to delete just that draft |
| Copy a version into a new ordinary project directory | `export NAME@N --to tests/my-check` |
| Make a version discoverable as a separate Skill | `export NAME@N`; reload the host's Skill discovery afterward |

`from` records where the files came from. `uses` records references but does not copy or import them. Export does not bundle those references, change existing files, or wire a test into CI. Exports are independent copies: retiring a workshop entry does **not** remove or update them. Exporting the same revision twice to the default Skill location is a no-op; a different export already there is left untouched and reported instead of overwritten. New exports of a retired method require explicitly restoring a revision first. If you change a project test or Skill to use a method, record that change in the project as you normally would.

Retiring a method creates a metadata-only revision pinned to the immediately preceding snapshot, without copying its attachments. `show` verifies the original files; older full retirement snapshots remain readable. Retirement does not delete a draft that was targeting that revision, but the draft can no longer be published as that revision. Copy any work you want to retain before discarding it. `discard` requires the exact draft revision; an identically numbered history revision or other draft is never removed.

## Keep a small method without creating a draft

If the durable part is a paragraph rather than a source bundle, publish that paragraph directly. Only keep content you are allowed to retain. Include what led to the result and a condition where the method fails or does not apply. Add `--need` for an unresolved gap, not a recommended method.

```sh
node "$RA" keep handoff-check --summary 'Confirm the recipient can reproduce the handoff' \
  --on '交接演练' --avoid 'When the recipient has no authorized access' <<'EOF'
Compare the recipient's actual ability to recover the deliverable with the sender's
status report. A sent message is not proof the recipient can use it. Check access and
one concrete reproduction step first. Do not grant additional access as part of the check.
EOF
```

`keep` accepts up to 16 KiB of Markdown from `--file NOTE.md` or redirected stdin. Paths resolve from the project root; pass only material authorized for retention. Running without a file at an interactive terminal reports an error rather than waiting for a paste. It commits a new `NAME@1` directly, but refuses an existing name or initial draft. Optional `--note` can describe actual evidence; omitting it explicitly records that the workshop did not verify the text. To revise or add files later, use `new NAME --from NAME@1` and publish the draft. Nothing is collected at the end of a turn automatically.

## Cards and automatic hints

`card.json` is editable in a draft. Only `summary` is required. Prefer narrow path, code, error or situation triggers. Use `--on` for a distinctive request phrase. For a Chinese task and an English guide, for example, `--on '交接演练' --on 'handoff drill'` gives two independent ways to find the same method. Avoid entire sentences, private details and generic words. `--on` matches a user prompt, not the contents of a file read later. A distinctive code identifier or a narrow project path may work better when tasks arrive as file references. `--when repeated-failure` is an alternative trigger, not a filter on the other triggers. `keep` and `publish` may return advisory `warnings` for very short or generic `--on` and `--error` values. Warnings do not block publishing, change matching, or enter history.

If unsure, test a paraphrase and an unrelated request using `node "$RA" find --auto '…'`. For a correction, use e.g. `keep budget-floor --summary 'One occurrence suffices for deterministic faults' --limits coverage@1` with a guide on stdin. This does not inherit the old triggers or files. A plain `--uses` or `--from` never implies a correction.

Optional fields:

- `kind`: `method` (default) or `need`.
- `on`: phrases to match in a new request, e.g. `缓存串值`. ASCII alphanumeric terms match whole tokens. Multiword phrases with ASCII letters or digits at either edge also require a word boundary at that edge. Other phrases use substring matching after case and Unicode normalization. Avoid generic terms.
- `paths`: project-relative patterns. `*` matches within one path segment; `**` matches complete segments, including none.
- `signals`: case-sensitive identifiers or short literal snippets in returned reads and written/edited code, e.g. `cache_set` or `cache.set(`. Identifier signals match whole identifiers (`_` and `$` are not word breaks), not parts of longer names. Snippets containing punctuation such as `.` or `(` use literal substring matching. A signal is a hint, not semantic analysis of the code.
- `errors`: case-sensitive literal signatures for failed Bash results, configured with `--error 'distinctive error'`; keep them narrow, not generic words like `Error`.
- `when`: only `same-failure-after-edit` and `revisit-file` trigger automatic hints. The other situations are for `not_when` exclusions or manual search, not automatic matching or ranking. `after-failure` (a tool call failed in this request), `repeated-failure` (two or more failed tool calls), `same-failure-after-edit` (Pi and Claude: the same shell check fails in separate batches with a shared explicitly registered signature or identical sampled text, with a successful project edit in its own intervening batch; not proof of the same cause), `revisit-file` (editing or writing a file already edited or written in this request), `edited-cleanly` (the request has had a successful edit or write and no tool failure so far; this does not imply completion). These describe what is happening, not what the task is about, so a card about a missed distinction can be offered when the user's words differ from last time.
- `not_on`, `not_when`: phrases or situations that make a card **not** applicable. They remove the card from automatic Pi hints; manual `find` still returns it, flagged with `suppressedBy`, so the caller can judge the condition. `avoid` only explains the limit in the hint text.
- `avoid`: one short condition under which a method should not be suggested as a solution.
- `uses`, `from`: exact revision references.
- `contradicts`, `limits`, `resolves`, `refines`: repeatable pinned references, checked at publication. Only a method can `--resolves` a need. No automatic retirement, closure or endorsement. `show` lists inbound `relations` across history and marks current ones. `show` and `find` include up to two direct current `updates` for a matched revision, in the order above; no recursive expansion. Links do not move to a later target revision.
- `manual_only`: disable automatic discovery, including linked updates. Use `--manual-only` at creation and `new --from NAME@N --allow-auto` to clear it on a revision. With no trigger, nearby opt-in or explicit correction link, a publication is already manual-only.
- `nearby`: optional loose discovery for a method. Set with `--nearby` only if the summary names the conditions that make the method relevant. When no explicit prompt trigger matches, Pi may offer at most one weak lexical lead, only if separate clues overlap and there is a unique strongest match. Split independent Chinese conditions in the card with whitespace or punctuation; pieces of a single contiguous shared phrase do not count as multiple clues. It is not semantic search. Use narrow file or code triggers for reliable coverage.

To clear inherited fields at creation, use e.g. `new NAME --from NAME@N --clear on --clear paths`; the supported names are `on`, `paths`, `signals`, `errors`, `uses`, `when`, `not_on`, `not_when` and the four relation fields. Use `--no-nearby` to turn off inherited loose discovery. You can also set arrays to `[]` in a draft. Manual `find` also matches words in summaries and error signatures, including two-character abbreviations and single Han characters. `find --auto` checks only explicit triggers and respects mute and exclusions. `--nearby` is a host fallback, not a `find` mode. Use `node "$RA" find --auto --error 'Error: read ECONNRESET'` to check how a failed Bash result would match a card without running a command. Repeat `--error` to test separate text blocks; literal matching is case-sensitive. Use `find --when edited-cleanly` to test which cards a situation would surface, and `find TEXT --when SITUATION` to see what a negative trigger suppressed. `publish` and `show` include relevant matches of the opposite kind (`method`/`need`), including overlapping path patterns or shared error signatures. Missing matches say nothing about whether a better method exists.

## Boundaries

Run each agent from the intended project root. The Pi adapter looks in that working directory only; it does not search other projects or recover old chats. It reads card metadata at the start of a user request in a trusted project. The shared policy surfaces up to three distinct revisions per request, at most two at prompt time. It keeps the final slot from lower-ranked prompt candidates reappearing on weak tool evidence while an unseen diagnostic remains possible; it does not block tool-only leads on the basis of an unrelated diagnostic card. Pi and Claude merge tool evidence at the batch boundary; Codex decides per result. None forces a turn. An eligible correction can accompany an old hit without matching on its own. It counts against the same budget (one direct update per hit); with only one slot, the correction points back to the original in `via`. A first successful guide read can also surface one unseen direct contradiction or limit by itself. Successful `read`, `edit` and `write` use path triggers. Returned read text and edit/write text also use code signals. Only failed Bash results are checked for error signatures. Successful shell output is ignored for recall. Each hint includes a direct `guide` path and up to two matching card cues in `via`, not excerpts from tool output.

Path hints use paths relative to the resolved project root, even when the project is opened through a symlink; paths resolving outside that project are ignored. It compares actual `write` text and all `edit` replacement segments supplied by Pi; snippets do not match across separate edits. Read/Bash matching uses only the text Pi returned: up to eight content blocks, at most the first and last 24,000 characters of each, cut at a line boundary when possible. The adapter does not reopen files, read spooled logs, parse shell commands, or use structured output. An exact hash of the command identifies retries when the host exposes a completed tool batch. It does not retain or quote matched tool text; surfaced card metadata may appear in Pi's normal session history.

Revisions published or retired during a run are reflected on the next user prompt. If a specific revision turns out to be noise in the Pi hints, `mute NAME@N` suppresses its automatic hints on future prompts (and linked corrections are rechecked when opening a guide); `unmute NAME@N` restores them. This is an explicit project-local choice, not inferred from silence. Manual `find`, `show`, `publish` related results, and independent Skill exports are unaffected. New revisions are not muted automatically.

An independent capture gate counts completed work across the whole session, including in an empty workshop: three tool batches in Pi/Claude or five tool calls in Codex, accumulated across user turns. Structured reads confined to `.actrell/` do not count by themselves, but a batch that also contains other work still counts once. If no successful project-local `keep`, `new` or `publish` receipt was observed in the session, the gate may append one optional line after recall — at most once per session. The line asks the agent to save via the reactrell skill only if a transferable lesson emerged (`keep` for a clear conclusion, `new` for an unverified draft), and to ignore it otherwise. It uses no recall slot; when the combined output would exceed 4 KiB it waits for a natural boundary. It never forces a turn, infers that something was learned, or writes notes for the agent.

By default the adapters do not write `.actrell/usage.jsonl`. Start Pi or the host that launches the hooks with `REACTRELL_USAGE=1` to record metadata-only hint and successful structured guide-read events (`files/README.md`). Already opened guides are not suggested again in the same request, even when logging is off. `readsAfterHint` and `readsWithoutHint` count observed reads, not adoption; legacy unattributed reads count only toward `reads`. It stores no conversation text or file content, refuses linked logs, stops at 1 MiB, and does not fail the run if writing fails. `node "$RA" usage` summarizes any existing logs whether or not logging is enabled.

Keep `.actrell/` local unless you explicitly intend to share it. A bundle is limited to 128 regular files / 8 MiB; symlinks, hard links, hidden files and a few common credential file names are rejected. This is not secret scanning or a filesystem sandbox. Use a new draft rather than editing `.actrell/history/`. If publishing is interrupted, `show NAME@N` tells you whether that revision was committed. Concurrent writes to the same revision do not overwrite it.
