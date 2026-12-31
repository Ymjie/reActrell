# 宿主集成与验证状态

## Pi

Pi 1.12 项目扩展在信任项目后生效。自动提示可以来自请求短语、成功的结构化读写、失败的 Bash 诊断，以及请求内的处境。`read`、`edit`、`write` 可匹配路径与宿主提供的文本；成功的 Bash 输出不用于匹配。工具线索在同一轮的并行工具结束后合并，不触发额外模型轮次。准确的触发字段和数据边界见 [Workshop 参考](../skills/reactrell/references/workshop.md#boundaries)。

`npm test` 覆盖适配器行为。设置 `REACTRELL_TEST_PI="$(command -v pi)"` 后，还会通过离线 RPC 测试 Pi 在信任和不信任项目时的扩展与 Skill 发现行为。真实模型试验与局限见[评测记录](../evals/README.md)。

## Codex CLI 与 Claude Code

仓库包含 `--codex` 和 `--claude` 安装选项及相应的命令 hook。离线回归用模拟 stdin 事件启动真实 Node 子进程，覆盖请求与工具匹配、提示输出和无效输入的静默退出。真实宿主验证见下表：请求提交事件已在对应版本上触发 hook、匹配方法、注入 `additionalContext` 并写入状态与用量记录；工具事件由离线回归覆盖。

| 宿主 | 目标版本 | 配置位置 | 真实宿主请求事件 |
| --- | --- | --- | --- |
| Codex CLI | 0.172.0 | 项目 `.codex/hooks.json` | 已验证 |
| Claude Code | 2.1.293 | 项目 `.claude/settings.json` | 已验证 |

**Codex 的 `hooks.json` 必须是包裹格式**：顶层为 `{ "hooks": { "UserPromptSubmit": [...], "PostToolUse": [...] } }`。扁平的事件映射会被 0.172.0 拒绝（`unknown field ... expected description or hooks`），hook 静默不运行。安装器已按此格式写入。事件内部仍是 `{ matcher, hooks: [{ type, command, timeout, statusMessage }] }`，事件名用 PascalCase。

**Codex 的项目 hook 需要项目信任。** 未信任项目的项目级配置（含 hooks）不加载；`codex exec` 需加 `--trust`，交互模式按提示确认信任。hook 命令还受 hook trust 约束，首次运行会提示确认，自动化场景可用 `--dangerously-bypass-hook-trust`。hook 进程的工作目录必须落在已安装项目内才会产生提示。

Claude Code 读取项目级 `.claude/settings.json`，事件名与字段与 Codex 相同，但配置位于 `settings.json` 的 `hooks` 键下，并额外支持 `PostToolUseFailure`。

**不要把 Codex 的 shell 操作当成结构化文件读取。** 实验适配器不解析 shell 命令，也不通过额外读取业务文件来补齐事件。若只需要通用 Skill，不传宿主标志即可。

在启用任何项目扩展或 hook 前先检查配置与代码，只信任你认可的项目。提示是供判断的线索，不是执行授权。
