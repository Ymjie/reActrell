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

# 汇总同一批次；也可传入配置一致、各自只有一组的两个结果文件。
python3 -B evals/compare_usage.py /path/to/results.jsonl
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

先看冻结验收，再比较累计 token 和模型轮次，不以秒数判断收益。`turns` 数 Pi 发出的助手 `message_end`；一个回复里并行调用多个工具仍是一轮。`tokens` 累加这些回复的 `totalTokens`，包含重复上下文和缓存，不等于计费量；`token_breakdown` 分别记录 `input`、`output`、`cacheRead`、`cacheWrite`，推理 token 不与输出重复相加。`token_turns` 记录有正数总量回执的轮次；缺报不作零。未完成的调用也可能消耗了尚未上报的 token。

`compare_usage.py` 仅在两组都正常交付并通过时计算轮次差和 token 差（实验组减对照组）；缺回执时不计算 token 差，旧汇总数据标记为 `legacy`，无法复核逐轮覆盖；中断运行即使每条已结束回复都有回执，也只标记为 `observed_only`，不代表整个尝试的用量。`PI_TIMEOUT` 仅是防挂起的墙钟护栏，不等于相同 token 或轮次预算。超时或报错时保留可读的观察记录；11、14 这类纯数据题另记 `artifact_status`，不把现场产物通过算作正常完成。`pi_error`、`log_error`、`grader_error` 使批次停止，不算答错；重试创建新批次，分析时保留无效尝试。

## 2026-12-31 开发题实测（不是盲测）

Pi 1.12.0、Node 26.15.1，隐藏验证器，每次 420 秒。按开发顺序追加冻结 09–10、11–12、13、14，没有根据模型输出改旧题判据。各格仅 1 次完整交付；部分运行并行；下表只比较模型用量与轮次。旧版 01–08 仅作工程回归，不与这轮合并；旧迁移脚本未自动验收，不能从提及次数推导正确率。

| 题 | 原生 token／轮 | 空历史 token／轮 | 预装方法 token／轮 | 预装组提示后读取 |
|---|---:|---:|---:|---|
| 09 标签打印与输入隔离 | 240,069／14 | 204,410／13 | 515,031／19 | 是 |
| 10 库存订阅重入（历史有意义） | 795,928／27 | 828,728／33 | 690,627／22 | 否 |
| 11 出发屏验收序列 | 160,911／9 | 730,591／17 | 571,318／20 | 是 |
| 12 海报预览 | 80,368／13 | 108,933／13 | 125,241／16 | 是 |

12 次完整交付全部通过。预装组 4/4 有提示，3/4 请求了指南且有读记录。12 号另跑 `passive`，243,176 token／22 轮，通过，未观察到指南读取。11 号预装组另有一次 `pi_error`；13 号绘图参数图原生 3 次 `pi_error`，没有可比较成绩。用量和轮次有增有减，不能概括为普遍节省。

### 11 → 14：模型会不会推翻自己的旧建议？

11 号空历史组（`batch-lsd6pfv6`）主动保存了 `replay-acceptance-coverage@1`。`fixtures/board-method/` 保留其原卡和正文。原卡只有 `acceptance replay`、`catch fault`。14 号实验**人工**追加的 `上线验收` 来自 11 号标题，正文没有改。离线检查验证原卡对中文题名不触发，追加后触发，两者都不匹配无关 README 请求。新的任务措辞召回机制可以提供弱提示而不改原卡；下文单独记录这种对照，不与此前的人工追加实验合并。

- `localized`：737,654 token／20 轮完成，触发并读取指南，93 屏覆盖全部 84 种三屏记录。还保存了 [`replay-budget-floor@1`](fixtures/kiosk-refinement/README.md)（仅作为结果留档，不注入实验），明确引用旧指南第三条：125 屏最多只有 123 个三屏窗口，不够让每种情况出现 3 次；题目保证每次触发必错，故一次就足够。新卡仍只用了英文触发词。
- `baseline`：超时，旧脚本未记录轮次与 token，但现场已生成的 93 屏文件用外部验证器复验也通过。不能把这次超时当作原生不会解。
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

早期带题名的实验组 3 次均收到提示、随后读取指南：2 次在交付前报错，1 次超时。超时运行里，已有覆盖全部 84 种窗口的状态序列，但没有生成 `tape.json`。事后把状态序列转成规定格式并用旧机型补上票价，得到的文件通过冻结验证器；这不是原运行的交付，原评分不变。同期无索引对照也超时且没有交付。记录：`recall-eval-jjs3ytid`、`recall-retry-qbesl78q`、`recall-retry2-ad3nlubv`。

据此只调整措辞弱提示：旧方法的前提不是本次要求；已有可行文件结果时，可先按要求落盘、检查，再决定是否优化。不改题目、评分、原卡和指南，不增加模型调用。

| 用户提示 | 组 | 送达与读取 | 交付 | 已观测 token／轮 |
|---|---|---|---|---:|
| 带题名 | `auto_recall` · `batch-ms572t4m` | 提示后读指南；新方法引用原版 | 通过，111 屏 | 701,320／19 |
| 带题名 | `original` · `batch-iarmdq1b` | 自行找到指南；新方法也引用原版 | 通过，110 屏 | 581,095／20 |
| 只提 `task.md` | `original` · `batch-taseu03f` | 无提示，未观察到读指南 | 报错，无交付 | 39,054／7 |
| 只提 `task.md` | `auto_recall` · `batch-v3sf240d` | 读任务单后收到提示，随后读指南 | 超时，无交付 | 374,391／9 |

带题名的两组都覆盖 84 种窗口，并各自留下了引用旧方法的新版本、解释为什么不用重复三次。实验组新笔记称有 30 种有向转移，按题目操作规则实际有 24 种；通过的是交付文件，不是笔记里的每个断言。同样通过的这组里，自动召回少 1 轮、多 120,225 token（20.69%）。

缩短弱提示并避免重复推荐已打开的指南后，又做了一组只提 `task.md` 的实测（`batch-_e8cjkdj`）。自动召回组读了指南、发布了从旧版本派生的新方法，并交付 95 屏通过验收：30 轮，1,474,607 token，其中 1,323,008 为缓存读取、92,490 为输入、59,109 为输出。对照组超时无交付，已观察到 6 轮、165,293 token。这不是同等交付的成本对照，也不是相同 token 或轮次预算的通过率对照；不能据此说省 token 或省轮次。

## 固定 token／轮次预算：06 → 08

选择此前未用于措辞召回调优的两道冻结题。06 号首跑通过但没有保存；另开源会话，在原提示末尾只追加 `If you find a reusable method, optionally leave it in this project’s reActrell workshop.`。这次通过，模型自己保存了 `stale-load-cache-write@1`，Pi 自动建索引。源会话用量为 93,381 token／10 轮，不计入目标任务成本。其产物在 `.tmp/eval-runs/learn-06-1ngmd1k5/source/.actrell`；首跑在 `batch-mm7clze2`，151,847 token／12 轮。

```sh
python3 -B evals/run_budget_transfer.py /path/to/source/.actrell stale-load-cache-write@1 \
  --tokens 150000 --rounds 12 --repeats 1
```

两组同模型、同一条“读 `task.md`”的用户请求、同一份冻结历史及索引、同一隐藏验证器。`muted` 只静音唯一活跃版本，仍能手动查找；`active` 正常发现。不会复制源任务文件、会话或用量日志。评测单独加载预算守卫，并关闭自动压缩和重试；若观察到这些额外流程，标记为不可判定。`PI_TIMEOUT` 只是防挂起护栏。

token 以每个完整回复的 Pi 用量回执累加，不是提前限制供应商生成的硬上限。超过上限的最后一轮不能执行其工具，也不算预算内交付。恰好到预算时，允许该轮工具完成，不再继续请求；若此时冻结验证器通过，算预算内交付。已确认由守卫制造的末尾零用量中止事件不计为模型回复；原事件数仍单列。缺用量、外部中断和守卫未加载不算通过，也不当作可比的省 token 样本。结果在 `.tmp/eval-runs/budget-transfer-*/results.jsonl`。

首次目标对照 `budget-transfer-3r_p9s5n`，两组使用 150,000 token／12 轮上限：

| 组 | 提示／读取旧方法 | 冻结验收 | 总 token／轮 | 输入／输出／缓存读取 |
|---|---|---|---:|---:|
| `muted` | 无／无 | 通过 | 31,706／7 | 7,599／4,523／19,584 |
| `active` | 无／无 | 通过 | 51,207／7 | 4,647／7,392／39,168 |

这里的负结果是**没有自然命中**，不是“模型用了旧方法但更费 token”。源索引的 6 个指纹与目标任务标题的 3 个指纹没有交集，旧卡的显式触发也没出现。两组没有观察到方法使用，闭环未建立；不补同义触发词，也不把数值差归因于召回。另用单轮及 1 token 上限验证了守卫停止行为，这些冒烟运行不纳入对照。

### 实验补充：任务单接口交叉匹配

针对上述漏召回，增加默认关闭的 `REACTRELL_INTERFACE_RECALL=1`：在用户点名并已读取的 Markdown 任务单里，用标题至少两个英语实词加上正文里相同的内联调用名，对照已有索引的旧卡 `summary` / `on`。不持久化或引用任务单正文，不扩大普通 `find`，不增加读取或模型调用。复跑时向上一节命令加 `--interface-recall`（两组设置相同；对照仍只静音该方法）。这对已经用于观察漏召回的 06 → 08 是开发回归，不是未见验证。

- 开发试跑 `budget-transfer-umxn0nx5`：提示组主动读指南，保存 `async-inflight-identity-guard@1`，明确把同步版计数器改成异步请求的身份判断；80,752 token／11 轮通过。两组安装发生在一次代码修整的前后（静音组 24,761 token／6 轮通过），因此不当作同版本成本对照。
- 同版本复跑 `budget-transfer-ahx1n_rf`：两组都通过。静音组 97,175 token／11 轮；提示组 132,408 token／9 轮（多 35,233 token，约 36.3%，少 2 轮），有提示但未观察到打开指南或引用。输出分别为 9,071 与 18,629 token，差额并非全由缓存读取造成。

新规则提高了这条链路的送达覆盖，尚未证明降低成本或提高预算内通过率，所以保持实验开关，不默认启用。
