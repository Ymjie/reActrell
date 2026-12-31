# reActrell

**让正在解题的 Agent 发明检查和解法，并在后续工作中再次遇到它们。** 用户照常提需求；模型决定是否试新办法、用普通工具验证，以及哪些值得留下。不需要新 Agent、模型 API、数据库或固定工作流。

## 安装一次

需要 Node.js 22.19+，不需要 `npm install`。从本仓库安装到一个已有的业务项目，不更改个人配置：

```sh
node install.mjs /path/to/project --pi
cd /path/to/project
pi
```

只装通用 Skill 时去掉 `--pi`。它会放在 `.agents/skills/reactrell/`，由支持 Agent Skills 的宿主发现；单独使用时，模型何时加载它取决于宿主和模型。Pi 增强模式使用 Pi 1.12 的项目扩展；启动时按 Pi 正常流程确认是否信任该项目。运行中的 Pi 用 `/reload`，或新开会话。请从安装目录所在的**业务项目根**启动宿主。

### 升级之前复制安装的版本

安装器不覆盖现有 Skill。先把业务项目里的 `.agents/skills/reactrell/` 移到不参与 Skill 发现的备份目录（例如项目的 `.tmp/` 下），再用原来的选项运行 `install.mjs`，然后重启或 `/reload`。不要移动或删除 `.actrell/`，它是项目积累的数据。通过本地 Pi 包引用源码的用户只需重新加载。

## 它怎么参与工作？

例如，模型修复了一次缓存串语言的问题。它可以把「同一请求单独跑和接在另一请求之后跑，结果应该一样」写成一个普通的检查脚本，附上适用条件与反例。下次用户只说“让报价接口快一点”。如果 Agent 用 Pi 读取相关代码并命中先前留下的信号，下一步推理前就能看到检查入口；不用等到动手修改。失败的 Bash 结果也可以通过显式配置的报错特征召回方法。它自己判断报价是否应与请求历史无关，再决定是否改造或运行检查。**提示不是自动执行，也不是正确性结论。**

触发不只看话题：还可以用 `--when` 声明**处境**——请求内出现过失败、反复修改同一文件，或已经成功编辑且至今没有工具失败（`edited-cleanly`，不表示任务即将结束）；以及不适用的**负向条件**（`--not-on` / `--not-when`），命中后自动提示会直接静音，手动查找仍会显示并标明原因。模型在一次绕路后最多会收到一条可选的收尾提示：若这次产生了可复用的检查，可以用 `keep` 记一段话。`node "$RA" usage` 只汇总“哪条被提示、后来是否被读取”，不记录对话或代码内容。

[查看请求历史检查的可复用源码与留存方法](examples/request-history/README.md)。

小决策直接比较，不必调用 CLI。选项较多或要反复更新材料时，可以用 `assess` 对照证据和硬约束，或用 `distinguish` 选择下一项有区分力的观察。需要程序时可以复制 [JS 原语](skills/reactrell/lab.mjs) 或 [Python 示例](skills/reactrell/references/native.py)，在项目原生语言里检查表示、找反例或比较版本。模型也可以直接写自己的程序，不经过 reActrell。通过 `new --from` 可以复制和改进任何已保存的方法，无需继承特定接口。

| 组件 | 职责 |
| --- | --- |
| [`SKILL.md`](skills/reactrell/SKILL.md) | 给 Agent 的入口，说明何时值得制作、检验或复用方法 |
| [`lab.mjs`](skills/reactrell/lab.mjs) | 无状态、可复制的起步函数；[接口说明](skills/reactrell/references/lab.md) |
| [`run.mjs`](skills/reactrell/run.mjs) | 维护项目里的草稿、版本、引用、未解问题与导出；[命令说明](skills/reactrell/references/workshop.md) |
| [Pi 适配器](skills/reactrell/hosts/pi.ts) | 按卡片声明的请求短语、路径、读写信号、报错和处境呈现少量线索，不改工具、权限或模型调用次数 |

## 查看项目积累

Pi 里可以输入 `/reactrell` 查看当前项目的方法和未解问题；日常使用不需要调用它。

```sh
RA=.agents/skills/reactrell/run.mjs
node "$RA" list
node "$RA" find '缓存串值'
node "$RA" usage
node "$RA" --help
```

有价值的方法只需一段话时，`keep --file NOTE.md` 一次就能保存；有多份文件或要修订时，再用草稿。草稿和历史在业务项目的 `.actrell/`。方法以普通文件保存；短卡片只是发现入口，不限制方法结构。Pi 默认只认明确触发条件。给一项方法加 `--nearby`，没有明确请求匹配时才允许给出一条低置信的词面线索。提示有噪音时，可用 `mute NAME@N` 只静音自动提示，不影响手动查找。也可以留下一条具体的未解问题，新方法发布时会返回可供重看的相关问题。导出的 Skill 或项目检查器是独立副本，不会随旧版退役自动删除。不要把未授权的材料写入这些目录，也不要自动执行发现的脚本。

在源码仓库运行 `npm test` 进行离线工程回归，不启动模型。源码仓库中的 `ACTRELL_INTENT.md` 记录了项目动机与历史判断。

## 验收题集（冻结）

[`cases/`](cases/README.md) 有 14 道带程序化验证器的题，`holdout/` 是另需人工评分的行为提示。两者由 `cases/MANIFEST.sha256` 冻结，`npm test` 检查清单、初始状态和参考解。真实模型对照见 [评测命令和实测结果](evals/README.md)。

一次跨任务实验中，Qwen4-35B 先在出发屏任务留下[验收方法](evals/fixtures/board-method/README.md)，后来在售票机任务中[修订了重复次数建议](evals/fixtures/kiosk-refinement/README.md)。第二次召回用到了人工补充的中文触发词。原生组生成的文件也通过了验证，不能据此认定正确率提高。
