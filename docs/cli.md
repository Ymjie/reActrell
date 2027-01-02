# CLI 参考

在已安装 reActrell 的业务项目根运行。`RA` 指向已安装的 `run.mjs`：

```sh
RA=.agents/skills/reactrell/run.mjs
node "$RA" --help
```

大多数命令也接受 `--project DIR` 在指定目录运行。

---

## 保存方法

### keep — 一次保存一段文字

```sh
node "$RA" keep NAME --summary '描述' [选项] <<'EOF'
方法正文（Markdown，≤16 KiB）
EOF
```

也可从文件读取：`--file NOTE.md`

| 选项 | 说明 |
| --- | --- |
| `--on PHRASE` | 在用户请求中触发此方法的短语，可重复 |
| `--path PATTERN` | 触发路径模式（`*` 匹配单段，`**` 匹配多段），可重复 |
| `--signal CODE` | 触发代码信号（标识符或短片段），可重复 |
| `--error SIGNATURE` | 触发的错误签名（区分大小写），可重复 |
| `--when SITUATION` | 触发处境（见下），可重复 |
| `--not-on PHRASE` | 有此词时不自动提示，可重复 |
| `--not-when SITUATION` | 有此处境时不自动提示，可重复 |
| `--avoid TEXT` | 在提示文本里展示的不适用条件 |
| `--uses NAME@N` | 普通引用，不表示修正，可重复 |
| `--refines NAME@N` | 细化指定版本 |
| `--limits NAME@N` | 给指定版本补充适用限制 |
| `--contradicts NAME@N` | 提供针对指定版本的反证 |
| `--resolves NAME@N` | 方法给出某个 `need` 的解答，不自动关闭它 |
| `--nearby` | 允许弱线索（仅无明确命中时） |
| `--manual-only` | 禁用自动推送，包括作为他卡修正；仍可手动查找 |
| `--need` | 标记为未解问题（kind: need） |

**处境**（`--when` / `--not-when`）：只有 `same-failure-after-edit` 和 `revisit-file` 能触发自动提示。其余处境仍可用于 `--not-when` 排除，或用 `find --when` 手动查找；卡片里已有的这类 `when` 不再触发或提高自动提示的排名。

| 处境名 | 触发条件 |
| --- | --- |
| `after-failure` | 本次请求内有工具调用失败 |
| `repeated-failure` | 本次请求内两次或以上失败 |
| `same-failure-after-edit` | Pi／Claude 在不同工具批次运行同一检查，两次失败命中同一登记签名（或采样文本相同），且中间独立批次成功编辑；其他检查的失败不会打断关联，不推断原因 |
| `revisit-file` | 本次请求内重复编辑同一文件 |
| `edited-cleanly` | 本次请求有成功编辑且至今无失败 |

---

### new / publish — 待验证草稿、多文件或修订版本

```sh
node "$RA" new NAME --summary '描述' [选项]
# 编辑 .actrell/drafts/NAME/N/
node "$RA" publish NAME@N --note '实测证据与局限'
```

还未验证时用 `new`，可加 `--file NOTE.md` 或 `--file -`（从 stdin 读取）一次写入正文。不需要为草稿配置触发器。结论明确后再发布；没有自动线索的已发布版本仅供手动查找。

`new --from NAME@N` 复制已有版本的文件到草稿，可用来修订或派生新方法。关系可重复，必须指向确切的已发布版本，随草稿继承；用 `--clear limits` 等清除。若只想补充限制而不复制原文，可直接保存一条新方法：

```sh
# 假设已有 coverage@1
node "$RA" keep budget-floor --summary '故障确定触发且预算紧时，每种触发覆盖一次即可' \
  --limits coverage@1 --avoid '故障间歇发生' <<'EOF'
先算可用窗口数。若题目保证每次触发都会出错，检查是否覆盖每种触发，而不是强求每种重复三次。
EOF
node "$RA" show coverage@1  # 查看 updates 和历史反向关系 relations
```

---

## 查看与查找

```sh
node "$RA" list                        # 活跃版本，另列待发布草稿
node "$RA" list --all                  # 加上历史版本（含退役）
node "$RA" find '缓存串值'             # 手动查找，单列匹配的草稿
node "$RA" find --auto '缓存串值'      # 仅检查自动触发条件
node "$RA" find --auto --error 'ECONNRESET'   # 模拟失败诊断
node "$RA" find --auto --when same-failure-after-edit  # 模拟自动触发
node "$RA" show NAME                   # 最新版详情（含关联方法与引用）
node "$RA" show NAME@N                 # 指定版本
node "$RA" inspect NAME@N             # 查看草稿并预检
```

---

## 生命周期

```sh
node "$RA" retire NAME@N --note '不再适用的原因'   # 退役（不删除文件）
node "$RA" discard NAME@N                          # 预览；加 --yes 确认删除草稿
node "$RA" mute NAME@N                             # 静音自动提示（手动查找不受影响）
node "$RA" unmute NAME@N
```

---

## 导出

```sh
node "$RA" export NAME@N               # 导出为独立 Skill（.agents/skills/ra-NAME-vN/）
node "$RA" export NAME@N --to DIR      # 导出到普通目录（独立副本，不追踪历史）
```

导出不复制 `uses` 引用的文件。导出的 Skill 或目录是独立副本，退役不会自动删除它们。

---

## 用量统计

```sh
node "$RA" usage
```

默认不写用量日志。需要采集时，用 `REACTRELL_USAGE=1 pi` 启动 Pi，或让 Codex／Claude 的宿主进程带上 `REACTRELL_USAGE=1`，使 hook 继承它。`usage` 只读取日志，不开启采集；即使未设置变量，仍能读取已有日志并提示默认已关闭。

`reads` 是读取事件数。新日志只统计结构化工具成功读取该版本的 `files/README.md`；`readsAfterHint` / `readsWithoutHint` 分别统计同一请求里先有提示和未见提示的读取，有记录时才输出。旧日志没有这一标记，继续计入总数，不补猜来源。读取不代表采用、有效或正确。
