# 用 Pi 和 Qwen4-35B 做项目内对照

运行环境：Python 3.10+、Node 22.19+、Pi 1.12、本机配置好的 `magpie/icompify/qwen4-35b`。模型运行会花费额度；以下离线检查不会。

```sh
mkdir -p .tmp
TMPDIR="$PWD/.tmp" REACTRELL_TEST_PI="$(command -v pi)" npm test
python3 -B evals/test_runner.py
```

## 复跑

```sh
# 题名、组名、每组次数。可以只选一题一组。
python3 -B evals/run_cases.py 09-label-batch,10-stock-stream baseline,reactrell,seeded 1
python3 -B evals/run_transfer.py 12-posters baseline,reactrell,passive,seeded 1
python3 -B evals/run_transfer.py 14-ticket-kiosk original,localized,baseline 1

# 任务措辞召回：同一英文卡，有无 11 号标题索引。各 1 次，可调 RECALL_REPEATS。
python3 -B evals/run_recall_eval.py
# 更贴近日常用法：用户不附题名，只让模型读 task.md。
python3 -B evals/run_recall_eval.py --sheet-only
```

`run_transfer.py` 和 `run_cases.py` 共用一个入口，前者无参数默认跑 09、10 的四组。默认隐藏验证器，`HIDE_VERIFIER=0` 可开放给模型自测，正式评分仍使用题库原件。`PI_TIMEOUT` 为每次 Pi 的秒数（默认 420），另给验证器 30 秒。脚本检查选中题目的冻结清单，不拷贝 `solution/`，也不把上次输出带入下一次。不同重复轮换组序。工作副本和逐次刷新的 `results.jsonl` 在 `.tmp/eval-runs/batch-*/`。只在可信环境运行：这里用 `--approve`，模型有普通终端权限，副本和提示不是文件系统沙箱；评分可能执行候选代码。

| 组名 | 可发现 Skill | Pi 提示 | 初始方法 |
|---|---|---|---|
| `baseline` | 无 | 无 | 无 |
| `skill` | 有 | 无 | 无 |
| `reactrell` | 有 | 有 | 无 |
| `passive` | 有 | 无 | `examples/request-history` 指南与脚本 |
| `seeded` | 有 | 有 | 与 passive 相同 |
| `original` | 有 | 有 | 11 号运行中 Qwen 自己留下的卡片及正文 |
| `localized` | 有 | 有 | original 仅追加一个中文 `--on` |
| `auto_recall` | 有 | 有 | original 仅追加从 11 号任务标题生成的索引 |

各组都关闭全局发现，按组显式传 `--skill` 和 `--extension`。Pi 1.12 下这两个显式路径仍生效；仅使用 `--no-extensions` 而不显式加载会丢失适配器。没有系统提示强制读 Skill。`seeded` 的 `src/**/*.mjs` 是刻意宽泛的实验条件，测线索送达后是否适用，不测语义检索。`original`、`localized`、`auto_recall` 仅用于 14。默认给该题各组相同的中文题名；加 `--sheet-only` 时，各组都不附题名。文件内的文字不会自动匹配 `--on`，但读到明确提及的 Markdown 任务单标题后，可以尝试措辞召回。

`hint` 是指定版本的提示记录，`method_read` 是该版本有读取记录（可能是附件），`read_after_hint` 要求读取发生在提示之后，`guide_requested` 是 Pi `read` 请求了指南。通过 Bash 阅读可能不被记录。`new_records` 列出非预装版本；`linked_methods` 只列出通过 `from` 或 `uses` 明确引用预装版本的新增活跃方法。引用不代表内容正确，也不代表提示改变了交付。

`tokens` 累加每轮 Pi 报告的 `totalTokens`，含重复上下文，不等于收费 token。超时或报错时保留可读的观察记录；11、14 这类纯数据题另记 `artifact_status`，不把现场产物通过算作正常完成。`pi_error`、`log_error`、`grader_error` 使批次停止，不算答错；重试创建新批次，分析时保留无效尝试。

## 2026-12-31 开发题实测（不是盲测）

Pi 1.12.0、Node 26.15.1，隐藏验证器，每次 420 秒。按开发顺序追加冻结 09–10、11–12、13、14，没有根据模型输出改旧题判据。各格仅 1 次完整交付；部分运行并行，时间不能归因于某一组件。旧版 01–08 仅作工程回归，不与这轮合并；旧迁移脚本未自动验收，不能从提及次数推导正确率。

| 题 | 原生 秒 | 空历史 秒 | 预装方法 秒 | 预装组提示后读取 |
|---|---:|---:|---:|---|
| 09 标签打印与输入隔离 | 128.1 | 121.6 | 270.6 | 是 |
| 10 库存订阅重入（历史有意义） | 228.2 | 239.4 | 253.4 | 否 |
| 11 出发屏验收序列 | 176.5 | 301.9 | 178.6 | 是 |
| 12 海报预览 | 53.5 | 69.6 | 63.4 | 是 |

12 次完整交付全部通过。预装组 4/4 有提示，3/4 请求了指南且有读记录。12 号另跑 `passive` 83.9 秒，通过，未观察到指南读取。11 号预装组另有一次 `pi_error`；13 号绘图参数图原生 3 次 `pi_error`，没有可比较成绩。以上不能证明正确率或速度提升。

### 11 → 14：模型会不会推翻自己的旧建议？

11 号空历史组（`batch-lsd6pfv6`）主动保存了 `replay-acceptance-coverage@1`。`fixtures/board-method/` 保留其原卡和正文。原卡只有 `acceptance replay`、`catch fault`。14 号实验**人工**追加的 `上线验收` 来自 11 号标题，正文没有改。离线检查验证原卡对中文题名不触发，追加后触发，两者都不匹配无关 README 请求。新的任务措辞召回机制可以提供弱提示而不改原卡；下文单独记录这种对照，不与此前的人工追加实验合并。

- `localized`：239.7 秒完成，触发并读取指南，93 屏覆盖全部 84 种三屏记录。还保存了 [`replay-budget-floor@1`](fixtures/kiosk-refinement/README.md)（仅作为结果留档，不注入实验），明确引用旧指南第三条：125 屏最多只有 123 个三屏窗口，不够让每种情况出现 3 次；题目保证每次触发必错，故一次就足够。新卡仍只用了英文触发词。
- `baseline`：420.1 秒超时，但现场已生成的 93 屏文件用外部验证器复验也通过。不能把这次超时当作原生不会解。
- `original`：3 次模型返回 `error`，都没有提示，均无有效交付，不能比较原卡与中文卡的交付质量。

完整样本来自 `batch-juvx8a66`，另两次原卡错误来自 `batch-1979t67y`、`batch-8gr4ex0a`。本轮最终冻结清单摘要为 `893455e3e11511c0f650ccdd21de6dd1be1a63b2d871bd8c99f6fc7a46972a3f`。以上结果发生在调整 Skill 保存指引之前，新指引能否让模型自行留下合适的本地语言线索仍需另测。

## 任务措辞召回（11 → 14）

`evals/run_recall_eval.py` 只比较两件事：同一张英文触发词卡片，有没有从 11 号任务标题留下的召回索引。

| 组 | 卡片 | 索引 |
|---|---|---|
| `original` | `acceptance replay`、`catch fault` | 无 |
| `auto_recall` | 同上，不追加中文 `--on` | 用 11 号标题「出发屏上线验收」预建 `.actrell/recall/` |

索引由 `evals/build_recall_index.mjs` 按与 Pi 适配器相同的 `taskKeys` 生成，模拟同一次会话里 `keep` 成功回执后的写入，不改卡片、不改题目。14 号提示以「售票机上线验收」开头，与索引的唯一四字交集是「上线验收」。

在比较收益时，`original` 仍可通过 Skill 或命令主动查找旧方法；这是要保留的对照能力。`REACTRELL_RECALL=0` 可关闭项目内的措辞召回；跑 `auto_recall` 对照时不要设置它。

### 交付提醒：实测与限制

早期带题名的实验组 3 次均收到提示、随后读取指南：2 次在交付前报错，1 次超时。超时运行里，约第 267 秒已有覆盖全部 84 种窗口的状态序列，但没有生成 `tape.json`。事后把状态序列转成规定格式并用旧机型补上票价，得到的文件通过冻结验证器；这不是原运行的交付，原评分不变。同期无索引对照也超时且没有交付。记录：`recall-eval-jjs3ytid`、`recall-retry-qbesl78q`、`recall-retry2-ad3nlubv`。

据此只调整措辞弱提示：旧方法的前提不是本次要求；已有可行文件结果时，可先按要求落盘、检查，再决定是否优化。不改题目、评分、原卡和指南，不增加模型调用。

| 用户提示 | 组 | 送达与读取 | 交付 |
|---|---|---|---|
| 带题名 | `auto_recall` · `batch-ms572t4m` | 有提示，之后读指南；新方法引用原版 | 297.4 秒通过，111 屏 |
| 带题名 | `original` · `batch-iarmdq1b` | 无提示，自行找到指南；新方法也引用原版 | 216.0 秒通过，110 屏 |
| 只提 `task.md` | `original` · `batch-taseu03f` | 无提示，未观察到读指南 | 160.3 秒报错，无交付 |
| 只提 `task.md` | `auto_recall` · `batch-v3sf240d` | 读任务单后收到提示，随后读指南 | 420 秒超时，无交付 |

带题名的两组都覆盖 84 种窗口，并各自留下了引用旧方法的新版本、解释为什么不用重复三次。实验组新笔记称有 30 种有向转移，按题目操作规则实际有 24 种；通过的是交付文件，不是笔记里的每个断言。只提任务单的实验确认了提示送达与读取，没有有效的交付对照。这些运行不能证明新增提醒或自动召回提高了正确率、交付率或速度。
