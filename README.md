<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="reActrell logo"/>
</p>

<h1 align="center">reActrell</h1>

<p align="center">
  让 Agent 留下解题方法，而不只是留下答案。
</p>

<p align="center">
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%E2%89%A522.19-brightgreen?logo=node.js&logoColor=white" alt="Node ≥22.19"/></a>
  <a href="package.json"><img src="https://img.shields.io/badge/zero_dependencies-blue" alt="zero dependencies"/></a>
  <a href="https://github.com/Ymjie/reActrell/actions/workflows/ci.yml"><img src="https://github.com/Ymjie/reActrell/actions/workflows/ci.yml/badge.svg" alt="CI"/></a>
</p>

<p align="center"><a href="README.en.md">English</a> · 简体中文</p>

---

## 设计理念

**一次解题结束后，项目除了多一份结果，还能不能多一种解决问题的本事？** reActrell 的出发点是：值得留下的不只是「上次怎么做」，还有「怎么知道它有效，以及什么时候不该再用」。

- **留方法，不留整段对话。** 一次绕路暴露的盲点、一个能推翻假设的反例、一段可复用的检查，都可以连同证据和适用条件写入项目。旧方法有版本；新证据可以修订它，也可以让它退役。
- **在用得上的时候想起，而不是每次都背一遍。** 项目可以按请求短语、代码信号或宿主可观测的处境给出少量线索。即使用户换了说法，相关方法仍有机会出现；没有可靠线索，就不打扰。
- **继承的是检查，不是结论。** 提示只给入口，不是指令或执行授权。两个 Agent 用同一个错误前提独立验证，仍可能一致答错。真正可复用的是能暴露这种盲点的检查，而不是上一次得到的答案。

用户照常提需求。Agent 用原有工具发明、验证或放弃方法；reActrell 只提供项目内的留存、版本和发现机制，不引入新模型调用，也不规定解题流程。收到提示不等于交付更好；见[设计回顾](docs/design.md)与[评测记录](evals/README.md)。

---

## 快速上手

需要 Node.js 22.19+，不需要 `npm install`。从本仓库安装到一个已有的业务项目：

```sh
git clone https://github.com/Ymjie/reActrell.git
cd reActrell

node install.mjs /path/to/my-project --pi  # Pi 项目扩展
# 不带宿主标志时，仅复制通用 Skill。
```

从业务项目根启动宿主，按提示确认信任。

```sh
cd /path/to/my-project
RA=.agents/skills/reactrell/run.mjs

node "$RA" list        # 查看当前项目的方法
node "$RA" --help      # 完整命令列表
```

Pi 中输入 `/reactrell` 可查看方法摘要。

---

## 一个完整的例子

模型修复了一次缓存串语言的问题。它把「同一请求单独跑和接在另一请求之后跑，结果应该一样」写成一个可复用的检查，附上适用条件和反例：

```sh
node "$RA" keep request-history \
  --summary '检查请求是否被前置请求意外改变' \
  --on '缓存串值' --signal 'cache.set(' --path 'src/**/cache*.js' \
  --avoid '前置操作本来就应该改变结果时不适用' <<'EOF'
比较单独执行与先执行前置请求后执行的结果。出现差异才值得调查；一致不保证结果正确。
EOF
```

下次用户说「让报价接口快一点」。在 Pi 中，如果结构化读取返回的代码命中了 `cache.set(`，Agent 可以在下一步推理前看到这样的线索（节选）：

```
reActrell · Optional leads, not authorization. If relevant, read the guide; check applicability before use.
[{"ref":"request-history@1","summary":"...","via":["cache.set("],"guide":".actrell/history/request-history/1/files/README.md"}]
```

Agent 自己判断这次改造是否应与请求历史无关，再决定是否读取指南和运行检查。

**触发不只看话题。** `--when` 可以声明处境：请求内出现过失败（`after-failure`）、反复修改同一文件（`revisit-file`）、已成功编辑且无工具失败（`edited-cleanly`）。失败的 Bash 结果可通过 `--error` 触发错误签名；成功的 shell 输出一律忽略。`--not-on` / `--not-when` 是负向条件，命中时自动静音。

---

## 宿主集成

| 宿主 | 安装标志 | 验证状态 |
| --- | --- | --- |
| Pi 1.12 | `--pi` | 项目扩展；离线 RPC 和适配器回归覆盖 |
| Codex CLI | `--codex` | 实验性；仅用模拟 hook 事件验证 |
| Claude Code | `--claude` | 实验性；仅用模拟 hook 事件验证 |

Pi 每次请求最多提示 3 条不同方法和 1 条可选保存提醒。Codex CLI 和 Claude Code 尚未验证真实宿主的信任流程和上下文注入。详见[宿主集成说明](docs/hosts.md)。

---

## 核心概念

| 概念 | 说明 |
| --- | --- |
| **方法**（method） | 一段可复用的做法或检查程序，附带触发条件 |
| **需求**（need） | 当前尚未解决的问题，新方法发布时会返回相关需求供关联 |
| **草稿** | 编辑中的版本，不参与自动提示 |
| **已发布版本** | 不可修改的快照，`new --from` 可派生修订版 |
| **处境**（situation） | 当前请求内观察到的状态（失败、反复编辑等），与话题无关 |

---

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/install.md](docs/install.md) | 安装、升级、降级、卸载 |
| [docs/cli.md](docs/cli.md) | 完整 CLI 命令参考 |
| [docs/hosts.md](docs/hosts.md) | 宿主能力矩阵与安全边界 |
| [docs/how-it-works.md](docs/how-it-works.md) | 触发机制、版本语义、数据边界 |
| [docs/development.md](docs/development.md) | 测试、目录结构、贡献说明 |
| [docs/design.md](docs/design.md) | 项目动机与历史判断 |
| [README.en.md](README.en.md) | English README |
| [skills/reactrell/references/workshop.md](skills/reactrell/references/workshop.md) | workshop 命令完整参考 |
| [examples/request-history/README.md](examples/request-history/README.md) | 请求历史检查可复用示例 |
| [evals/README.md](evals/README.md) | 评测说明与实测结果 |

---

## 目录结构

```
reActrell/
├── assets/                    # 静态资源（logo 等）
├── cases/                     # 14 道冻结验收题 + holdout
├── docs/                      # 项目文档
├── evals/                     # 评测脚本与实测结果
├── examples/request-history/  # 可复用示例
├── skills/reactrell/          # Skill 主体（安装器复制的内容）
│   ├── SKILL.md               # Agent 入口说明
│   ├── run.mjs                # CLI 主入口
│   ├── lab.mjs                # 无状态起步函数
│   ├── hosts/                 # Pi / Codex / Claude 适配器
│   └── lib/                   # 匹配、版本、状态、工具库
├── tests/                     # 离线工程回归（63 个测试，零依赖）
└── install.mjs                # 安装器
```

---

## 开发与测试

```sh
npm test                                        # 离线回归，不调用模型
REACTRELL_TEST_PI="$(command -v pi)" npm test   # 包含 Pi 离线 RPC
```

---

## 许可证

[MIT](LICENSE)
