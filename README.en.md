<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="reActrell logo"/>
</p>

<h1 align="center">reActrell</h1>

<p align="center">
  Give coding agents a place to keep methods, not just answers.
</p>

<p align="center">
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%E2%89%A522.19-brightgreen?logo=node.js&logoColor=white" alt="Node ≥22.19"/></a>
  <a href="package.json"><img src="https://img.shields.io/badge/zero_dependencies-blue" alt="zero dependencies"/></a>
  <a href="https://github.com/Ymjie/reActrell/actions/workflows/ci.yml"><img src="https://github.com/Ymjie/reActrell/actions/workflows/ci.yml/badge.svg" alt="CI"/></a>
</p>

<p align="center">English · <a href="README.md">简体中文</a></p>

---

## Design philosophy

**After a task is done, can a project keep a better way to solve problems, not just one more result?** reActrell starts with the idea that what matters is not only what worked last time, but how we knew it worked and when it should not be used again.

- **Keep the method, not the transcript.** A detour can expose a blind spot; a counterexample can overturn an assumption; a small check can outlive the bug that inspired it. Save the method with its evidence and limits. New evidence can justify a revision or retirement.
- **Recall only when there is a reason.** A request phrase, a code signal, or a situation the host can observe can surface a few relevant leads. The user need not use the same wording again. Without a reliable cue, stay quiet.
- **Inherit the check, not the conclusion.** A hint is an entry point, not an instruction or authorization. Two agents can verify independently and still agree on the wrong answer if they share a false premise. What is worth reusing is the check that exposes that blind spot, not yesterday’s answer.

Users keep asking for what they need. Agents use their existing tools to invent, test, or abandon approaches. reActrell provides project-local storage, versioning, and discovery without adding model calls or prescribing a workflow. Receiving a hint is not evidence of a better outcome; see the [design retrospective](docs/design.md) and [evaluation notes](evals/README.md).

---

## Quick start

Requires Node.js 22.19+. No `npm install` needed. Install into an existing project from this repo:

```sh
git clone https://github.com/Ymjie/reActrell.git
cd reActrell

node install.mjs /path/to/my-project --pi  # Pi project extension
# Omit the host flag to copy only the generic Skill.
```

Start the host from your project root and confirm trust when asked.

```sh
cd /path/to/my-project
RA=.agents/skills/reactrell/run.mjs

node "$RA" list        # list methods in this project
node "$RA" --help      # full command reference
```

In Pi, `/reactrell` shows a summary of current methods and open needs.

---

## A complete example

The model just fixed a cache-bleed bug. It saves a reusable check — "the same request, run alone and after a prior request, should produce the same result" — with its applicability conditions and a counter-example:

```sh
node "$RA" keep request-history \
  --summary 'Check whether a request is silently changed by a prior request' \
  --on 'cache bleed' --signal 'cache.set(' --path 'src/**/cache*.js' \
  --avoid 'not applicable when prior requests are meant to change the result' <<'EOF'
Compare running the request alone against running it after a prior request.
A difference is a lead worth investigating; agreement does not prove correctness.
EOF
```

Later, the user says only “make the quote endpoint faster.” In Pi, if a structured file read returns code matching `cache.set(`, the agent can see a lead like this before its next reasoning step (excerpt):

```
reActrell · Optional leads, not authorization. If relevant, read the guide; check applicability before use.
[{"ref":"request-history@1","summary":"...","via":["cache.set("],"guide":".actrell/history/request-history/1/files/README.md"}]
```

The agent decides for itself whether the quote endpoint should be history-independent, then whether to read the guide and run the check.

**Triggers are not just topic matching.** `--when` declares situational states: a tool call failed in this request (`after-failure`), the same file was edited more than once (`revisit-file`), an edit succeeded with no failures so far (`edited-cleanly`). Failed Bash results can match explicit error signatures (`--error`); successful shell output is always ignored. `--not-on` and `--not-when` are negative conditions that suppress automatic hints when matched.

---

## Host integrations

| Host | Flag | Verification status |
| --- | --- | --- |
| Pi 1.12 | `--pi` | Project extension covered by offline RPC and adapter tests |
| Codex CLI | `--codex` | Experimental; tested with simulated hook events only |
| Claude Code | `--claude` | Experimental; tested with simulated hook events only |

Pi can show up to three distinct methods and one optional save reminder per request. Live host trust and context injection have not been verified for Codex CLI or Claude Code. See the [integration notes](docs/hosts.md).

---

## Core concepts

| Concept | Meaning |
| --- | --- |
| **method** | A reusable approach or check program with trigger conditions |
| **need** | An open problem; publishing a method surfaces related needs |
| **draft** | An editable revision; never hinted automatically |
| **published revision** | An immutable snapshot; `new --from NAME@N` derives a revised one |
| **situation** | An observed state within the current request, independent of topic |

---

## Documentation

Most project guides are in Chinese; the workshop and Skill references are in English.

| Doc | Contents |
| --- | --- |
| [docs/install.md](docs/install.md) | Install, upgrade, downgrade, uninstall |
| [docs/cli.md](docs/cli.md) | Full CLI command reference |
| [docs/hosts.md](docs/hosts.md) | Host capability matrix and safety boundaries |
| [docs/how-it-works.md](docs/how-it-works.md) | Triggering, version semantics, data boundaries |
| [docs/development.md](docs/development.md) | Tests, layout, contributing |
| [docs/design.md](docs/design.md) | Motivation and historical judgments |
| [README.md](README.md) | Chinese README |
| [skills/reactrell/references/workshop.md](skills/reactrell/references/workshop.md) | Complete workshop command reference |
| [examples/request-history/README.md](examples/request-history/README.md) | Reusable request-history check example |
| [evals/README.md](evals/README.md) | Evaluation commands and measured results |

---

## Repository layout

```
reActrell/
├── assets/                    # static assets (logo)
├── cases/                     # 14 frozen acceptance cases + holdout
├── docs/                      # project documentation
├── evals/                     # evaluation scripts and results
├── examples/request-history/  # reusable example
├── skills/reactrell/          # the skill itself (what the installer copies)
│   ├── SKILL.md               # agent-facing entry
│   ├── run.mjs                # CLI entry
│   ├── lab.mjs                # stateless building blocks
│   ├── hosts/                 # Pi / Codex / Claude adapters
│   └── lib/                   # matching, versioning, state, utilities
├── tests/                     # offline engineering regressions (63 tests, zero deps)
└── install.mjs                # installer
```

---

## Development

```sh
npm test                                        # offline tests; no model calls
REACTRELL_TEST_PI="$(command -v pi)" npm test   # includes the offline Pi RPC check
```

---

## License

[MIT](LICENSE)
