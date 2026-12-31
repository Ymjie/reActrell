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
| `--uses NAME@N` | 记录引用的已发布版本，可重复 |
| `--nearby` | 允许弱线索（仅无明确命中时） |
| `--need` | 标记为未解问题（kind: need） |

**处境**（`--when` / `--not-when`）：

| 处境名 | 触发条件 |
| --- | --- |
| `after-failure` | 本次请求内有工具调用失败 |
| `repeated-failure` | 本次请求内两次或以上失败 |
| `revisit-file` | 本次请求内重复编辑同一文件 |
| `edited-cleanly` | 本次请求有成功编辑且至今无失败 |

---

### new / publish — 多文件或修订版本

```sh
node "$RA" new NAME --summary '描述' [选项]
# 编辑 .actrell/drafts/NAME/N/
node "$RA" publish NAME@N --note '实测证据与局限'
```

`new --from NAME@N` 复制已有版本的文件到草稿，可用来修订或派生新方法。

---

## 查看与查找

```sh
node "$RA" list                        # 列出所有活跃版本
node "$RA" list --all                  # 包含退役版本
node "$RA" find '缓存串值'             # 手动查找
node "$RA" find --auto '缓存串值'      # 仅检查自动触发条件
node "$RA" find --auto --error 'ECONNRESET'   # 模拟失败诊断
node "$RA" find --auto --when edited-cleanly  # 模拟处境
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
node "$RA" usage    # 仅统计哪条被提示、后来是否被读取；不记录对话或代码内容
```
