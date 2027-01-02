<h1 align="center"><img src="assets/logo.svg" width="40" height="40" align="absmiddle" alt=""> reActrell</h1>

<p align="center">
  简体中文 · <a href="README.en.md">English</a>　
  <a href="https://github.com/Ymjie/reActrell/actions/workflows/ci.yml"><img src="https://github.com/Ymjie/reActrell/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%E2%89%A522.19-43853d" alt="Node.js ≥22.19"></a>
</p>

<p align="center">答案属于眼前的问题，方法却能抵达尚未提出的问题。</p>

## 已经有 Skill，为什么还需要 reActrell？

**如果你已经有一套稳定的做法，宿主也能在合适的时候选中它，一个 Skill 就够了。** Skill 可以把说明、脚本和示例放在一起，宿主也可以根据描述自动加载它。

reActrell 关注的是另外两个问题：**今天刚发现的办法，怎么留给下一次？下一次连问题都换了个说法，谁会想起它？**

比如，你只说「让报价接口快一点」。这句话没提缓存，更没提上个月修过的串语言问题。直到 Agent 读到 `cache.set(`，那次修复才可能和眼前的改动有关。

- **只用 Skill**：Agent 如果想到了请求隔离，可以查阅相应 Skill。Skill 的描述本身并不保证读到这行代码时就会有提醒。
- **加上 reActrell 的 Pi 扩展**：如果上次留下的检查把 `cache.set(` 设为信号，Pi 读到它后，扩展会在下一步推理前提示检查入口。Agent 不必先想到要搜「串语言」。

这条检查是：**同一请求单独执行，和接在另一请求之后执行，结果是否一致？** 对报价接口，差异可能暴露缓存串值；对余额或计数器，差异可能恰恰是正确行为。值得继承的是这个问题，而不是上一次的结论。

reActrell 本身也提供 [Skill](skills/reactrell/SKILL.md)。它教 Agent 用随附的 CLI 在 `.actrell/` 里保存、查找、修订或退役方法；扩展负责按事件提示。保存需要明确操作，不会自动收集对话。召回只搭载宿主原本的模型请求；只有在非线性工作轨迹或深度探索结束时，才可能请 Agent 多做一次收尾复核。常规线性任务不续轮，reActrell 不自动执行方法或保存记录。方法成熟后，还能[导出为独立 Skill](skills/reactrell/references/workshop.md)。

## 快速上手

需要 Node.js 22.19+，无需先安装项目依赖。把 `/path/to/my-project` 换成已有项目的路径。

```sh
git clone https://github.com/Ymjie/reActrell.git
cd reActrell
node install.mjs /path/to/my-project --pi
```

`--pi` 安装 Skill 和 Pi 1.12 项目扩展。不加标志则只安装 Skill 和随附 CLI，**不会启用事件提示**。从目标项目根目录启动 Pi，确认信任后，可用 `/reactrell` 查看项目积累。

Codex CLI（`--codex`，已验证 0.172.0）和 Claude Code（`--claude`，已验证 2.1.358）支持请求和工具召回，以及 `Stop` 收尾复核。Codex 需要项目信任（`--trust`）。详见[宿主集成说明](docs/hosts.md)。

如果 [`reactrell` 已在 npm 上可用](https://www.npmjs.com/package/reactrell)，也可在目标项目根运行 `pi install npm:reactrell --local`。它和 `--pi` 是两种安装方式，不要在同一个项目叠加。

### 不启动模型，试一次匹配

新项目里没有预置方法。下面的示例会在目标项目中保存一条检查，再用一行代码模拟触发信号：

```sh
cd /path/to/my-project
RA=.agents/skills/reactrell/run.mjs

node "$RA" keep request-history \
  --summary '检查前一个请求是否意外改变了当前结果' \
  --signal 'cache.set(' \
  --avoid '不适用于余额、计数器等依赖历史的操作' <<'EOF'
从相同初态启动两份测试副本。第一份只请求中文报价，第二份先请求英文报价，
再请求同一份中文报价。比较两份中文结果的语言和金额。
EOF

node "$RA" find --auto --source 'cache.set(key, quote)'
```

预期在 `matches` 中看到 `request-history@1`，`via` 包含 `cache.set(`。这只验证触发条件，不运行检查，也不证明接口有问题。[查看可运行的检查示例](examples/request-history/README.md)。

## 进一步了解

- 使用：[安装、升级与卸载](docs/install.md) · [CLI 参考](docs/cli.md) · [匹配与数据边界](docs/how-it-works.md) · [变更日志](CHANGELOG.md)
- 设计：[项目动机](https://github.com/Ymjie/reActrell/blob/main/docs/design.md) · [评测与局限](https://github.com/Ymjie/reActrell/blob/main/evals/README.md) · [冻结验收题](https://github.com/Ymjie/reActrell/tree/main/cases)
- 开发：[项目结构与测试](https://github.com/Ymjie/reActrell/blob/main/docs/development.md) · [检查工具接口](skills/reactrell/references/lab.md) · [MIT 许可证](LICENSE)
