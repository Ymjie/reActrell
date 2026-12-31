# 安装与升级

reActrell 安装到一个已有的业务项目，不改全局配置、不改用户提示。需要 Node.js 22.19+，不需要 `npm install`。

## 宿主集成

| 宿主 | 模式 | 安装标志 |
| --- | --- | --- |
| Pi 1.12 | 项目扩展，轮末合并工具提示 | `--pi` |
| Codex CLI | 项目 hook（`.codex/hooks.json`） | `--codex` |
| Claude Code | 项目 hook（`.claude/settings.json`） | `--claude` |

两者的请求提交事件已通过真实宿主验证，工具事件由离线回归覆盖，详见[宿主集成说明](hosts.md)。Codex 需要项目信任才会加载项目 hook（`codex exec --trust`），且 `hooks.json` 必须是 `{ "hooks": { ... } }` 包裹格式，安装器已处理。

只装通用 Skill 时去掉全部标志。Skill 位于 `.agents/skills/reactrell/`，由支持 Agent Skills 的宿主自行发现。选择 `--claude` 时会向 `.claude/skills/reactrell/` 另放一份相同内容的副本供原生发现，不用软链接。

## 安装

```sh
git clone https://github.com/Ymjie/reActrell.git
cd reActrell
node install.mjs /path/to/business-project --pi
```

安装器会：

- 把 Skill 复制到项目的 `.agents/skills/reactrell/`；`--pi` 另安装 `.pi/extensions/reactrell/` 项目扩展。
- 使用宿主标志时写入对应项目 hook 配置：Codex 写 `.codex/hooks.json`（`{ "hooks": {...} }` 包裹格式），Claude 写 `.claude/settings.json`。如已有配置，安装器会先在项目的 `.tmp/` 下备份原文件。请先自行备份并检查差异；当前不保证多宿主配置作为一个事务共同恢复。

**请从业务项目根启动宿主。** Codex 与 Claude 的 hook 以工作目录定位项目根；没有根变量时只支持项目根启动。Codex 还要求项目已被信任（`codex exec --trust`，或交互模式确认信任），否则项目 hook 不加载；hook 命令首次运行会提示确认信任。

## 验证安装

```sh
cd /path/to/business-project
node .agents/skills/reactrell/run.mjs list
```

在 Pi 中输入 `/reactrell` 应能列出当前项目的方法与未解问题。

## 升级

安装器不覆盖现有 Skill。先把业务项目里的 `.agents/skills/reactrell/`（以及 `.claude/skills/reactrell/`）移到不参与 Skill 发现的备份目录（例如项目的 `.tmp/` 下），再用原选项运行 `install.mjs`，然后重启宿主或 `/reload`。**不要移动或删除 `.actrell/`**，它是项目积累的数据。通过本地 Pi 包引用源码的用户只需重新加载。

## 降级与卸载

- 仅保留通用 Skill：Pi 删除 `.pi/extensions/reactrell/`；实验性集成只删除各自配置中 reActrell 的命令组，保留其他配置。
- 完全卸载：停用集成后，再按需删除 `.claude/skills/reactrell/` 和不再共用的 `.agents/skills/reactrell/`。保留 `.actrell/` 历史。重启宿主，确认不再收到提示。
