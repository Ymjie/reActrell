# <img src="assets/logo.svg" width="40" height="40" align="absmiddle" alt=""> reActrell

[简体中文](README.md) · English　[![CI](https://github.com/Ymjie/reActrell/actions/workflows/ci.yml/badge.svg)](https://github.com/Ymjie/reActrell/actions/workflows/ci.yml) [![Node.js ≥22.19](https://img.shields.io/badge/Node.js-%E2%89%A522.19-43853d)](https://nodejs.org/)

reActrell lets coding agents keep the checks they discover in a project, along with the evidence behind them and the limits of their use. When related code or failures turn up later, the agent can revisit a check, test it, or reject it.

## Why reActrell if I already have Skills?

**If you have a stable procedure and your host picks it up at the right time, a Skill is enough.** A Skill can bundle instructions, scripts, and examples. Hosts can select it automatically from its description.

reActrell addresses two other questions: **How do you keep a method you just discovered? What will bring it to mind when the next task sounds nothing like this one?**

Suppose you ask an agent to “make the quote endpoint faster.” You never mention caching or last month’s bug where quotes came back in the wrong language. The connection may only become apparent when the agent reads `cache.set(`.

- **With a Skill alone**, the agent can consult a request-isolation Skill if it recognizes the connection. A Skill description alone doesn’t guarantee a reminder when that line is read.
- **With reActrell’s Pi extension**, if the earlier check listed `cache.set(` as a signal, a Pi file read that returns it can surface the guide before the next reasoning step. The agent need not think to search for a language bug first.

The check asks: **Does the same request return the same result when run alone and after another request?** A difference might reveal a cache bug in a quote service. For a balance or a counter, that difference may be exactly right. Keep the question, not yesterday’s conclusion.

reActrell itself ships as a [Skill](skills/reactrell/SKILL.md). It shows agents how to use the bundled CLI to save, find, revise, and retire methods in `.actrell/`. The extension supplies event-driven hints. Saving is explicit: reActrell doesn’t collect transcripts. Hints don’t run scripts or trigger model calls. A mature method can also be [exported as a standalone Skill](skills/reactrell/references/workshop.md).

## Quick start

Requires Node.js 22.19+; no `npm install` needed. Replace `/path/to/my-project` with an existing project directory.

```sh
git clone https://github.com/Ymjie/reActrell.git
cd reActrell
node install.mjs /path/to/my-project --pi
```

`--pi` installs the Skill and the Pi 1.12 project extension. Omit the flag to install just the Skill and its CLI, **without event-driven hints**. Start Pi from the target project root, confirm trust, and use `/reactrell` to see what the project has collected.

The Codex CLI (`--codex`) and Claude Code (`--claude`) integrations are experimental. Tests cover simulated hook events, not live host trust or context injection. See the [integration notes](docs/hosts.md).

### Try a match without a model

A fresh project starts with no saved methods. This example saves a check in the target project, then simulates a code signal:

```sh
cd /path/to/my-project
RA=.agents/skills/reactrell/run.mjs

node "$RA" keep request-history \
  --summary 'Check whether a prior request unexpectedly changes the result' \
  --signal 'cache.set(' \
  --avoid 'Not for stateful operations such as balances or counters' <<'EOF'
Start two test instances in the same state. Request a quote in Chinese on the first.
On the second, request a quote in English, then the same Chinese quote.
Compare the language and amount of the two Chinese quotes.
EOF

node "$RA" find --auto --source 'cache.set(key, quote)'
```

Expect `request-history@1` in `matches` with `cache.set(` in `via`. This tests the trigger, not the endpoint. It doesn’t run the check or establish that a bug exists. [See the example checker](examples/request-history/check.mjs).

## Further reading

- In English: [Workshop and CLI](skills/reactrell/references/workshop.md) · [Checker building blocks](skills/reactrell/references/lab.md) · [Frozen cases](cases/README.md)
- Project guides in Chinese: [Installation and removal](docs/install.md) · [Matching and data boundaries](docs/how-it-works.md) · [Development and tests](docs/development.md)
- Background in Chinese: [Design retrospective](docs/design.md) · [Evaluation results and limitations](evals/README.md)

[MIT License](LICENSE)
