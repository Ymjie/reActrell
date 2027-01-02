# 宿主集成与验证状态

## Pi

Pi 1.12 项目扩展在信任项目后生效。自动提示可以来自请求短语、成功的结构化读写、失败的 Bash 诊断，以及请求内的处境。`read`、`edit`、`write` 可匹配路径；只有当前有可召回的 `--signal` 卡片时才处理文件工具文本。没有可召回卡片时跳过普通文件匹配，但仍观察文件写入和 `.actrell/` 读取的类别。成功的 Bash 输出不用于召回。`turn_end` 合并并行工具线索，不请求续轮；最终的 `agent_before_settle` 才判断是否续一次收尾复核。Pi 底栏和 `/reactrell explain` 显示 `standby`、`triggered (<reason>)`、`saved` 或 `skipped (<reason>)`（如 `linear`）；`/reactrell` 列出已发布卡片和标有 `[draft]` 的待发布草稿。底栏和命令输出只显示给用户，不加入模型上下文。准确的触发字段和数据边界见 [Workshop 参考](../skills/reactrell/references/workshop.md#boundaries)。

`npm test` 覆盖适配器行为。设置 `REACTRELL_TEST_PI="$(command -v pi)"` 后，还会通过离线 RPC 测试信任门控，并用本地脚本化端点验证线性请求不续轮、折返请求只续一次。真实模型试验与局限见[评测记录](https://github.com/Ymjie/reActrell/blob/main/evals/README.md)。

## Codex CLI 与 Claude Code

仓库包含 `--codex` 和 `--claude` 安装选项及相应的命令 hook。离线回归用模拟 stdin 事件启动真实 Node 子进程，覆盖请求与工具匹配、提示输出和无效输入的静默退出。真实宿主验证见下表。Claude 和 Codex 都用真实 CLI 与本地脚本化 HTTP 端点验证了 Stop 续轮、回执放行和提示进入模型请求；未调用真实模型。

| 宿主 | 目标版本 | 配置位置 | 本地端点验证 |
| --- | --- | --- | --- |
| Codex CLI | 0.172.0 | 项目 `.codex/hooks.json` | `Stop` 使用 `turn_id`，一次续轮；`new` 回执放行 |
| Claude Code | 2.1.358 | 项目 `.claude/settings.json` | `Stop` 保留 `prompt_id`，一次 `block`，续轮的 Stop 放行；`new` 回执放行 |

**Codex 的 `hooks.json` 必须是包裹格式**：顶层为 `{ "hooks": { "UserPromptSubmit": [...], "PostToolUse": [...], "Stop": [...] } }`。扁平的事件映射会被 0.172.0 拒绝（`unknown field ... expected description or hooks`），hook 静默不运行。安装器已按此格式写入。事件内部仍是 `{ matcher, hooks: [{ type, command, timeout, statusMessage }] }`，事件名用 PascalCase。返回 `additionalContext` 时，`hookSpecificOutput.hookEventName` 必须是当前事件名，否则输出不会进入上下文。

**Codex 的项目 hook 需要项目信任。** 未信任项目的项目级配置（含 hooks）不加载；`codex exec` 需加 `--trust`，交互模式按提示确认信任。hook 命令还受 hook trust 约束，首次运行会提示确认，自动化场景可用 `--dangerously-bypass-hook-trust`。hook 进程的工作目录必须落在已安装项目内才会产生提示。

Claude Code 读取项目级 `.claude/settings.json`。`PostToolUse` 和 `PostToolUseFailure` 只观察；`PostToolBatch` 在整批完成时统一交付，因此一批工具全失败也不依赖另一次成功调用。请求状态按 `session_id`、`prompt_id` 和可用的 `agent_id` 隔离。同一工具 ID 的重复事件不重复计数。缺少完整请求身份时只做安全的首轮匹配，不继承工具线索。

**记录复核只在 `Stop` 判定，包括空库。** Claude 和 Codex 命中 [轨迹判据](how-it-works.md#主动记录与召回独立) 时返回顶层 `{ decision: "block", reason }`；`stop_hook_active: true` 直接放行。请求锁下的去重标记还能防止并行或重复 Stop 再次触发。只有可读的本项目 CLI 成功回执抑制当轮复核；不会根据命令串、重定向或截断的输出猜测已保存。命令 hook 可创建 `.actrell/hook-state/`；回执与命令原文不写入状态，没有可召回卡片时工具回调不扫描卡库。已有命令 hook 安装需要更新 Skill 副本和安装配置，使宿主加载新注册的 `Stop`。

**Codex 的 Bash 输出不等于失败诊断。** 实测 0.172.0 中退出码为 0 和非 0 的命令都可能只给出字符串 `tool_response`，没有退出状态；只有 hook 提供明确的失败标志时才用输出匹配 `--error`。原生 `apply_patch` 则从 `tool_input.command` 的补丁头取路径，同一补丁的多文件写入一起匹配、只计一次工作；代码线索只取添加行。脱敏后的真实 stdin 样本见 [`tests/fixtures/codex-0.172.0-hook.jsonl`](https://github.com/Ymjie/reActrell/blob/main/tests/fixtures/codex-0.172.0-hook.jsonl)。

Codex 逐工具交付，没有整批时序，故不会推断「编辑后同错」。适配器不解析 shell 命令，也不通过额外读取业务文件来推断结构化读写。若只需要通用 Skill，不传宿主标志即可。

在启用任何项目扩展或 hook 前先检查配置与代码，只信任你认可的项目。提示是供判断的线索，不是执行授权。
