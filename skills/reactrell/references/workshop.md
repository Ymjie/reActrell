# Workbench and project data

Set `RA` to the absolute path of the installed `run.mjs`. Run `node "$RA" …` from the business project root; commands also accept `--project DIR`. Names are lowercase ASCII with single hyphens, up to 48 characters. Revisions are positive integers.

```sh
node "$RA" new request-history --summary 'Compare a request alone and after a prior request' \
  --on '缓存串值' --path 'src/**/cache*.js' --signal 'cache.set(' \
  --avoid 'When previous requests are supposed to change the result'
```

Edit the returned directory under `.actrell/drafts/`. A method can be a short explanation, a script in any language, a test, or several files. `README.md` explains what to run or read, inputs and outputs, limits, and what would make you choose another method. Keep reusable examples alongside it if allowed. Drafts are not suggested.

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

`card.json` is editable in a draft. Only `summary` is required. For a Chinese task and an English guide, for example, `--on '交接演练' --on 'handoff drill'` gives two independent ways to find the same method. Avoid entire sentences, private details and generic words. `--on` matches a user prompt, not the contents of a file read later. A distinctive code identifier or a narrow project path may work better when tasks arrive as file references. `--when repeated-failure` is an alternative trigger, not a filter on the other triggers.

If unsure, test a paraphrase and an unrelated request using `node "$RA" find --auto '…'`. A saved method that corrects a prior assumption can reference the old revision with `--uses NAME@N` without inheriting the old triggers or files.

Optional fields:

- `kind`: `method` (default) or `need`.
- `on`: phrases to match in a new request, e.g. `缓存串值`. ASCII alphanumeric terms match whole tokens. Multiword phrases with ASCII letters or digits at either edge also require a word boundary at that edge. Other phrases use substring matching after case and Unicode normalization. Avoid generic terms.
- `paths`: project-relative patterns. `*` matches within one path segment; `**` matches complete segments, including none.
- `signals`: case-sensitive identifiers or short literal snippets in returned reads and written/edited code, e.g. `cache_set` or `cache.set(`. Identifier signals match whole identifiers (`_` and `$` are not word breaks), not parts of longer names. Snippets containing punctuation such as `.` or `(` use literal substring matching. A signal is a hint, not semantic analysis of the code.
- `errors`: case-sensitive literal signatures for failed Bash results, configured with `--error 'distinctive error'`; keep them narrow, not generic words like `Error`.
- `when`: up to four situations observed by the Pi adapter during a request, for experience that belongs to a moment rather than a topic. `after-failure` (a tool call failed in this request), `repeated-failure` (two or more failed tool calls), `revisit-file` (editing or writing a file already edited or written in this request), `wrapping-up` (a completed turn after a successful edit or write, with no failure in this request). These describe what is happening, not what the task is about, so a card about a missed distinction can be offered when the user's words differ from last time.
- `not_on`, `not_when`: phrases or situations that make a card **not** applicable. They remove the card from automatic Pi hints; manual `find` still returns it, flagged with `suppressedBy`, so the caller can judge the condition. `avoid` only explains the limit in the hint text.
- `avoid`: one short condition under which a method should not be suggested as a solution.
- `uses`, `from`: exact revision references.
- `nearby`: optional loose discovery for a method. Set with `--nearby` only if the summary names the conditions that make the method relevant. When no explicit prompt trigger matches, Pi may offer at most one weak lexical lead, only if separate clues overlap and there is a unique strongest match. Split independent Chinese conditions in the card with whitespace or punctuation; pieces of a single contiguous shared phrase do not count as multiple clues. It is not semantic search. Use narrow file or code triggers for reliable coverage.

When Pi sees a completed `keep` or `publish` receipt in a successful Bash result, it stores short hashed phrases from the first sentence of the current user request and from the first heading of a task sheet that the request itself named and Pi read. In a later Pi session with no explicit match, if the new request wording uniquely overlaps a saved fingerprint, Pi may surface one weak hint (match: `similar task wording`). Ties are silenced. Fingerprints are stored per revision in `.actrell/recall/`, not in the card itself; the card and its history are unchanged. A task-wording hint is an optional lead, not evidence that the old assumptions or targets still apply. The hint links directly to the guide and suggests prioritizing a valid deliverable over optional refinements. It does not also point to the Skill or repeat the lead if the agent already opened the start of that guide in the same user request. An attachment read does not suppress it. The hint does not require another step or run anything. Muted or retired revisions are excluded from fallback hints; their index files are not deleted. `REACTRELL_RECALL=0` disables both indexing and fallback hints. Fingerprints are not secret: someone with the project can test guesses for short phrases.

With the experimental `REACTRELL_INTERFACE_RECALL=1` setting (off by default), Pi has one more weak fallback for a Markdown task sheet explicitly named by the user and read from its start if neither explicit matching nor wording fingerprints yield a stronger candidate. An indexed method's summary or `on` phrases must share at least two distinct English topic words with the heading and name the same case-sensitive call that appears in inline code near the top of the sheet. Argument names may differ. Pi checks only the first 4,096 characters already returned, before any fenced block; it does not store or quote the body or API names extracted from it. Ties, exclusions, muting and the same recall opt-out still apply. This fallback is not semantic search and is not exercised by plain CLI `find`.

To clear inherited fields at creation, use e.g. `new NAME --from NAME@N --clear on --clear paths`; the supported names are `on`, `paths`, `signals`, `errors`, `uses`, `when`, `not_on`, and `not_when`. Use `--no-nearby` to turn off inherited loose discovery. You can also set arrays to `[]` in a draft. Manual `find` also matches words in summaries and error signatures, including two-character abbreviations and single Han characters. `find --auto` limits lookup to explicit triggers and task-wording fallback when there is no explicit match. Use `node "$RA" find --auto --error 'Error: read ECONNRESET'` to check how a failed Bash result would match a card without running a command. Repeat `--error` to test separate text blocks; literal matching is case-sensitive. Use `find --when wrapping-up` to test which cards a situation would surface, and `find TEXT --when SITUATION` to see what a negative trigger suppressed. `publish` and `show` include relevant matches of the opposite kind (`method`/`need`), including overlapping path patterns or shared error signatures. Missing matches say nothing about whether a better method exists.

## Boundaries

Run each agent from the intended project root. The Pi adapter looks in that working directory only; it does not search other projects or recover old chats. It reads card metadata at the start of a user request in a trusted project. It can surface up to three distinct cards per user request, from the request itself, from situation triggers, or after a tool batch, before the next normal model step; it does not force an extra turn. Successful `read`, `edit` and `write` use path triggers. Returned read text and edit/write text also use code signals. Bash checks explicitly configured error signatures on failed results. For successful Bash results, it looks only for completed `keep` or `publish` receipts to update the optional task-wording index; it does not scan general successful output for hints or signals. A script or pipeline that prints an error but exits zero will not produce a Pi hint; use manual `find` or replay its text with `find --auto --error` to check the signature separately. Path hints use paths relative to the resolved project root, even when the project is opened through a symlink; paths resolving outside that project are ignored. It compares actual `write` text and all `edit` replacement segments supplied by Pi; snippets do not match across separate edits. Read/Bash matching uses only the text Pi returned: up to eight content blocks, at most the first and last 24,000 characters of each, cut at a line boundary when possible. The adapter does not reopen files, read spooled logs, scan shell commands, or use structured output. It does not retain or quote matched tool text; surfaced card metadata may appear in Pi's normal session history. Revisions published or retired during a run are reflected on the next user prompt. If a specific revision turns out to be noise in the Pi hints, `mute NAME@N` suppresses its automatic hints on future prompts; `unmute NAME@N` restores them. This is an explicit project-local choice, not inferred from silence. Manual `find`, `show`, `publish` related results, and independent Skill exports are unaffected. New revisions are not muted automatically.

When a request has revisited a file or recovered from a failure after an edit, the adapter may append one short, optional note suggesting that a reusable paragraph could be saved with `keep`. It appears at most once per user request, never blocks or forces a step, and is not a list of what to save. The adapter also appends metadata-only lines to `.actrell/usage.jsonl`: which card revisions were hinted and when a method file under `.actrell/history/` was later read. It stores no conversation text or file content, refuses linked logs, stops at 1 MiB, and does not fail the run if writing fails. `node "$RA" usage` summarizes those lines; both are local and unaffected by muting.

Keep `.actrell/` local unless you explicitly intend to share it. A bundle is limited to 128 regular files / 8 MiB; symlinks, hard links, hidden files and a few common credential file names are rejected. This is not secret scanning or a filesystem sandbox. Use a new draft rather than editing `.actrell/history/`. If publishing is interrupted, `show NAME@N` tells you whether that revision was committed. Concurrent writes to the same revision do not overwrite it.
