# 宿主能力矩阵

各宿主均以项目内 `.actrell/` 为唯一数据源，不读会话日志、不解析 shell 命令、不自动执行方法、不增加模型调用。未实测的能力不标为支持。

| 能力 | Pi 1.12（扩展） | Codex CLI 0.172.0（hook） | Claude Code 2.1.293（hook） |
| --- | --- | --- | --- |
| Skill 发现 | 是（`/skill`） | 是 | 是（`.claude/skills/`） |
| 用户提示匹配（`--on`） | 是 | 是（UserPromptSubmit） | 是（UserPromptSubmit） |
| 提示词排除（`--not-on`） | 是 | 是 | 是 |
| 文件路径触发（`--path`） | read/edit/write 成功路径 | read_file / apply_patch 成功路径 | Read / Write / Edit 成功路径 |
| 代码信号（`--signal`） | read 返回文本、写入/编辑片段 | read_file 返回文本、apply_patch 写入片段 | Read 返回文本、Write/Edit 写入片段 |
| 失败诊断（`--error`） | 失败 Bash 的返回文本 | 失败 shell 的返回文本 | 失败 Bash 的 stderr/error |
| 处境触发（`--when`） | 是（轮末合并计算） | 是（按已观察事件计算） | 是（按已观察事件计算） |
| 弱线索（`--nearby`） | 是 | 是 | 是 |
| 静音（`mute`） | 是 | 是 | 是 |
| 每请求提示上限 | 3 条方法 + 1 条保存提醒 | 同左 | 同左 |
| 提示送达时机 | 轮末（并行工具结束后合并一次） | 每个事件即时送达，不等待并行工具 | 同 Codex |
| 指南读取计入 usage | 是 | 是（Read 事件） | 是（Read 事件） |
| 数据通道 | 自定义轮末消息 | `additionalContext`（hookSpecificOutput） | `additionalContext`（hookSpecificOutput） |
| 请求级状态 | 进程内存（请求边界重置） | `.actrell/hook-state/`（摘要键 + 会话锁） | 同 Codex |

两点宿主差异需要在解读结果时注意：

1. **Codex 的 shell 操作不等同于结构化文件读取。** shell 成功输出一律忽略；只有显式失败字段里的有限诊断才参与报错签名匹配。
2. **Pi 的提示在轮末合并**，能等齐并行工具；Codex 与 Claude 按事件即时送达，同一请求内可能更早出现，但提示内容与上限一致。

## 安全与静默边界

所有 hook 输入均视为不可信数据。无效输入、未知事件、根目录不符、超限、状态异常或超时均静默放行：退出码 0，不输出权限决定或原始数据。状态文件只存摘要与计数，不存原始路径、提示词、命令、代码或诊断；写入失败不影响工具结果。
