# 安装与升级

reActrell 安装到一个已有的业务项目，不改全局配置、不改用户提示。需要 Node.js 22.19+，不需要 `npm install`。

## 宿主集成

| 宿主 | 模式 | 安装标志 |
| --- | --- | --- |
| Pi 1.12 | 项目扩展：工具批次召回、回合结束复核 | `--pi` |
| Codex CLI 0.172.0 | 项目 hook（`.codex/hooks.json`，含 `Stop`） | `--codex` |
| Claude Code 2.1.358 | 项目 hook（`.claude/settings.json`，含 `Stop`） | `--claude` |

验证范围与已知限制见[宿主集成说明](hosts.md)。Codex 需要项目信任才会加载项目 hook（`codex exec --trust`），且 `hooks.json` 必须是 `{ "hooks": { ... } }` 包裹格式，安装器已处理。

只装通用 Skill 时去掉全部标志。Skill 位于 `.agents/skills/reactrell/`，由支持 Agent Skills 的宿主自行发现。选择 `--claude` 时会向 `.claude/skills/reactrell/` 另放一份相同内容的副本供原生发现，不用软链接。

## 从源码安装

```sh
git clone https://github.com/Ymjie/reActrell.git
cd reActrell
node install.mjs /path/to/business-project --pi
```

安装器会：

- 把 Skill 复制到项目的 `.agents/skills/reactrell/`；`--pi` 另安装 `.pi/extensions/reactrell/` 项目扩展。
- 使用宿主标志时写入对应项目 hook 配置：Codex 写 `.codex/hooks.json`（`{ "hooks": {...} }` 包裹格式），Claude 写 `.claude/settings.json`。如已有配置，安装器会先在项目的 `.tmp/` 下备份原文件。请先自行备份并检查差异；当前不保证多宿主配置作为一个事务共同恢复。

**请从业务项目根启动宿主。** Codex 与 Claude 的 hook 以工作目录定位项目根；没有根变量时只支持项目根启动。Codex 还要求项目已被信任（`codex exec --trust`，或交互模式确认信任），否则项目 hook 不加载；hook 命令首次运行会提示确认信任。

## 从 npm 安装（仅 Pi）

[`reactrell` 上架 npm](https://www.npmjs.com/package/reactrell) 后，可从业务项目根运行：

```sh
pi install npm:reactrell --local
```

这会让 Pi 加载同包提供的扩展和 Skill，不会生成 `.agents/skills/reactrell/`，也不会配置 Claude 或 Codex。不要同时保留 `--pi` 安装的 `.pi/extensions/reactrell/`，否则可能重复加载。如果没有使用其他宿主的 Skill 副本，也可移走旧的 `.agents/skills/reactrell/`，避免重名。跨宿主安装仍用 `install.mjs`。

## 验证安装

从业务项目根启动 Pi，确认信任后，在 Pi 中输入 `/reactrell`，应能列出当前项目的已发布卡片和草稿。若使用的是 `install.mjs`，也可验证项目内的 CLI 副本：

```sh
node .agents/skills/reactrell/run.mjs list
```

## 升级

**不要移动或删除 `.actrell/`**，它是项目积累的数据。源码更新不会自动更新业务项目内的安装副本。

- **安装器副本**：把业务项目里的 `.agents/skills/reactrell/`（若有 `.claude/skills/reactrell/` 也一起）移到 `.tmp/` 等不参与 Skill 发现的备份目录，再用原选项运行新版本的 `install.mjs`。若 `.tmp/` 中已有 `.claude-settings.json.bak` 或 `.codex-hooks.json.bak`，先移走旧备份；安装器不会覆盖它们。核对宿主配置已加入 `Stop`，然后重启宿主；Pi 也可用 `/reload`。
- **Pi npm 包**：可用 `pi update npm:reactrell` 更新该包，再重启或 `/reload`。通过本地 Pi 包直接引用源码的用户只需重新加载。

若仍看到 `Active in this project` 的中途提示，说明还在加载旧副本，或该提示来自已有会话历史。升级后可开新会话验证；新收尾提示以 `Task complete.` 开头。

## 降级与卸载

- 仅保留通用 Skill：Pi 的安装器用户删除 `.pi/extensions/reactrell/`；Claude 和 Codex 只删除各自配置中 reActrell 的命令组（包括 `Stop`），保留其他配置。
- Pi npm 包用 `pi remove npm:reactrell --local` 卸载项目声明。
- 完全卸载：停用集成后，再按需删除 `.claude/skills/reactrell/` 和不再共用的 `.agents/skills/reactrell/`。保留 `.actrell/` 历史。重启宿主，确认不再收到提示。
