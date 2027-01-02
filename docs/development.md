# 开发与测试

## 运行测试

```sh
# 离线工程回归（无模型调用）
npm test

# 包含 Pi 1.12 离线 RPC 验证（需要本机已安装 Pi）
REACTRELL_TEST_PI="$(command -v pi)" npm test

# 对同一组脱敏事件比较提示策略
node evals/replay.mjs

# 评测脚本的离线回归（需 Python 3.10+）
python3 -B evals/test_runner.py
```

测试在 `.tmp/` 下的隔离临时目录中运行，全部自动清理。详见 [`evals/README.md`](../evals/README.md)。

## 测试文件

| 文件 | 覆盖范围 |
| --- | --- |
| `tests/workshop.test.mjs` | Workshop 核心：发布、退役、快照完整性、版本引用、并发 |
| `tests/integration.test.mjs` | Pi 适配器端到端：hint 合并、处境、去重、路径解析、usage |
| `tests/policy.test.mjs` | 请求预算、修正视图、行为信号、离线轨迹回放 |
| `tests/host.test.mjs` | Codex / Claude hook：安装器、事件映射、静默边界、状态隔离 |
| `tests/lab.test.mjs` | lab.mjs 无状态函数 |
| `tests/assess.test.mjs` | assess/distinguish 决策工具 |
| `tests/budget-guard.test.mjs` | token 预算守卫 |
| `tests/cases.test.mjs` | 冻结题集初始状态检查 |

## 验收题集

[`cases/`](../cases/README.md) 有 14 道带程序化验证器的冻结题，`holdout/` 是需人工评分的行为提示。两者由 `cases/MANIFEST.sha256` 冻结，`npm test` 检查清单与初始状态。真实模型实测结果见 [`evals/README.md`](../evals/README.md)。

## 目录结构

```
reActrell/
├── assets/                 # 静态资源（logo 等）
├── cases/                  # 冻结验收题（14 道 + holdout）
├── docs/                   # 项目文档
│   ├── install.md          # 安装、升级、卸载
│   ├── cli.md              # CLI 命令参考
│   ├── hosts.md            # 宿主能力矩阵
│   ├── how-it-works.md     # 触发、匹配、版本语义
│   ├── development.md      # 本文件
│   └── design.md           # 项目动机与历史判断
├── evals/                  # 评测脚本与实测结果
├── examples/request-history/  # 可复用的请求历史检查示例
├── skills/reactrell/       # Skill 主体（安装器复制的全部内容）
│   ├── SKILL.md            # Agent 入口
│   ├── run.mjs             # CLI 主入口
│   ├── lab.mjs             # 无状态起步函数
│   ├── hosts/
│   │   ├── pi.ts           # Pi 适配器（扩展 API）
│   │   ├── hook.mjs        # Codex / Claude hook 入口
│   │   ├── engine.mjs      # host-agnostic hook 引擎
│   │   ├── codex.mjs       # Codex 协议映射
│   │   └── claude.mjs      # Claude 协议映射
│   ├── lib/
│   │   ├── files.mjs       # 路径与 bundle 工具
│   │   ├── match.mjs       # 匹配与排名
│   │   ├── workspace.mjs   # Workshop 操作
│   │   ├── usage.mjs       # 用量日志
│   │   ├── request.mjs     # 请求内观察和候选合并
│   │   ├── policy.mjs      # 提示时机与预算
│   │   ├── view.mjs        # 反向关系与修正视图
│   │   ├── hint.mjs        # 共享提示格式
│   │   └── hookstate.mjs   # hook 请求级状态（`.actrell/hook-state/`）
│   └── references/
│       ├── workshop.md     # workshop 命令完整参考
│       └── lab.md          # lab.mjs 接口说明
├── tests/                  # 离线工程回归
├── install.mjs             # 安装器（支持 --pi / --codex / --claude）
└── package.json
```

## 贡献说明

- 提交前运行 `npm test`；Pi RPC 测试在未指定 Pi 路径时跳过。
- `cases/` 冻结后不改；发现题目问题请在 issue 里记录，作为新题集引入。
- 新增宿主支持须先用真实版本核实项目级 hook 协议，再写映射器与测试，不写基于猜测的配置。
- `.actrell/` 不提交；`.tmp/` 已在 `.gitignore`。
