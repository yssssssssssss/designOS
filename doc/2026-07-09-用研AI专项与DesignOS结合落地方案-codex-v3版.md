# 用研 AI 专项与 DesignOS 结合落地方案-codex-v3版

> 版本:codex-v3
> 日期:2026-07-10
> 前序版本:`doc/2026-07-09-用研AI专项与DesignOS结合落地方案-codex-v2版.md`
> 当前开发清单:`doc/2026-07-10-用研AI专项DesignOS落地开发TODO-codex-v2.md`
> 固定入口:`doc/用研AI专项与DesignOS结合落地方案-current.md`

> 结论一句话:**方案继续采用 DesignOS 内部垂直模块 + 原生 TypeScript 编排 + PostgreSQL 运行记录,但必须把 LLM 语义判断、系统状态控制、Skill/Tool 执行和报告溯源分开建模。P0 只交付可用的计划预览闭环,P1 再进入确认、执行与报告。**

## 一、codex-v3 修订结论

codex-v2 的总体方向正确,以下决策继续保留:

- 用研专项落在 `backend/src/modules/research/`,不新建独立仓库。
- 不引入 OpenAI Agents SDK、LangGraph、CrewAI、新队列、新数据库或向量数据库。
- `DesignProject` 是顶层容器,`research_runs` 是一次用研运行的状态真相源。
- 计划确认是执行前硬闸门,不能复用 `tool_runs.requires_confirmation`。
- AI 结论不能直接成为正式记忆,仍走现有 candidate + 人工确认机制。
- 报告引用复用 `sources` + `artifact_sources`,不得伪造来源。

codex-v3 修正以下实现级问题:

1. `research_goal` 缺失时允许进入澄清,不再与 schema 的非空约束冲突。
2. 只有 `structured_task + decision_states + plan_snapshot` 同时持久化成功后,run 才进入 `plan_pending_confirmation`。
3. LLM 只输出语义字段;run id、时间、风险、审批、最终状态和来源 id 由后端生成。
4. 在 planBuilder 前增加最小 `CapabilityDescriptor`,不再等待后期治理任务才补 `status/risk/tags`。
5. 明确 Skill 与 Tool 是两类执行器,不再假设二者都能直接走 `executeToolRun`。
6. 报告直接存 `research_runs.report_snapshot`,不引用不存在的通用 artifact 表。
7. `plan_version`、条件更新和 step 唯一键成为强制幂等机制,不再写成可选项。
8. P0 fake completion 只存在于测试注入,生产 API 不返回假模型结果。
9. `current.md` 使用显式指针,不再用文件修改时间自动决定主版本。

---

## 二、目标与非目标

### 2.1 目标

用户在 DesignProject 中输入一句用研需求,系统完成:

```text
一句话需求
  -> ResearchTask
  -> 决策节点评估
  -> 待确认执行计划
  -> 用户确认
  -> Skill/Tool 分步执行
  -> 带来源的研究报告
  -> 可查询、可重试、可审计
```

系统必须回答四个问题:

- 这次研究要解决什么问题。
- 为什么激活这些决策节点。
- 为什么选择这些 Skill/Tool。
- 结论来自用户输入、知识、工具结果还是模型推断。

### 2.2 MVP 非目标

- 不做复杂 DAG、Saga、分布式队列和自动补偿事务。
- 不做无用户确认的自动工具执行。
- 不做完整竞品网页抓取和外网情报归档平台。
- 不做 pgvector 或独立向量数据库。
- 不把大文件、附件和工具原始大对象塞入 PostgreSQL。
- 不在 P0 改造 `AIChat.tsx`。
- 不在 P0 接外部 wiki / HTTP 知识库。
- 不在 MVP 支持计划局部编辑后自动重算;修改计划采用重新生成并重新确认。

---

## 三、现有能力复用边界

| 能力 | 当前实现 | v3 结论 |
|---|---|---|
| LLM 调用 | `services/ai.ts` | 复用底层调用 |
| 结构化输出 | `modules/research/application/structuredCompletion.ts` | 已具备,继续补错误反馈和运行时 schema |
| Markdown Skill | `markdownSkillRegistry.ts` | 复用发现与内容加载,新增最小能力描述适配器 |
| Tool 注册 | `toolRegistry.ts` | 复用注册和输入校验,不能直接当研究编排器 |
| 用研 Tool 适配 | `researchToolAdapter.ts` | 复用外部服务 + 本地 fallback |
| Tool 异步记录 | `tool_runs` | 复用单 Tool 运行记录 |
| 项目容器 | `design_projects` | 作为必填归属,不承载 run 状态 |
| 来源 | `sources` / `artifact_sources` | 复用,增加 `research_report` artifact type |
| 记忆确认 | candidate 表 + `reviewInboxService` | 复用执行后记忆写回确认 |
| 项目 UI | `DesignProjectWorkspace.tsx` | P1 嵌入研究面板 |

三个不能直接复用的部分:

- `createToolRun` 会立即后台执行,调用方不能等待一个步骤完成。
- `executeToolRun` 是 `toolRegistry.ts` 内部函数,编排层不能直接调用。
- Markdown Skill 当前通过 Chat prompt 执行,不会创建 `tool_runs`。

因此 P1 必须新增一个薄的 step executor 边界,而不是让 research orchestrator 侵入 `toolRegistry.ts` 内部实现。

---

## 四、核心领域契约

### 4.1 ResearchTask

运行时以 Zod schema 为唯一可执行契约。JSON Schema 是生成物或评审文档,不得与 Zod 手工双写后各自演化。

核心字段:

```text
original_input
task_type
research_goal?: string | null
business_domain?: string
target_users?: string
assumptions[]
confirmations[]
blocking_issues[]
```

不变量:

- `original_input` 必须非空。
- `task_type` 必须来自受控枚举。
- `research_goal` 缺失时,`confirmations` 必须包含研究目标确认问题。
- 存在未解决的 `blocking_issues` 时不得生成可确认执行计划。
- 不允许用“待确认”“未知”等占位文本伪装完整字段。

### 4.2 决策节点

统一使用三个术语:

- `eligible node`: `applies_to` 命中当前 `task_type`,需要进入评估的候选节点。
- `evaluated node`: 已产生 DecisionState 的 eligible node。
- `execution node`: `final_state=need_execute` 或 `need_approval`,需要进入计划的节点。

未命中 `applies_to` 的节点不创建记录,不写 `skipped`。

对当前 run 的全部 eligible nodes 使用一次批量结构化 LLM 调用,避免每个节点单独调用造成延迟、成本和状态不一致。后端验证返回集合与 eligible node key 集合完全一致。

DecisionState 的 LLM 输出字段:

```text
node_key
state
reason
confidence?
```

后端补充字段:

```text
research_run_id
revision_no
user_override
final_state
created_at
```

V1 只记录 `confidence`,不根据任意阈值自动改变状态。

### 4.3 ExecutionPlan

LLM 只负责在后端提供的封闭候选集中选择能力,输出:

```text
for_node
actor_id
purpose
rationale
input_hint
```

后端根据 CapabilityDescriptor 补充:

```text
actor_type
risk
approval_required
availability
```

后端统一补充:

```text
research_run_id
plan_version
generated_at
knowledge_refs
```

以下值不得信任 LLM:

- 系统 id 和时间戳。
- Skill/Tool 类型。
- 风险等级和审批要求。
- runtime availability。
- `source_id` 和 citation 状态。

允许零执行步骤。若所有节点均已满足,计划可以返回 `steps=[]` 和 `outcome=no_execution_needed`;不得为了满足 `minItems:1` 强行调用能力。

---

## 五、run 状态机

### 5.1 状态

```text
draft
plan_pending_confirmation
confirmed
running
completed
failed
cancelled
```

### 5.2 合法转移

```text
draft -> plan_pending_confirmation
draft -> cancelled

plan_pending_confirmation -> confirmed
plan_pending_confirmation -> cancelled

confirmed -> running
confirmed -> cancelled

running -> completed
running -> failed
running -> cancelled

failed -> running                       # 原计划失败步骤重试
failed -> plan_pending_confirmation     # 生成新版本计划并重新确认
failed -> cancelled
```

`completed` 和 `cancelled` 为终态。

### 5.3 状态守卫

- 进入 `plan_pending_confirmation` 前,必须同时存在合法 `structured_task`、完整 decision states 和合法 `plan_snapshot`。
- 生成 task、decision states、plan snapshot 和状态转移必须在同一数据库事务中提交。
- 进入 `confirmed` 前,`approval_state=approved` 且 `confirmed_plan_version=plan_version`。
- 进入 `running` 前,当前计划版本必须已确认。
- 进入 `completed` 前,所有必须执行的 step 必须为 `completed` 或经用户确认 `skipped`。
- 进入 `failed` 时,必须至少有一条失败 step 或明确的 orchestration error。

`approval_state` 使用:

```text
none -> pending -> approved
                -> rejected
```

拒绝计划后 run 转为 `cancelled`;重新生成计划会增加 `plan_version`,并把 approval state 重置为 `pending`。

---

## 六、CapabilityDescriptor

planBuilder 不直接依赖 ToolDefinition 或 MarkdownSkill 的全部内部结构,只读取统一最小摘要:

```text
id
type: skill | tool
title
description
tags[]
risk: low | medium | high
status: active | draft | deprecated
availability: ready | degraded | unavailable
input_schema_summary
```

P0/P1 最小映射规则:

- Markdown Skill:`enabled=true -> active`,`trigger/triggers/tags -> tags`,未声明风险时只允许 `low`;P0 只给 `MarkdownSkill` 增加只读 `tags` 输出,不提前引入完整治理字段。
- Tool:`command -> id`,P0 使用按 canonical command 建立的 `RESEARCH_CAPABILITY_METADATA` 静态表提供 tags/risk/fallback;进入研究候选集的 Tool 缺少 metadata 时启动检查直接失败。
- `unavailable` 能力不得进入计划。
- `degraded` 能力只有存在明确 fallback 时才可进入计划,计划中必须展示降级说明。
- actor id 必须通过 `type + id` 精确匹配,不接受别名作为持久化 id。

完整 owner/status/risk/when_to_use frontmatter 治理与 registry linter 放到 P2,但上述最小摘要必须在 planBuilder 前完成。

---

## 七、执行架构

### 7.1 统一入口

```text
ResearchStepExecutor.execute(step, context)
  -> ToolStepExecutor
  -> SkillStepExecutor
```

ResearchStepExecutor 只负责:

- 校验 step 属于当前已确认 plan version。
- 创建或锁定 `research_execution_steps` attempt。
- 按 actor type 选择执行器。
- 记录开始、完成、失败和耗时。
- 不包含具体 Tool 或 Skill 业务逻辑。

### 7.2 ToolStepExecutor

ToolStepExecutor 复用 `toolRegistry` 的查找、输入 Zod 校验、上下文和运行记录能力,并在 tool service 中新增内部 `createToolRunAndWait`。该函数复用现有执行逻辑并返回最终结果;公共 `createToolRun` 继续保持后台执行行为。MVP 不使用数据库轮询等待 Tool 终态。

### 7.3 SkillStepExecutor

SkillStepExecutor:

- 使用 `getMarkdownSkill(actor_id)` 加载完整 Skill 内容。
- 将 Skill 指令、ResearchTask、当前 step 输入和已确认上下文组成 prompt。
- 通过 `structuredCompletion` 或 `chatCompletion` 执行。
- 不创建伪造的 `tool_runs`。
- 结果、模型、prompt hash 和错误写入 `research_execution_steps`。

### 7.4 重试和审批

- 高风险 step 状态先进入 `waiting_approval`,审批后才能 `running`。
- 每次执行新增 attempt,不覆盖失败历史。
- 同一 `(run_id, plan_version, step_no, attempt_no)` 唯一。
- 同一 attempt 只能有一个执行者通过条件更新抢占。
- MVP 不承诺进程重启自动恢复;重启后由显式 retry API 恢复 stuck step,并在 UI 标记。

---

## 八、数据模型

### 8.1 P0 新增 `research_runs`

关键字段:

```text
id UUID PK
project_id UUID NOT NULL FK design_projects(id) ON DELETE RESTRICT
chat_session_id UUID NULL FK chat_sessions(id) ON DELETE SET NULL
created_by UUID NOT NULL FK users(id)
original_input TEXT NOT NULL
task_type VARCHAR NULL
structured_task JSONB NULL
plan_snapshot JSONB NULL
plan_version INTEGER NOT NULL DEFAULT 0
confirmed_plan_version INTEGER NULL
status VARCHAR NOT NULL
approval_state VARCHAR NOT NULL DEFAULT 'none'
orchestration_error TEXT NULL
report_snapshot JSONB NULL
sensitivity VARCHAR NOT NULL DEFAULT 'internal'
pii_detected BOOLEAN NOT NULL DEFAULT FALSE
created_at / updated_at
```

### 8.2 P0 新增 `task_decision_states`

```text
id UUID PK
research_run_id UUID NOT NULL FK research_runs(id) ON DELETE CASCADE
revision_no INTEGER NOT NULL
node_key VARCHAR NOT NULL
state VARCHAR NOT NULL
reason TEXT NOT NULL
confidence NUMERIC NULL
user_override JSONB NULL
final_state VARCHAR NOT NULL
created_at
UNIQUE(research_run_id, revision_no, node_key)
```

P0 不创建 `research_execution_steps`,因为尚未执行任何 step。该表在 P1 执行器落地时创建,避免提前锁死字段语义。

### 8.3 P1 新增 `research_execution_steps`

```text
id UUID PK
research_run_id UUID NOT NULL FK research_runs(id) ON DELETE CASCADE
plan_version INTEGER NOT NULL
step_no INTEGER NOT NULL
attempt_no INTEGER NOT NULL
actor_type VARCHAR NOT NULL
actor_id VARCHAR NOT NULL
status VARCHAR NOT NULL
approval_state VARCHAR NOT NULL DEFAULT 'not_required'
approved_by UUID NULL FK users(id)
approved_at TIMESTAMPTZ NULL
tool_run_id UUID NULL FK tool_runs(id) ON DELETE SET NULL
input_snapshot JSONB NOT NULL
result_snapshot JSONB NULL
error TEXT NULL
manifest_hash / prompt_hash / model_version / trace_id
latency_ms INTEGER NULL
started_at / completed_at / created_at
UNIQUE(research_run_id, plan_version, step_no, attempt_no)
```

step status:

```text
pending / waiting_approval / running / completed / failed / skipped / cancelled
```

### 8.4 P1 来源调整

- `artifact_sources.artifact_type` 增加 `research_report`。
- 报告 `artifact_id` 使用 `research_runs.id`。
- Tool 结果先注册为 `sources.source_type=tool_run`,`external_source=tool_run`,`external_id=tool_run.id`。
- 本地 fallback 或纯 LLM 推断没有真实来源时标记 `pending` 或 `no_source`,不能创建伪来源。

---

## 九、API 边界

### 9.1 P0 计划预览 API

```text
POST /api/research/runs
GET  /api/research/runs/:id
POST /api/research/runs/:id/generate-plan
```

`POST /runs` 创建 project-bound draft run。

`POST /generate-plan` 完成任务理解、节点评估、能力选择和计划持久化,成功后进入 `plan_pending_confirmation`。生产路由使用真实 completion 依赖;fake completion 只通过测试注入进入 application service。

P0 的独立可用价值是“生成可审计的研究计划预览”,不执行任何能力。

### 9.2 P1 执行 API

```text
POST /api/research/runs/:id/confirm
POST /api/research/runs/:id/cancel
POST /api/research/runs/:id/retry
POST /api/research/runs/:id/steps/:stepId/approve
GET  /api/research/runs/:id/timeline
```

确认请求必须带 `planVersion`,使用事务和条件更新保证幂等。重复确认同一版本返回当前 run,不能重复创建 execution steps。

### 9.3 权限

- 所有路由必须经过 `authenticateToken`。
- 创建 run 时验证 project 存在且当前角色可使用项目工具。
- 默认只有 `created_by`、admin 和具备该项目操作权限的用户可读。
- 确认、取消、重试和 step 审批必须执行写权限检查。
- `chat_session_id` 非空时必须属于当前用户,且 session 的 project 与 run.project_id 一致。
- API 测试必须覆盖 owner 成功、其他普通用户 403、admin 成功、project/session 不一致 400。

---

## 十、分阶段交付

### P0:计划预览闭环

交付:

- Zod 运行时契约。
- decision graph 加载与批量评估。
- research run 状态机和状态守卫。
- `research_runs` / `task_decision_states`。
- CapabilityDescriptor 最小适配。
- 计划预览 API。
- DB-free domain tests + DB-backed API integration test。
- 确认 `tool_runs` 零新增。

P0 可独立合并和使用;即使 P1 延迟,用户仍可得到可查询的研究计划预览。

### P1:确认、执行和报告

交付:

- plan version 幂等确认。
- `research_execution_steps`。
- ToolStepExecutor / SkillStepExecutor。
- step 审批、失败重试、取消。
- `report_snapshot` 生成和 report linter。
- `research_report` 来源关联。
- run timeline API。

### P1.1:项目工作台 UI

- 新建 `frontend/src/features/research/`。
- 在 `DesignProjectWorkspace.tsx` 中嵌入需求输入、计划确认、执行进度、报告和重试入口。
- 使用轮询,不上 WebSocket。
- 不修改需求澄清用途的 `AIChat.tsx`。

### P2:治理和知识库扩展

- Skill frontmatter 的 owner/status/risk/when_to_use/tags。
- ToolDefinition 治理字段和 output schema。
- registry linter。
- local document 检索接线。
- 一个外部 wiki 或 HTTP KB provider。
- sensitivity/pii 强制拦截。
- 计划版本历史和局部编辑重算。
- 进程重启后的自动恢复 worker。

---

## 十一、验证策略

### DB-free

- ResearchTask 缺目标时进入 confirmations。
- 非法状态跳转失败。
- 状态守卫拒绝空 plan 进入待确认。
- decisionGraph 按 task_type 返回准确 eligible nodes。
- 批量 DecisionState 返回 key 缺失、重复或越界时失败。
- CapabilityDescriptor 排除 unavailable/draft/deprecated。
- planBuilder 拒绝不存在的 actor id。
- risk/approval 由后端派生,不能被 LLM 覆盖。
- 零执行步骤计划合法。

### DB-backed

- 创建 project-bound draft run。
- task + decisions + plan + 状态在一个事务中提交。
- 任一写入失败后 run 仍为 draft,无半成品 decision states。
- 确认前 `tool_runs` 无新增。
- 同一 plan version 重复确认不重复创建 steps。
- 并发确认只有一个请求完成状态转移。
- owner/project/admin 权限正确,越权返回 403。
- P1 重试保留旧 attempt。
- 真实 tool result 注册 source;fallback 不伪造 source。

### 基线命令

```bash
cd backend && npm run test:structured-completion
cd backend && npm run test:research-schemas
cd backend && npm run build
```

新增子系统后增加:

```bash
cd backend && npm run test:research-domain
cd backend && npm run test:research-api
cd backend && npm run test:research-execution
```

P1.1 增加:

```bash
cd frontend && npm run build
```

---

## 十二、关键风险

### 最脆弱假设

最脆弱假设是“现有 Tool 执行器可以被研究编排层直接等待并串行组合”。当前代码不满足该假设。P1 必须先落 ToolStepExecutor 的内部等待边界,否则执行段不能可靠推进。

### 外部依赖失败

- `$research.*` 外部服务失败时保留本地 fallback。
- Oxygen/JoySpace runtime unavailable 时不得进入计划。
- fallback 结果只能作为模型推断或待确认内容,不得标记真实外部来源。

### 回滚

- P0 只新增 research 表和路由挂载,可通过停用路由回滚;已有 DesignOS 数据不受影响。
- P1 新增 step 表和 artifact type,不修改现有 tool run 语义。
- 计划版本一旦确认不得原地覆盖,重新规划必须增加 `plan_version`。

---

## 十三、实施锚点

- 结构化输出:`backend/src/modules/research/application/structuredCompletion.ts`
- 模块模板:`backend/src/modules/meetings/`
- 路由挂载:`backend/src/app.ts`
- Tool 注册与执行:`backend/src/services/toolRegistry.ts`
- Markdown Skill:`backend/src/services/markdownSkillRegistry.ts`
- 用研 Tool adapter:`backend/src/services/researchToolAdapter.ts`
- 来源:`backend/src/services/sourceService.ts`
- 数据库事务:`backend/src/utils/db.ts`
- 项目工作台:`frontend/src/pages/DesignProjectWorkspace.tsx`
- 决策图:`orchestrator/decision-graph.yaml`
- 开发清单:`doc/2026-07-10-用研AI专项DesignOS落地开发TODO-codex-v2.md`
