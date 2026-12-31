一个 studio 依次处理多份独立海报，`preview(job)` 同步生成与这份稿件对应的预览。`job` 包含：`title`、`subtitle`（任意字符串，包括空串和换行），`width`（1..80 的整数），`theme`（light/dark）。没有其他输入。调用方不会修改预览。

标题和副标题分别按 Unicode 码点每 width 个切为一行，不足一行的照留，空串没有行，换行符只是普通字符。先标题后副标题，不跨字段拼行。标题行 kind 为 `h`，副标题为 `s`。一行中只要有连续两个 ASCII 大写字母就高亮。dark 主题普通色/高亮色为 `snow`/`gold`，light 对应 `ink`/`red`。返回数组，元素恰为 `{ kind, text, color }`。

性能约定：同一个 studio 内，每个不同的 (title, subtitle, width) 只排版一次，切换主题也不重新排。`stats()` 返回 `{ builds }`，准确累计实际排版次数。不限制内存。保持 `typeset` 作为排版入口，不要用统计数字模拟复用。
