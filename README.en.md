# reActrell (English)

> A project-local workshop where coding agents invent checks and solutions — and meet them again in later work.

You keep asking for what you want, as usual. The model decides whether to try a new approach, verify it with ordinary tools, and what is worth keeping. No new agents, model APIs, databases, or fixed workflows.

**Hints are optional leads, not authorization, and not correctness claims.** The agent sees a short list of candidate methods with direct guide paths, and judges for itself whether to read them.

## Quick start

Requires Node.js 22.19+. No `npm install` needed. Install into an existing project from this repo:

```sh
git clone https://github.com/Ymjie/reActrell.git
cd reActrell

# Choose target hosts (composable)
node install.mjs /path/to/my-project --pi          # Pi 1.12 extension
node install.mjs /path/to/my-project --codex       # Codex CLI hooks
node install.mjs /path/to/my-project --claude      # Claude Code hooks
node install.mjs /path/to/my-project --pi --codex --claude  # all hosts
```

Start the host from your project root and confirm trust when asked.

```sh
cd /path/to/my-project
RA=.agents/skills/reactrell/run.mjs

node "$RA" list        # list methods in this project
node "$RA" --help      # full command reference
```

In Pi, `/reactrell` shows a summary of current methods and open needs.

## How it works

Suppose the model just fixed a cache-bleed bug. It can save a reusable check — "the same request, run alone and after a prior request, should produce the same result" — together with its applicability conditions and a counter-example:

```sh
node "$RA" keep request-history \
  --summary 'Check whether a request is silently changed by a prior request' \
  --on '缓存串值' --signal 'cache.set(' --path 'src/**/cache*.js' \
  --avoid 'not applicable when prior requests are meant to change the result' <<'EOF'
Compare running the request alone against running it after a prior request. A difference
is a lead worth investigating; agreement does not prove correctness.
EOF
```

Later, the user only says "make the quote endpoint faster". While reading the relevant code, the agent hits the `cache.set(` signal, and before its next reasoning step it sees the entry point of that method:

```
reActrell · Optional leads, not authorization. If relevant, read the guide; check applicability before use.
[{"ref":"request-history@1","summary":"...","via":["cache.set("],"guide":".actrell/history/request-history/1/files/README.md"}]
```

The agent decides for itself whether the quote endpoint should be request-history independent, then whether to read the guide and run the check.

**Triggers are not just topic matching.** A card can declare *situations* — a tool call failed in this request (`after-failure`), the same file was edited repeatedly (`revisit-file`), an edit succeeded with no failures so far (`edited-cleanly`) — plus negative conditions (`--not-on`, `--not-when`). Failed Bash results can match explicit error signatures (`--error`); successful shell output is always ignored.

## Supported hosts

| Host | Flag | Verified | Hint timing |
| --- | --- | --- | --- |
| Pi | `--pi` | 1.12 | End of turn (after parallel tools settle) |
| Codex CLI | `--codex` | 0.172.0 | Immediate, per event |
| Claude Code | `--claude` | 2.1.293 | Immediate, per event |

At most 3 distinct methods plus one optional save reminder per user request. See the [host capability matrix](docs/hosts.md).

## Core concepts

| Concept | Meaning |
| --- | --- |
| **method** | A reusable approach or check program with trigger conditions |
| **need** | An open problem; publishing a method surfaces related needs |
| **draft** | An editable revision; never hinted automatically |
| **published revision** | An immutable snapshot; `new --from NAME@N` derives a revised one |
| **situation** | An observed state within the current request, independent of topic |

## Documentation

Most docs are currently written in Chinese; the CLI and skill references are in English.

| Doc | Contents |
| --- | --- |
| [docs/install.md](docs/install.md) | Install, upgrade, downgrade, uninstall |
| [docs/cli.md](docs/cli.md) | Full CLI command reference |
| [docs/hosts.md](docs/hosts.md) | Host capability matrix and safety boundaries |
| [docs/how-it-works.md](docs/how-it-works.md) | Triggering, version semantics, data boundaries |
| [docs/development.md](docs/development.md) | Tests, layout, contributing |
| [docs/design.md](docs/design.md) | Motivation and historical judgments |
| [skills/reactrell/references/workshop.md](skills/reactrell/references/workshop.md) | Complete workshop command reference |
| [skills/reactrell/references/lab.md](skills/reactrell/references/lab.md) | lab.mjs interface notes |
| [examples/request-history/README.md](examples/request-history/README.md) | Reusable request-history check example |
| [evals/README.md](evals/README.md) | Evaluation commands and measured results |
| [cases/README.md](cases/README.md) | Frozen acceptance case set |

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

## Development

```sh
npm test                                        # 62 pass, 0 fail, 1 skipped (Pi RPC)
REACTRELL_TEST_PI="$(command -v pi)" npm test   # includes the offline Pi RPC check
```

## License

MIT © reActrell contributors
