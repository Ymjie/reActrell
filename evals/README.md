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

# 任务措辞召回：英文卡 + case 11 标题索引 vs 无索引。各 1 次，可调 RECALL_REPEATS。
python3 -B evals/run_recall_eval.py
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

各组都关闭全局发现，按组显式传 `--skill` 和 `--extension`。Pi 1.12 下这两个显式路径仍生效；仅使用 `--no-extensions` 而不显式加载会丢失适配器。没有系统提示强制读 Skill。`seeded` 的 `src/**/*.mjs` 是刻意宽泛的实验条件，测线索送达后是否适用，不测语义检索。`original`、`localized` 仅用于 14。该题各组都在用户提示中带真实中文题名，其他题只要求读 `task.md`；文件内的文字不会自动匹配 `--on`。

`hint` 是指定版本的提示记录，`read_after_hint` 是随后同版本的 Pi 读取记录（可能是附件），`guide_requested` 是 Pi `read` 请求了指南。它们都不能证明方法改变了交付。通过 Bash 阅读也可能不被记录。`new_records` 列出结束时发现的非预装版本，不判断价值。`tokens` 累加每轮 Pi 报告的 `totalTokens`，含重复上下文，不等于收费 token。`timeout`、`truncated` 单列，不按正常交付计；11、14 这类纯数据题超时后另记 `artifact_status`。`pi_error`、`log_error`、`grader_error` 使批次停止，不算答错；重试创建新批次，分析时需保留所有无效尝试。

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

11 号空历史组（`batch-lsd6pfv6`）主动保存了 `replay-acceptance-coverage@1`。`fixtures/board-method/` 保留其原卡和正文。原卡只有 `acceptance replay`、`catch fault`。14 号实验**人工**追加的 `上线验收` 来自 11 号标题，正文没有改。离线检查验证原卡对中文题名不触发，追加后触发，两者都不匹配无关 README 请求。任务措辞召回机制（见 workshop.md）在相同 Pi 会话内发布时会自动完成这一步，不再需要手动追加 `--on`。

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

`hint` 只说明适配器发出了弱线索；`read_after_hint` 和 `guide_requested` 只说明随后读过指南。通过与否不能从一次运行推出正确率变化。`REACTRELL_RECALL=0` 可关闭这条链路后再对照。
