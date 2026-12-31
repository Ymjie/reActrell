# 安装与升级

reActrell 安装到一个已有的业务项目，不改全局配置、不改用户提示。需要 Node.js 22.19+，不需要 `npm install`。

## 支持的宿主

| 宿主 | 模式 | 安装标志 | 实测版本 |
| --- | --- | --- | --- |
| Pi | 项目扩展（轮末合并提示） | `--pi` | Pi 1.12 |
| Codex CLI | 项目 hook（事件即提示） | `--codex` | Codex 0.172.0 |
| Claude Code | 项目 hook（事件即提示） | `--claude` | Claude Code 2.1.293 |

只装通用 Skill 时去掉全部标志。Skill 位于 `.agents/skills/reactrell/`，由支持 Agent Skills 的宿主自行发现。选择 `--claude` 时会向 `.claude/skills/reactrell/` 另放一份相同内容的副本供原生发现，不用软链接。

## 安装

```sh
git clone https://github.com/<you>/reActrell.git
cd reActrell
node install.mjs /path/to/business-project --pi --codex --claude
```

安装器会：

- 把 Skill 复制到项目的 `.agents/skills/reactrell/`（Pi、Codex、Claude 的 hook 都运行其中的 Node 入口）；
- 按 `--codex` 向 `.codex/hooks.json` 追加 `UserPromptSubmit`、`PostToolUse` 命令组；
- 按 `--claude` 向 `.claude/settings.json` 的 `hooks` 追加 `UserPromptSubmit`、`PostToolUse`、`PostToolUseFailure` 命令组；
- 保留已有 hooks、未知字段和顺序；同配置重复安装无变化。

改写任何配置前，安装器会先完整预检：拒绝非法或含歧义的 JSON、非普通文件、内容分歧的旧副本，并把原配置备份到项目的 `.tmp/`，原子替换；失败时回滚本次新建的安装副本。

**请从业务项目根启动宿主。** Codex 与 Claude 的 hook 以工作目录定位项目根；没有根变量时只支持项目根启动。首次启动后按宿主正常流程确认信任该项目的配置。

## 验证安装

```sh
cd /path/to/business-project
node .agents/skills/reactrell/run.mjs list
echo '{"hook_event_name":"SessionStart"}' | \
  node .agents/skills/reactrell/hosts/hook.mjs claude   # 静默退出即正常
```

在 Pi 中输入 `/reactrell` 应能列出当前项目的方法与未解问题。

## 升级

安装器不覆盖现有 Skill。先把业务项目里的 `.agents/skills/reactrell/`（以及 `.claude/skills/reactrell/`）移到不参与 Skill 发现的备份目录（例如项目的 `.tmp/` 下），再用原选项运行 `install.mjs`，然后重启宿主或 `/reload`。**不要移动或删除 `.actrell/`**，它是项目积累的数据。通过本地 Pi 包引用源码的用户只需重新加载。

## 降级与卸载

- 降级：从配置中删去本项目的 reActrell 命令组即可恢复原行为；`.actrell/` 历史不受影响。
- 手动卸载：只删除两个配置文件里的 reActrell 命令组和不再共用的 Skill 副本（`.claude/skills/reactrell/`；`.agents/skills/reactrell/` 在仅剩 Codex/Pi 使用时保留）。绝不删除 `.actrell/` 历史。重启宿主后确认原有 hooks 仍工作、不再出现本工具的提示。
