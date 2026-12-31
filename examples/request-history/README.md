# 检查请求是否意外依赖历史

这是一份可以改造的项目方法，不是 reActrell 的内置流程。仅在接口约定请求之间相互独立、并能从相同初态开启两份测试副本时采用。不要用它来判断余额、计数器或本来就会消耗资源的请求，也不要默认对生产系统重复操作。

`check.mjs` 导出的 `compareHistory(start, request, prior)` 接收一个创建独立测试环境的函数 `start()`；每次返回用于调用同一个接口的函数。它比较单独执行 `request` 和先执行 `prior` 后再执行 `request` 的结果。出现差异是值得调查的线索；两份结果一致也不保证它们正确。请比较可重复、与委托有关的输出，不要把随机 ID 或时间戳当成串值。

## 把方法留给下一次项目工作

下面从已安装 reActrell 的**业务项目根**运行。先把 `SOURCE` 设为本示例目录的绝对路径；把触发条件换成业务项目实际使用的名称。

```sh
RA=.agents/skills/reactrell/run.mjs
node "$RA" new request-history --summary '检查同一请求是否被前置请求意外改变' \
  --on '缓存串值' --path 'src/**/cache*.js' --signal 'cache.set(' \
  --avoid '前置操作本来就应该改变当前结果时不适用'
DRAFT=.actrell/drafts/request-history/1
cp "$SOURCE/check.mjs" "$DRAFT/check.mjs"
```

给草稿的 `README.md` 写上业务项目的实际接口、检查输入和适用条件。写一个用该项目本地测试副本的适配器，用现有权限验证它；再 `inspect` 核对会保存的文件。发布时用 `publish request-history@1 --note '实际覆盖的条件与未验证项'`，不把示例当成已验证本项目。下次触发时，Pi 只提供这份指南的入口。需要提高检查覆盖时，创建 `new request-history --from request-history@1`，改新草稿，不改旧版。
