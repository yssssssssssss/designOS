# 用研 AI 专项 DesignOS 落地开发 TODO-codex-v1

> 日期:2026-07-10
> 当前主方案:`doc/用研AI专项与DesignOS结合落地方案-current.md`
> 当前执行版:`doc/2026-07-09-用研AI专项与DesignOS结合落地方案-codex-v2版.md`
> 准入结论:可以进入 P0 骨架开发;不能直接进入完整 MVP 联调。

## 一、开发边界

本 TODO 只服务第一轮开发落地,不重复方案论证。当前目标是把 codex-v2 方案里的 P0 跑成可编译、可测试、可复盘的最小骨架。

硬边界:

- 不引入 OpenAI Agents SDK、LangGraph、CrewAI 或新队列。
- 不新增独立数据库或外部向量库。
- 不把 `design_projects` 当 run 状态机。
- 不复用 `tool_runs.requires_confirmation` 做计划确认闸门。
- 确认前不得创建真实 `tool_runs`。
- P0 不改 `AIChat.tsx` 做确认卡。
- P0 不接外部 wiki / HTTP 知识库。

## 二、当前已具备

- `structuredCompletion` 已有实现:`backend/src/modules/research/application/structuredCompletion.ts`
- 结构化输出测试已通过:`cd backend && npm run test:structured-completion`
- research schema 已齐:`schemas/research-task.schema.json` / `research-run.schema.json` / `decision-state.schema.json` / `research-report.schema.json`
- schema 校验测试已通过:`cd backend && npm run test:research-schemas`
- 决策节点池已存在:`orchestrator/decision-graph.yaml`
- 后端编译基线已通过:`cd backend && npm run build`

## 三、P0 必做清单

### T0 结构化输出地基

状态:已具备,保留回归。

验收:

- `cd backend && npm run test:structured-completion`
- 不合规 JSON 自动重试。
- 连续失败抛 `StructuredCompletionError`。

### T1 schema 文件协议

状态:基本具备,需补齐实际开发时的运行时映射。

待办:

- 确认 `research-task` / `research-run` / `decision-state` / `research-report` 的 TS/Zod 类型归属。
- 避免 JSON Schema 与 Zod 长期双写失控;运行时以 TS/Zod 为准,JSON Schema 作为契约文档或生成物。
- 补更多 valid/invalid examples,至少覆盖 `research-run` 和 `decision-state`。

验收:

- `cd backend && npm run test:research-schemas`

### T2 decisionGraph 加载器

状态:未实现。

待办:

- 新建 `backend/src/modules/research/domain/decisionGraph.ts`
- 读取 `orchestrator/decision-graph.yaml`
- 按 `task_type` 激活节点子集。
- 不相关节点不生成 `skipped`,而是压根不评估。
- 加 DB-free check 脚本或单测脚本。

验收:

- `competitive_research` 只激活 D1 / D5 / D7。
- `user_research_planning` 激活 D1 / D2 / D3 / D4 / D5 / D6 / D7。
- `voc_diagnosis` 不激活 D4 / D5。

### T3 research run 状态机和 DB schema

状态:未实现。

待办:

- 新增 migration:`research_runs`
- 新增 migration:`task_decision_states`
- 新增 migration:`research_execution_steps`
- 新建 `backend/src/modules/research/domain/researchRun.ts`
- 定义合法状态转移:
  - `draft -> plan_pending_confirmation`
  - `plan_pending_confirmation -> confirmed`
  - `confirmed -> running`
  - `running -> completed`
  - `running -> failed`
  - 任意可取消状态 -> `cancelled`
- 禁止非法跳转。
- 增加 `plan_version` 或 `idempotency_key`,防止重复确认重复执行。
- `research_execution_steps` 增加 `attempt_no`,保留失败重试历史。

验收:

- 非法状态跳转失败。
- 同一 run 可绑定多条 step。
- 同一 run 下 `task_decision_states(node_key)` 唯一。

### T4 research 模块骨架和 API

状态:未实现。

待办:

- 新建 `backend/src/modules/research/transport/researchRoutes.ts`
- 挂载到 `backend/src/app.ts` 的 `/api/research`
- 支持创建 draft run。
- 支持读取 run 详情。
- 支持从一句话输入生成 `structured_task`,并进入 `plan_pending_confirmation`。
- 暂时只做 fake LLM 或注入式 fake completion,避免 P0 依赖真实模型稳定性。

验收:

- `/api/research/runs` 可创建 draft run。
- 创建后可查询。
- 执行任务理解后只写 `research_runs.structured_task`,不创建 `tool_runs`。
- `cd backend && npm run build`

### T5 P0 fake 端到端

状态:未实现。

待办:

- 增加 DB-free 或轻 DB check 脚本。
- 用 fake completion 跑通:
  - 创建 run
  - 生成 ResearchTask
  - 激活 decision nodes
  - 写 decision states
  - 生成 plan_snapshot
  - 停在 `plan_pending_confirmation`
- 不执行真实 tool。

验收:

- 确认前 `tool_runs` 为空。
- run 可复盘看到 task、激活节点、计划快照。

## 四、P1 暂缓清单

以下不进入 P0,等 run 状态机和计划快照稳定后再做:

- 前端富消息 / 计划确认卡。
- `POST /research/runs/:id/confirm`
- 真实 `$research.*` 执行。
- `research_execution_steps` 写真实 tool_run_id。
- synthesis 报告生成。
- report linter。
- `ProjectAgentActivity.tsx` run 时间线。

## 五、V1.5 暂缓清单

以下不进入第一轮开发:

- `knowledgeRetrievalService.search()`
- 外部 wiki / HTTP KB provider。
- 完整 skill/tool registry linter。
- `ToolDefinition` 全量治理字段迁移。
- sensitivity/pii 强拦截。
- 飞书看板同步。

## 六、开发前检查

每次开始开发前先跑:

```bash
cd backend && npm run test:structured-completion
cd backend && npm run test:research-schemas
cd backend && npm run build
```

如果改动涉及 DB-backed 逻辑,再补对应 check 脚本,不要只靠 TypeScript 编译。

## 七、风险记录

- 当前工作树存在大量未跟踪/已修改文件,开发时不得回滚无关改动。
- `backend/src/modules/research/` 目前只有 `structuredCompletion.ts`,P0 仍缺主体模块。
- `backend/src/app.ts` 尚未挂 `/api/research`。
- `research_runs` / `task_decision_states` / `research_execution_steps` migrations 尚未存在。
- `AIChat.tsx` 当前是澄清对话页面,不要在 P0 强塞研究确认卡。
- `tool_runs.requires_confirmation` 不是计划确认闸门,不要误用。

## 八、退出 P0 的门槛

P0 完成必须同时满足:

- `structuredCompletion` 测试通过。
- research schemas 测试通过。
- 后端 build 通过。
- research run 状态机测试通过。
- decisionGraph 激活测试通过。
- fake 端到端停在 `plan_pending_confirmation`。
- 确认前没有创建真实 `tool_runs`。
