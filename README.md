<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="reActrell logo"/>
</p>

<h1 align="center">reActrell</h1>

<p align="center">
  让正在解题的 Agent 发明检查和解法，并在后续工作中再次遇到它们。
  <br/>
  <em>A project-local workshop where coding agents invent checks and solutions, and meet them again in later work.</em>
</p>

<p align="center">
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%E2%89%A522.19-brightgreen?logo=node.js&logoColor=white" alt="Node ≥22.19"/></a>
  <a href="package.json"><img src="https://img.shields.io/badge/zero_dependencies-blue" alt="zero dependencies"/></a>
  <img src="https://img.shields.io/badge/Pi%201.12-supported-6366f1" alt="Pi 1.12"/>
  <img src="https://img.shields.io/badge/Codex%200.172-supported-0ea5e9" alt="Codex 0.172"/>
  <img src="https://img.shields.io/badge/Claude%20Code%202.1-supported-7c3aed" alt="Claude Code 2.1"/>
</p>

---

用户照常提需求；模型决定是否试新办法、用普通工具验证，以及哪些值得留下。不需要新 Agent、模型 API、数据库或固定工作流。

**提示不是自动执行，也不是正确性结论。** Agent 看到的是可选线索和直达指南的路径，自己判断是否采用。

## 快速上手

需要 Node.js 22.19+，不需要 `npm install`。从本仓库安装到一个已有的业务项目：

```sh
git clone https://github.com/Ymjie/reActrell.git
cd reActrell

# Choose target hosts (composable)
node install.mjs /path/to/my-project --pi          # Pi 1.12 extension
node install.mjs /path/to/my-project --codex       # Codex CLI hooks
node install.mjs /path/to/my-project --claude      # Claude Code hooks
node install.mjs /path/to/my-project --pi --codex --claude  # all hosts
```

从业务项目根启动宿主，按提示确认信任。

```sh
cd /path/to/my-project
RA=.agents/skills/reactrell/run.mjs

node "$RA" list        # 查看当前项目的方法
node "$RA" --help      # 完整命令列表
```

Pi 中输入 `/reactrell` 可查看方法摘要。

## 它怎么工作？

例如，模型修复了一次缓存串语言的问题，把「同一请求单独跑和接在另一请求之后跑，结果应该一样」写成一个可复用的检查脚本，附上适用条件与反例：

```sh
node "$RA" keep request-history \
  --summary '检查请求是否被前置请求意外改变' \
  --on '缓存串值' --signal 'cache.set(' --path 'src/**/cache*.js' \
  --avoid '前置操作本来就应该改变结果时不适用' <<'EOF'
比较单独执行与先执行前置请求后执行的结果。出现差异才值得调查；一致不保证结果正确。
EOF
```

下次用户说「让报价接口快一点」。Agent 读取相关代码时命中了 `cache.set(` 信号，下一步推理前就能看到这份方法的入口：

```
reActrell · Optional leads, not authorization. If relevant, read the guide; check applicability before use.
[{"ref":"request-history@1","summary":"...","via":["cache.set("],"guide":".actrell/history/request-history/1/files/README.md"}]
```

Agent 自己判断这次改造是否应与请求历史无关，再决定是否读取指南和运行检查。

**触发不只看话题。** 还可以用 `--when` 声明处境——请求内出现过失败（`after-failure`）、反复修改同一文件（`revisit-file`）、已成功编辑且无工具失败（`edited-cleanly`）——以及 `--not-on` / `--not-when` 负向条件。失败的 Bash 结果可通过 `--error` 触发；成功的 shell 输出一律忽略。

## 支持的宿主

| 宿主 | 安装标志 | 实测版本 | 提示时机 |
| --- | --- | --- | --- |
| Pi | `--pi` | 1.12 | 轮末（并行工具结束后合并） |
| Codex CLI | `--codex` | 0.172.0 | 每个事件即时 |
| Claude Code | `--claude` | 2.1.293 | 每个事件即时 |

每次请求最多 3 条不同方法 + 1 条可选保存提醒。详见[宿主能力矩阵](docs/hosts.md)。

## 核心概念

| 概念 | 说明 |
| --- | --- |
| **方法**（method） | 一段可复用的做法或检查程序，附带触发条件 |
| **需求**（need） | 当前尚未解决的问题，新方法发布时会返回相关需求供关联 |
| **草稿** | 编辑中的版本，不参与自动提示 |
| **已发布版本** | 不可修改的快照，`new --from` 可派生修订版 |
| **处境**（situation） | 当前请求内观察到的状态（失败、反复编辑等），与话题无关 |

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/install.md](docs/install.md) | 安装、升级、降级、卸载 |
| [docs/cli.md](docs/cli.md) | 完整 CLI 命令参考 |
| [docs/hosts.md](docs/hosts.md) | 宿主能力矩阵与安全边界 |
| [docs/how-it-works.md](docs/how-it-works.md) | 触发机制、版本语义、数据边界 |
| [docs/development.md](docs/development.md) | 测试、目录结构、贡献说明 |
| [docs/design.md](docs/design.md) | 项目动机与历史判断 |
| [skills/reactrell/references/workshop.md](skills/reactrell/references/workshop.md) | workshop 命令完整参考 |
| [skills/reactrell/references/lab.md](skills/reactrell/references/lab.md) | lab.mjs 接口说明 |
| [examples/request-history/README.md](examples/request-history/README.md) | 请求历史检查可复用示例 |
| [evals/README.md](evals/README.md) | 评测说明与实测结果 |
| [cases/README.md](cases/README.md) | 冻结验收题集说明 |

## 目录结构

```
reActrell/
├── assets/                    # 静态资源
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

## 开发与测试

```sh
npm test                                    # 62 通过，0 失败，1 跳过（Pi RPC）
REACTRELL_TEST_PI="$(command -v pi)" npm test   # 包含 Pi 离线 RPC
```

## 许可证

MIT © reActrell contributors
