# 用研 AI 专项 DesignOS 落地开发 TODO-codex-v2

> 日期:2026-07-10
> 当前主方案:`doc/2026-07-09-用研AI专项与DesignOS结合落地方案-codex-v3版.md`
> 前序清单:`doc/2026-07-10-用研AI专项DesignOS落地开发TODO-codex-v1.md`
> 准入结论:完成本清单 P0 后可进入 P1;不得跳过 P0 契约修正直接开发执行器。

## 一、开发边界

- 不引入 OpenAI Agents SDK、LangGraph、CrewAI、新队列、新数据库或向量数据库。
- `research_runs` 是 run 真相源,`design_projects` 是必填顶层容器。
- 计划确认前不得创建真实 `tool_runs` 或 `research_execution_steps`。
- fake completion 只允许测试注入,生产 API 不使用假结果。
- LLM 不生成系统 id、时间戳、风险、审批状态和 source id。
- P0 不改前端、不执行真实 Skill/Tool、不生成报告。
- P0 不创建 `research_execution_steps`。
- P0 不接外部 wiki / HTTP KB。

## 二、当前基线

已具备:

- `backend/src/modules/research/application/structuredCompletion.ts`
- `backend/src/scripts/check-structured-completion.ts`
- `backend/src/scripts/check-research-schemas.ts`
- `schemas/research-task.schema.json`
- `schemas/research-run.schema.json`
- `schemas/decision-state.schema.json`
- `schemas/execution-plan.schema.json`
- `schemas/research-report.schema.json`
- `orchestrator/decision-graph.yaml`

已验证:

```bash
cd backend && npm run test:structured-completion
cd backend && npm run test:research-schemas
cd backend && npm run build
```

注意:`test:research-schemas` 当前只是 Draft-07 子集检查,不能作为完整运行时契约。P0 必须把 Zod schema 建成唯一可执行契约。

---

## 三、P0:计划预览闭环

### T0 运行时 schema 归一

状态:已完成。

文件:

- `backend/src/modules/research/domain/researchSchemas.ts`
- `backend/src/scripts/check-research-schemas.ts`
- `schemas/research-task.schema.json`
- `schemas/research-run.schema.json`
- `schemas/decision-state.schema.json`
- `schemas/execution-plan.schema.json`

任务:

- 建立 ResearchTask、DecisionState LLM output、ExecutionPlan LLM output 和持久化快照的 Zod schema。
- `research_goal` 改为可空。
- 增加 refine:目标为空时 confirmations 必须包含研究目标问题。
- DecisionState LLM output 不包含 run id、user override、final state 和时间戳。
- ExecutionPlan LLM output 不包含 run id、plan version、时间戳、risk、approval 和 source id。
- 允许 `steps=[]` 且 `outcome=no_execution_needed`。
- `check-research-schemas` 改为使用 Zod 验证 examples。
- JSON Schema 明确标记为生成物/契约文档,不再自称运行时权威源。

验收:

- 缺目标 + 有 confirmation 的 ResearchTask 通过。
- 缺目标 + 无 confirmation 的 ResearchTask 失败。
- LLM 输出系统字段时被拒绝。
- plan 不存在 actor、risk 或 source 字段时仍可作为 LLM draft 通过,由后端组装持久化快照。
- 零执行步骤计划通过。

### T1 structuredCompletion 修正反馈

状态:已完成。

文件:

- `backend/src/modules/research/application/structuredCompletion.ts`
- `backend/src/scripts/check-structured-completion.ts`

任务:

- 保留默认额外重试 1 次。
- 第二次调用在 messages 中附加第一次 JSON 解析或 Zod 校验错误摘要。
- 不把完整模型输出写入错误信息或日志。
- 区分 provider error 与 schema error,都包装为 `StructuredCompletionError`。

验收:

- 第二次调用收到修正提示。
- 连续 schema 失败保留最后一次 Zod 原因。
- provider error 不泄漏密钥或完整响应体。

### T2 decisionGraph 加载器

状态:已完成。

文件:

- `backend/src/modules/research/domain/decisionGraph.ts`
- `backend/src/scripts/check-research-domain.ts`

任务:

- 使用现有 `js-yaml` 解析 `orchestrator/decision-graph.yaml`,禁止文本扫描充当 YAML 解析。
- 使用 Zod 校验节点的 `key/question/applies_to/tier/trigger_conditions/related_tags`。
- 验证 key 唯一、task type 合法、数组非空。
- 提供 `getEligibleNodes(taskType)` 纯函数。
- 返回只读结构,不让调用方修改缓存配置。

验收:

- `competitive_research` 返回 D1/D5/D7 集合。
- `user_research_planning` 返回 D1-D7 集合。
- `voc_diagnosis` 不含 D4/D5。
- 未知 task type、重复 key、非法 YAML 失败。
- 未命中节点不产生 `skipped`。

### T3 run 状态机和守卫

状态:已完成。

文件:

- `backend/src/modules/research/domain/researchRun.ts`
- `backend/src/scripts/check-research-domain.ts`

任务:

- 实现 codex-v3 §五的合法状态转移。
- 实现进入待确认、确认、运行、完成和失败的状态守卫。
- `failed -> running` 只允许重试已确认计划。
- `failed -> plan_pending_confirmation` 必须增加 plan version 并重新确认。
- 拒绝计划映射到 `cancelled`。

验收:

- 所有合法转移通过。
- 所有未声明转移失败。
- 缺 structured task、decision states 或 plan snapshot 时不能进入待确认。
- 未确认版本不能进入 running。

### T4 CapabilityDescriptor 最小适配

状态:已完成。

文件:

- `backend/src/modules/research/application/capabilityCatalog.ts`
- `backend/src/services/markdownSkillRegistry.ts`
- `backend/src/scripts/check-research-domain.ts`

任务:

- 从 `listTools()` 和 `listMarkdownSkills()` 生成统一摘要。
- 持久化 actor id 使用 canonical command,不使用 alias。
- Markdown Skill registry 最小增加只读 `tags` 字段,解析 `trigger/triggers/tags`;不在 P0 增加 owner/status/risk 等完整治理字段。
- Markdown Skill 用 enabled 映射 status,暴露的 tags 用于候选粗筛,默认 low risk。
- 新建按 canonical command 索引的 `RESEARCH_CAPABILITY_METADATA`,显式声明进入研究候选集的 Tool tags/risk/fallback。
- Tool 缺少 metadata 时 check 脚本失败;高风险能力不能默认 low。
- 合并 runtime status,排除 unavailable。
- degraded 只有声明 fallback 时可进入候选。

验收:

- 当前 `competitor-analysis` skill 可产生 active descriptor。
- `$research.*` 在未配置外部服务时为 degraded 且标识 local fallback。
- unavailable Oxygen/JoySpace 不进入可选候选。
- actor type + id 能反查真实能力。

### T5 数据库 migration

状态:已完成。

文件:

- `database/migrations/034_research_plan_preview.sql`
- `database/init.sql`

任务:

- 新增 `research_runs`。
- 新增 `task_decision_states`。
- `project_id` 使用 UUID NOT NULL FK,ON DELETE RESTRICT。
- 增加 status、approval_state、confidence 和 plan version CHECK。
- 增加 run/project/status、decision/run/revision 索引。
- 增加 updated_at trigger。
- 同步 `database/init.sql`,保证全新环境与迁移环境一致。
- migration 必须可在事务内执行,不得自行嵌套 BEGIN/COMMIT。

验收:

- migration 在新库执行成功。
- migration 在已迁移库执行成功。
- project 不存在时创建 run 失败。
- 同一 revision 下 node key 重复失败。

### T6 repository 和原子计划生成

状态:已完成。

文件:

- `backend/src/modules/research/application/researchRunRepository.ts`
- `backend/src/modules/research/application/researchPlanner.ts`
- `backend/src/modules/research/application/planBuilder.ts`

任务:

- repository 集中实现 run 与 decision state 的数据库读写。
- planner 注入 completion、decision graph 和 capability catalog。
- 一次批量调用评估全部 eligible nodes。
- planBuilder 只让 LLM 输出语义选择,后端补 actor type、risk、approval 和 system fields。
- 使用 `transaction()` 原子写入 structured task、decision states、plan snapshot 和状态。
- 任一步失败时回滚,run 保持 draft。
- P0 不创建 tool run 或 execution step。

验收:

- 正常竞品输入生成完整 plan snapshot。
- 返回节点 key 缺失、重复或越界时失败并回滚。
- LLM 选择不存在 actor 时失败并重试一次。
- risk 和 approval 以 descriptor 为准,LLM 无法覆盖。
- 全部 satisfied 时生成零步骤计划。

### T7 Research API

状态:已完成。

文件:

- `backend/src/modules/research/transport/researchRoutes.ts`
- `backend/src/app.ts`
- `backend/src/scripts/check-research-api.ts`
- `backend/package.json`

API:

```text
POST /api/research/runs
GET  /api/research/runs/:id
POST /api/research/runs/:id/generate-plan
```

任务:

- 路由挂载 `/api/research`。
- 所有路由使用 `authenticateToken` 和 Zod 输入校验。
- 创建 run 前验证 project 权限。
- chat session 非空时验证 owner 和 project 一致性。
- 查询 run 验证 owner/project/admin 权限。
- 生产路由注入真实 completion。
- check 脚本注入 fake completion,不修改生产默认依赖。

验收:

- 创建和读取 project-bound draft run。
- generate-plan 成功后进入 `plan_pending_confirmation`。
- 确认前 `tool_runs` 数量不变。
- 其他普通用户读取返回 403。
- admin 可读取。
- project/session 不一致返回 400。
- schema 未迁移时返回明确 503,不返回泛化 500。

### T8 P0 验收门禁

状态:已完成。

必须通过:

```bash
cd backend && npm run test:structured-completion
cd backend && npm run test:research-schemas
cd backend && npm run test:research-domain
cd backend && npm run test:research-api
cd backend && npm run build
git diff --check
```

P0 退出条件:

- P0 API 可生成并查询计划预览。
- 所有状态与持久化写入无中间脏状态。
- 确认前无真实 tool run。
- fake completion 未进入生产依赖。
- 新旧 DesignOS 后端构建通过。

执行结果(2026-07-10):

- T0-T8 全部完成,P0 计划预览 API 已通过专项门禁。
- `034_research_plan_preview.sql` 已在本机开发库应用,重复执行迁移器可正确跳过。
- 最终审计补齐 `failed -> plan_pending_confirmation` 的版本递增与重新确认守卫,并拒绝 Skill/Tool actor id 冲突。
- `original_input` 校验非空后按用户原文保存,不会被 LLM 覆盖或被输入 schema 改写。
- `test:research-api` 覆盖 owner/admin/越权、project/session 一致性、原子写入、原文保存、澄清停留 draft、事务冲突回滚和确认前零 tool run。
- 既有 `test:meeting-api`、`test:meeting-asr-api` 回归通过。
- 完整 `npm test` 中的 `test:api` 存在既有跨连接事务锁:外层回滚事务锁住 user 行,后台 AI job 使用独立连接更新同一行后等待。该问题与 research 改动无关,本次未扩大范围修复。

---

## 四、P1:确认、执行和报告

### T9 幂等计划确认

状态:已完成。

- 新增 `POST /api/research/runs/:id/confirm` 和 cancel API。
- 请求必须带 `planVersion`。
- 使用 `UPDATE ... WHERE status='plan_pending_confirmation' AND plan_version=$n` 条件更新。
- 相同版本重复确认返回当前 run。
- 旧版本确认返回 409。
- 并发确认测试保证只有一次创建 steps。

### T10 execution steps migration

状态:已完成。

- 新增 `database/migrations/035_research_execution_steps.sql`。
- 同步 `database/init.sql`。
- 字段和状态采用 codex-v3 §八·3。
- 唯一键:`research_run_id + plan_version + step_no + attempt_no`。
- 增加 step approval 字段、input/result snapshot 和追踪字段。

### T11 ToolStepExecutor

状态:已完成。

- 在 tool service 增加内部 `createToolRunAndWait`,复用现有执行逻辑并等待最终结果。
- MVP 不用数据库轮询推进 Tool step。
- 公共 `createToolRun` 后台行为保持不变。
- 继续复用 ToolDefinition 查找、Zod 入参校验、上下文和 memory candidate 行为。
- tool 最终状态映射到 execution step。
- tool result 注册为真实 source。

### T12 SkillStepExecutor

状态:已完成。

- 加载完整 Markdown Skill 内容。
- 通过结构化或普通 completion 执行。
- 不创建 tool run。
- 记录 prompt hash、model version、result 和错误。
- 纯 LLM 结果默认不是事实来源。

### T13 research executor

状态:已完成。

- 按 plan step_no 串行推进。
- 高风险 step 等待审批。
- 失败停止在当前 step,run 进入 failed。
- retry 创建新 attempt,不覆盖失败记录。
- MVP 重启后由显式 retry 恢复,不实现自动 worker 恢复。

### T14 报告和来源

状态:已完成。

- 报告保存到 `research_runs.report_snapshot`。
- `artifact_sources.artifact_type` 增加 `research_report`。
- report artifact id 使用 research run id。
- linter 拒绝把无真实 source 的事实结论标为 cited。
- local fallback / llm inference 使用 pending 或 no_source。

### T15 timeline API

状态:已完成。

- 聚合 run、decision states、execution steps、tool runs 和 artifact sources。
- 能解释节点选择、能力选择、失败步骤、重试 attempt 和引用来源。

P1 门禁:

```bash
cd backend && npm run test:research-execution
cd backend && npm run test:tool-runs
cd backend && npm run test:research-tool-runs
cd backend && npm run test:sources
cd backend && npm run build
```

执行结果(2026-07-10):

- T9-T15 全部完成,P1 确认、执行、报告与时间线闭环已落地。
- 新增 migration 035 和 `research_execution_steps`,同一 plan/step 的每次 attempt 独立保存。
- 确认 API 使用 plan version 和行锁保证幂等;并发确认只创建一组 attempt 1。
- Tool 复用现有 registry、输入校验、上下文、tool run 与 memory candidate 链路;Skill 不创建伪 tool run。
- 执行器按第一个未结算 step 串行推进,高风险步骤等待审批,失败与 stale running attempt 通过新 attempt 恢复。
- 报告保存到 `research_runs.report_snapshot`;真实 Tool 结果登记为 source,Skill/本地降级结果只能标 `no_source` 或 `pending`。
- timeline API 聚合 run、decision states、所有 attempts、tool runs 和 report sources。
- `test:research-execution`、`test:tool-runs`、`test:research-tool-runs`、`test:sources` 和后端 build 通过。
- `test:sources` 的 JD Cloud 请求超时后按既有逻辑降级到本地报告,来源门禁仍通过。
- 应用 035 前清理了 4 个由既有 `test:api` 跨连接锁问题残留的 PostgreSQL 会话;未修改该既有测试结构。

---

## 五、P1.1:项目工作台 UI

文件范围:

- `frontend/src/features/research/`
- `frontend/src/pages/DesignProjectWorkspace.tsx`

任务:

- 研究需求输入。
- 计划预览与确认。
- 执行状态轮询。
- step 审批、失败重试和取消。
- 报告与来源展示。
- 不改 `AIChat.tsx`。
- 不上 WebSocket。

验收:

```bash
cd frontend && npm run build
```

手工验证:

- 未确认计划不能执行。
- 重复点击确认不重复执行。
- unavailable 能力不会出现在计划。
- fallback 和真实来源在 UI 中可区分。
- 长错误信息和长报告不遮挡操作控件。

---

## 六、P2 暂缓

- Skill/Tool 完整治理字段迁移。
- registry linter。
- Tool output schema。
- local document 检索接线。
- 外部 wiki / HTTP KB provider。
- sensitivity/pii 强拦截。
- 计划局部编辑和版本历史 UI。
- 进程重启自动恢复。
- 飞书看板同步。

---

## 七、实施规则

- 每完成一个任务立即更新本 TODO 状态,不得最后一次性全勾选。
- 优先执行 DB-free domain tests,再执行 DB-backed API tests。
- DB-backed check 使用真实 PostgreSQL 并清理测试数据或 rollback。
- 不修复与 research 无关的现有问题。
- 工作树已有大量用户改动,不得回滚或覆盖无关文件。
- 任何发现与 codex-v3 冲突的实现事实,先更新主方案和本 TODO 的下一版本,再继续扩大代码改动。
