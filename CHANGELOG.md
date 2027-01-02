# Changelog

## 0.3.0

- **Capture at the end of a turn.** The mid-task work counter is gone. Pi, Claude Code, and Codex can request one final review for recovery after a failure, repeated edits across batches, multiple edit/check cycles, edits revisiting the previous turn, or unusually deep work. Routine linear turns, a failed last batch, and turns with a successful save receipt do not trigger a review. Saving remains explicit.
- **Host integrations.** The project installer registers Claude Code and Codex hooks, including `Stop`. Pi exposes the capture status and reason in `/reactrell explain`. Command hooks serialize concurrent updates with atomic, expiring state files; Codex accepts native `Bash` and multi-file `apply_patch` events.
- **Less noisy recall and logging.** Generic situations (`after-failure`, `repeated-failure`, `edited-cleanly`) no longer trigger automatic recall; they remain available for exclusions and manual lookup. Usage logging is off by default; set `REACTRELL_USAGE=1` to opt in. Existing logs remain readable.
- **Drafts and upgrades.** Related drafts can include drafts of the same kind. `card.json` and saved methods do not need migration. Update the installed Skill copy and host hook configuration as described in [Installation and upgrades](docs/install.md).

## 0.2.0

- Initial Git release: project-local workshop, versioned methods and drafts, Pi recall, and a frozen evaluation suite.
