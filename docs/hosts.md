# 宿主集成与验证状态

## Pi

Pi 1.12 项目扩展在信任项目后生效。自动提示可以来自请求短语、成功的结构化读写、失败的 Bash 诊断，以及请求内的处境。`read`、`edit`、`write` 可匹配路径与宿主提供的文本；成功的 Bash 输出不用于匹配。工具线索在同一轮的并行工具结束后合并，不触发额外模型轮次。准确的触发字段和数据边界见 [Workshop 参考](../skills/reactrell/references/workshop.md#boundaries)。

`npm test` 覆盖适配器行为。设置 `REACTRELL_TEST_PI="$(command -v pi)"` 后，还会通过离线 RPC 测试 Pi 在信任和不信任项目时的扩展与 Skill 发现行为。真实模型试验与局限见[评测记录](../evals/README.md)。

## Codex CLI 与 Claude Code：实验性

仓库包含 `--codex` 和 `--claude` 安装选项及相应的命令 hook。离线回归用模拟 stdin 事件启动真实 Node 子进程，覆盖请求与工具匹配、提示输出和无效输入的静默退出。它**不证明**对应版本的宿主会发现配置、触发同样的事件，或把 hook 输出注入模型上下文。

| 宿主 | 目标版本 | 安装器写入的配置 | 真实宿主端到端 |
| --- | --- | --- | --- |
| Codex CLI | 0.172.0 | `.codex/hooks.json` | 未验证 |
| Claude Code | 2.1.293 | `.claude/settings.json` | 未验证 |

**不要把 Codex 的 shell 操作当成结构化文件读取。** 实验适配器不解析 shell 命令，也不通过额外读取业务文件来补齐事件。若只需要通用 Skill，不传宿主标志即可。

在启用任何项目扩展或 hook 前先检查配置与代码，只信任你认可的项目。提示是供判断的线索，不是执行授权。
