# DesignOS Project Runtime Control Plane 优化开发方案

日期：2026-07-21

## 1. 结论

需要做，但不能把 DesignOS 改成 Multica 式的通用 agent issue 平台。

推荐方向是 **Project Runtime Control Plane for DesignOS**：在现有 DesignProject / tool_runs / research_runs / ai_jobs / memory / sources 之上补一层运行治理能力，让项目内每一次 AI、工具、研究、会议和外部 connector 执行都可观测、可恢复、可追溯、可审计。

本方案吸收 Multica 的 runtime、heartbeat、执行历史、技能治理经验，但保留 DesignOS 的设计项目中心、候选记忆、人审确认、来源溯源和外部 connector 只读边界。

## 2. 背景

Multica 是 managed coding agents platform，核心对象是 workspace / issue / agent / runtime / daemon。它擅长把 coding agent 当团队成员管理：issue 可分配给 agent，runtime 负责执行，daemon 在本机领取任务、创建隔离工作区、spawn CLI 并回传进度。

DesignOS 的核心不是 coding issue，而是 DesignProject。需求、会议、聊天、工具运行、项目资料、研究任务、记忆候选和团队知识都围绕 DesignProject 聚合。现有项目已经有以下基础：

- `tool_runs`：工具执行记录。
- `ai_jobs`：AI-heavy 操作的 DB-backed async job。
- `research_runs` / `research_execution_steps`：研究任务计划确认、步骤执行、审批和报告。
- `meeting_*`：会议 transcript、semantic events、state、suggestions、summary、memory candidates。
- `sources` / `artifact_sources`：AI artifact 的来源追踪。
- memory candidate tables：工具、会议、文档、retrospective 等输出的人审入口。
- `GET /api/review-items`：候选表 UNION 的只读 review inbox。

当前缺口不是“没有 agent”，而是“运行治理不够集中”：用户需要在 tools、research、meeting、sources、memories、agent activity 之间跳转，才能解释一次 AI/工具执行从触发到产出的完整链路。

## 3. Control Contract

### Primary Setpoint

DesignOS 从“能触发工具”升级为“能治理项目内 AI/工具执行”：每一次工具、研究、会议、外部 connector 运行都有明确状态、负责人、输入、输出、事件流、来源、候选记忆、失败原因和恢复动作。

### Acceptance

阶段性验收：

1. 项目详情页能看到统一的 Project Work Runs，而不是散落的 tool run / research run / memory event。
2. 每个 run 能解释谁触发、用了哪个 capability / runtime、输入是什么、运行到哪一步、产出了哪些 source / artifact / memory candidate、失败后如何 retry / cancel / archive。
3. 外部 connector 不再只能隐式依赖 backend 宿主环境，至少能通过 runtime registry 报告可用性。
4. 自动化能力只生成建议、计划或候选项，不绕过用户确认。

### Guardrails

不能破坏：

- requirement workflow 12 状态机。
- tool output 到 candidate memory 到 human confirmation 的治理链。
- `sources` / `artifact_sources` 的 citation 规则。
- meeting `final` transcript 才入库的规则。
- research plan confirmation 才执行的规则。
- connector read-only 边界。
- 当前 Express / PostgreSQL / TypeScript 主栈。

### Boundary

允许触碰：

- `tool_runs`
- `ai_jobs`
- `research_runs`
- `research_execution_steps`
- `project_sources`
- `sources`
- `artifact_sources`
- memory candidate tables
- `designProjects` 聚合接口
- tools / research / connector routes
- frontend project workspace / tools / activity / memories / sources 页面

默认冻结：

- requirement 状态语义
- memory 正式写入语义
- review inbox 单一事实源
- external connector 写回边界
- ASR transcript 入库规则

### Rollback Trigger

出现任一情况应回滚或收缩范围：

- 新 runtime 层导致现有本地工具无法执行。
- 工具结果绕过候选表直接写入正式 memory。
- Project Activity 出现双事实源，同一事件在两个表里各自维护状态。
- 自动化任务在未确认时执行外部 connector 或写入项目状态。
- schema 迁移需要不可逆地改写现有 run 历史。

## 4. 目标架构

```mermaid
flowchart TB
  Project[DesignProject]

  Project --> Runs[Project Work Runs View]
  Runs --> ToolRuns[tool_runs]
  Runs --> ResearchSteps[research_runs / research_execution_steps]
  Runs --> AiJobs[ai_jobs]
  Runs --> MeetingEvents[meeting events / candidates]

  ToolRuns --> RuntimeRegistry[Runtime Registry]
  RuntimeRegistry --> InProcess[In-process Executor]
  RuntimeRegistry --> LocalDaemon[Local Connector Daemon]
  RuntimeRegistry --> RemoteService[External Research Service]

  ToolRuns --> Sources[sources / artifact_sources]
  ToolRuns --> Candidates[memory candidate tables]
  Candidates --> ReviewInbox[review-items UNION]
  ReviewInbox --> ConfirmedMemory[project/team/personal memories]

  LocalDaemon --> Oxygen[Oxygen CLI]
  LocalDaemon --> JoySpace[JoySpace CLI]
  LocalDaemon --> FutureTools[Future design tools]
```

核心变化：不是新建一套 agent task 系统，而是把现有运行记录拉到一个更深的 Module 后面。

## 5. Scope

### Building

1. Project Work Runs：项目级统一运行视图。
2. Runtime Registry：工具、connector、research executor 能力注册与健康状态。
3. Connector Daemon seam：把本机 CLI bridge 从 backend 宿主进程里解耦出来。
4. Skill Asset Registry：让 Markdown `$` skills 从自由文本升级为可治理资产。
5. Autopilot Suggestions：周期性或事件触发只生成待确认建议，不自动执行。
6. Observability：run events、status transitions、usage、error taxonomy、source links。

### Not building

1. 不做通用 coding agent issue tracker。
2. 不做 Multica 式 agent squad 自动派工。
3. 不引入新队列基础设施。
4. 不引入 Go / Next / monorepo 重构。
5. 不让 AI 自动写正式 memory。
6. 不让 connector 写回 Oxygen / JoySpace / Relay / 外部系统。
7. 不把 cron / autopilot 直接接到执行器上自动跑生产任务。

## 6. Phase 1：Project Work Runs 统一运行视图

### 目标

把现有 `tool_runs`、`research_runs`、`research_execution_steps`、`ai_jobs`、meeting candidates 统一成项目工作台里的运行对象视图。

这是只读聚合，不改底层事实源。

### 方案

新增聚合 Module：

- `projectWorkRunService`
- `GET /api/design-projects/:id/work-runs`
- `GET /api/design-projects/:id/work-runs/:runId`

统一 shape：

```text
ProjectWorkRun
- id
- kind: tool_run | research_run | ai_job | meeting_summary | connector_sync
- title
- status
- projectId
- requirementId?
- triggeredBy
- createdAt
- startedAt?
- completedAt?
- runtimeId?
- capabilityKey?
- sourceLinks[]
- memoryCandidateLinks[]
- artifactLinks[]
- events[]
- actions[]
```

### 状态映射

| Source | Native status | WorkRun status |
| --- | --- | --- |
| `tool_runs` | running | running |
| `tool_runs` | completed | completed |
| `tool_runs` | failed | failed |
| `tool_runs` | requires_confirmation | waiting_confirmation |
| `ai_jobs` | queued | queued |
| `ai_jobs` | running | running |
| `ai_jobs` | completed | completed |
| `research_execution_steps` | waiting_approval | waiting_approval |
| meeting candidate | pending | waiting_confirmation |

### 前端

项目详情新增一级 Tab：Work Runs / 执行。

列表展示：状态、类型、标题、触发人、时间、关联 sources / memory。

详情抽屉展示：输入、输出摘要、事件、失败原因、可用动作。

### 验收

- 一个 project 下能看到 tool run + research run + ai job + meeting candidate 的统一列表。
- 点击 run 能跳到原始事实源详情。
- 不复制候选状态，不创建第二套确认入口。
- `review-items` 仍从候选表 UNION 读取。

## 7. Phase 2：Run Events 与错误分类

### 目标

让每个长任务不只知道失败了，还知道在哪一步失败、能不能重试、失败是否来自配置、外部依赖、模型、权限或输入。

### 方案

新增事件表：

```text
work_run_events
- id
- project_id
- run_kind
- run_id
- event_type
- severity
- message
- payload jsonb
- created_by
- created_at
```

`event_type` 白名单：

- queued
- started
- progress
- external_call_started
- external_call_completed
- source_linked
- memory_candidate_created
- waiting_confirmation
- retry_requested
- cancelled
- failed
- completed

错误分类：

```text
error_category:
- validation_error
- auth_error
- permission_error
- config_missing
- external_unavailable
- timeout
- model_error
- parse_error
- database_error
- unknown
```

### 验收

- 工具执行过程中写入 started / completed / failed。
- 失败时有 `error_category`。
- Project Work Run 详情能展示事件时间线。
- 现有 tool run 查询不受影响。

## 8. Phase 3：Runtime Registry

### 目标

引入执行能力注册表，但不改变现有执行路径。

### 新概念

Runtime：实际执行能力所在位置。

```text
runtime_kind:
- in_process
- local_daemon
- external_service
```

Capability：某个 runtime 提供的能力。

例子：

- `oxygen.read_document`
- `joyspace.export_pdf`
- `research.users_research_all`
- `design_asset.sync_jd`
- `document.index_markdown`
- `meeting.asr.qwen`

### 建议 schema

```text
execution_runtimes
- id
- name
- kind
- status: online | degraded | offline | disabled
- owner_user_id?
- team_id?
- project_id?
- daemon_id?
- endpoint?
- capabilities jsonb
- version?
- last_heartbeat_at?
- last_error?
- created_at
- updated_at
```

```text
runtime_capabilities
- id
- runtime_id
- capability_key
- display_name
- input_schema jsonb
- output_schema jsonb
- supports_async boolean
- supports_cancel boolean
- read_only boolean
- sensitivity_level
- status
- last_checked_at
```

### 初始接入

第一批只接：

- `in_process` backend executor
- existing research external service adapter
- Oxygen connector
- JoySpace connector
- Qwen ASR adapter status

不要一开始做 daemon。

### API

- `GET /api/runtimes`
- `GET /api/runtimes/status`
- `GET /api/runtimes/capabilities`
- `POST /api/runtimes/:id/health-check`，仅 admin / design_leader

### 验收

- 不改现有 tool 执行也能看到 runtime / capability 状态。
- Oxygen / JoySpace 未配置时显示 `offline / config_missing`，而不是等用户点击后才失败。
- Research service 未配置时显示 fallback path。
- runtime registry 不拥有 tool result。

## 9. Phase 4：Connector Daemon Seam

### 目标

把本机 CLI bridge 从 backend 宿主环境中拆出来，降低部署耦合。

### 不做什么

- 不执行 coding agent。
- 不自动派任务。
- 不写外部系统。
- 不保存正式 memory。
- 不替代 backend 权限控制。

### 方案

新增可选本地进程：`designos-connector-daemon`。

职责：

1. 启动后向 backend 注册 runtime。
2. 上报本机可用 connector：oxygen CLI path / version、joyspace CLI path / version、local filesystem access status。
3. 接收 backend 下发的只读执行请求。
4. 执行 `execFile`。
5. 返回结构化 JSON。
6. 定期 heartbeat。
7. 本地日志脱敏。

V1 推荐 HTTP polling：

- daemon 每 3 到 10 秒 poll `/api/runtimes/:id/tasks/claim`
- backend 返回 pending connector task
- daemon 执行后 `POST /api/runtimes/:id/tasks/:taskId/result`

不建议 V1 直接 WebSocket。当前需求不是实时强依赖，polling 更容易穿透内网，失败恢复也更简单。

### 新表

```text
runtime_tasks
- id
- runtime_id
- project_id
- tool_run_id?
- capability_key
- status: queued | claimed | running | completed | failed | cancelled | expired
- input jsonb
- result jsonb
- error_category?
- error_message?
- claimed_at?
- completed_at?
- created_by
- created_at
```

### 与 `tool_runs` 的关系

`tool_runs` 仍是用户可见事实源。`runtime_tasks` 是执行层细节。

```text
tool_runs.status = running
  -> runtime_tasks.queued
  -> runtime_tasks.claimed / running
  -> runtime_tasks.completed
  -> tool_runs.completed or requires_confirmation
```

### 验收

- 不启动 daemon 时，现有 in-process connector 仍可工作。
- 启动 daemon 后，Oxygen / JoySpace 能通过 daemon 执行只读请求。
- backend 可以显示 daemon offline / degraded。
- daemon 执行失败不会污染正式 memory。
- token、cookie、路径敏感信息不进 `work_run_events.message`。

### 复杂性转移账本

| 项 | 内容 |
| --- | --- |
| 复杂性原位置 | backend 进程直接依赖本机 CLI |
| 新位置 | runtime registry + connector daemon |
| 收益 | 部署边界清晰；能力可检测；失败可观测；未来可多机器执行 |
| 新成本 | daemon 安装、认证、heartbeat、任务 claim、版本兼容 |
| 新失效模式 | daemon offline、重复 claim、结果回传失败 |
| 控制 | task status + idempotency key + heartbeat + timeout + retry limit |

## 10. Phase 5：Skill Asset Registry

### 目标

把现有 Markdown `$` skills 从能被发现和执行升级为可治理资产。

### 方案

新增 skill asset 元数据，不重写 skill 执行。

```text
skill_assets
- id
- key
- title
- description
- version
- status: draft | active | deprecated | archived
- owner_user_id
- team_id?
- project_id?
- source_type: markdown | built_in | external
- source_path?
- input_schema jsonb
- output_schema jsonb
- applicable_stages text[]
- sensitivity_level
- requires_confirmation boolean
- created_at
- updated_at
```

```text
skill_asset_versions
- id
- skill_asset_id
- version
- content_hash
- changelog
- created_by
- created_at
```

### 与 tool registry 的关系

- `toolRegistry` 继续负责执行工具。
- `skill_assets` 负责治理、展示、版本、归属、可用性。
- `runtime_capabilities` 描述执行能力。
- `skill_assets` 描述业务技能资产。

### 验收

- Skills 页面能看到版本、状态、归属、适用阶段。
- 执行 skill 时写入 `tool_runs.skill_asset_id`。
- skill 输出如果能进入 memory，仍走 candidate。
- deprecated skill 不再作为默认推荐，但历史 run 可追溯到旧版本。

## 11. Phase 6：Autopilot Suggestions，不自动执行

### 目标

借鉴 Multica Autopilot，但遵守 DesignOS 的人工确认边界。

Autopilot 在 DesignOS 里不是自动 agent 干活，而是周期性检查项目状态，生成待确认的建议、计划或候选任务。

### 适合场景

1. 每周项目记忆体检。
2. 会议 action item 逾期提醒。
3. project sources 过期提醒。
4. 竞品库 / 设计资产同步建议。
5. 研究报告 citation 缺口检查。
6. 设计规范扫描建议。
7. 长时间未确认 memory candidate 提醒。

### 不适合场景

1. 自动调用外部 connector 拉数据。
2. 自动写正式 memory。
3. 自动更新 requirement 状态。
4. 自动执行 research plan。
5. 自动归档 source / memory。

### schema

```text
project_automation_rules
- id
- project_id
- rule_key
- title
- status: active | paused | archived
- trigger_type: cron | event | manual
- trigger_config jsonb
- action_type: create_suggestion | create_research_draft | create_review_candidate
- action_config jsonb
- created_by
- created_at
- updated_at
```

```text
project_automation_suggestions
- id
- rule_id
- project_id
- title
- content
- severity
- suggested_action
- status: pending | accepted | dismissed | expired
- source_refs jsonb
- created_at
- resolved_at?
```

### 执行原则

- cron 到点只创建 suggestion。
- 用户点击 accept 后，才触发 tool / research。
- accept 动作写入 activity log。
- suggestion 不能直接变成 formal memory。

### 验收

- 可以创建一个每周项目体检建议规则。
- 到期后生成 pending suggestion。
- 用户 accept 后才进入 research draft 或 tool run。
- dismiss 后保留审计记录。
- 未配置 runtime 时 suggestion 能提示 capability unavailable。

## 12. API 变更清单

### 新增

```text
GET /api/design-projects/:id/work-runs
GET /api/design-projects/:id/work-runs/:runId

GET /api/runtimes
GET /api/runtimes/status
GET /api/runtimes/capabilities
POST /api/runtimes/:id/health-check

POST /api/runtimes/:id/tasks/claim
POST /api/runtimes/:id/tasks/:taskId/result
POST /api/runtimes/:id/heartbeat

GET /api/skill-assets
GET /api/skill-assets/:id
PATCH /api/skill-assets/:id/status

GET /api/design-projects/:id/automation-rules
POST /api/design-projects/:id/automation-rules
PATCH /api/design-projects/:id/automation-rules/:ruleId
GET /api/design-projects/:id/automation-suggestions
POST /api/design-projects/:id/automation-suggestions/:suggestionId/accept
POST /api/design-projects/:id/automation-suggestions/:suggestionId/dismiss
```

### 不改

```text
/api/review-items
/api/tools/*
/api/research/*
/api/meetings/*
/api/requirements/*
```

## 13. 数据迁移策略

Mergeable migration order：

1. `work_run_events`
2. `execution_runtimes` + `runtime_capabilities`
3. `runtime_tasks`
4. `skill_assets` + `skill_asset_versions`
5. `project_automation_rules` + `project_automation_suggestions`

每个 migration 都只新增表或列，不改旧语义。

Rollback：

- Phase 1 / 2：删除新聚合 route 和 event writes，旧 run 表不受影响。
- Phase 3：禁用 runtime registry 后 fallback 到 in-process executor。
- Phase 4：daemon 不可用时 fallback 到现有 connector path。
- Phase 5：skill asset registry 下线后，旧 markdown registry 仍能工作。
- Phase 6：pause automation rules，suggestions 保留为历史记录。

## 14. 前端信息架构

```text
Project Detail
├── Overview
├── Requirements
├── Sources
├── Memories
├── Work Runs
├── Research
├── Meetings
├── Tools
└── Settings
    ├── Runtimes
    ├── Automation
    └── Skills
```

Work Runs 列表字段：

- 类型
- 标题
- 状态
- 触发人
- 运行能力
- runtime
- 开始时间
- 最近事件
- sources 数量
- candidates 数量
- 可执行动作

Work Run 详情：

- Summary
- Input
- Timeline
- Output
- Sources
- Memory candidates
- Errors
- Actions

Runtime 页面：

- runtime 名称
- kind
- online / degraded / offline
- capabilities
- last heartbeat
- version
- recent failures
- health check

## 15. Module 设计原则

### 要加深的 Module

1. Project Work Run Module
   - Interface：项目级运行视图和动作。
   - Implementation：聚合 tool_runs / research / ai_jobs / meeting candidates。
   - Leverage：调用方不用知道每种 run 的底层表。
   - Locality：状态映射集中在一个地方。

2. Runtime Registry Module
   - Interface：capability 可用性、runtime 健康、执行位置。
   - Implementation：in-process / daemon / external service adapters。
   - Leverage：工具调用不再硬编码宿主环境假设。
   - Locality：connector 可用性和错误分类集中。

3. Skill Asset Module
   - Interface：技能元数据、版本、适用阶段、确认策略。
   - Implementation：Markdown registry + DB asset metadata。
   - Leverage：技能可以被治理、展示、审计。
   - Locality：避免每个 tool 自己解释 skill 版本和状态。

4. Automation Suggestion Module
   - Interface：规则、触发、建议、确认动作。
   - Implementation：cron / event / manual 只产 suggestion。
   - Leverage：自动化不越权。
   - Locality：自动化治理集中，不散落到各工具里。

### 不要做的浅 Module

- `AgentService`：名字大、职责虚，会吞掉 tool / research / meeting 的领域边界。
- `TaskService`：容易和 tool_runs / research_steps / ai_jobs 形成双事实源。
- `WorkflowEngine`：当前没有必要，且违反不引入重型 agent framework 的方向。
- `RuntimeAbstractionFactory`：V1 只有 in-process + optional daemon，直接 adapter map 足够。

## 16. 验证计划

### Phase 1

```bash
cd backend && npm run build
cd backend && npm run test:tool-runs
cd backend && npm run test:research-execution
cd backend && npm run test:meeting-api
cd frontend && npm run build
```

新增或更新：`check-project-work-runs.ts`。

覆盖：

- tool run 映射
- research run 映射
- ai job 映射
- meeting candidate 映射
- 权限校验
- 空项目返回空列表

### Phase 2

新增：`check-work-run-events.ts`。

覆盖：

- started / completed / failed event 写入
- payload 大小限制
- error_category 枚举
- project access guard

### Phase 3

新增：`check-runtimes.ts`。

覆盖：

- in-process runtime seed / register
- capability status
- offline / config_missing 显示
- health check 权限

### Phase 4

新增：

- `check-runtime-tasks.ts`
- daemon 本地 smoke script

覆盖：

- task claim 幂等
- heartbeat 更新
- expired task 释放
- daemon result 回写 tool_run
- daemon offline fallback

### Phase 5

新增：`check-skill-assets.ts`。

覆盖：

- markdown skill 导入 asset
- version hash
- deprecated skill 不默认推荐
- historical run 仍能引用旧 version

### Phase 6

新增：`check-automation-suggestions.ts`。

覆盖：

- cron / manual trigger 创建 suggestion
- accept 才创建 run / draft
- dismiss 保留审计
- 无 runtime 时不执行，只提示 unavailable

## 17. 发布顺序

推荐 6 个小 PR，不要一个大 PR。

1. PR 1：Project Work Runs read-only。
2. PR 2：Run Events。
3. PR 3：Runtime Registry。
4. PR 4：Connector Daemon optional path。
5. PR 5：Skill Asset Registry。
6. PR 6：Automation Suggestions。

## 18. 风险矩阵

| 风险 | 等级 | 缓解 |
| --- | --- | --- |
| 新 Work Runs 变成第二事实源 | 高 | 聚合只读；所有 action 回原 endpoint |
| Runtime registry 过度泛化 | 中 | 只记录健康和能力，不记录业务结果 |
| Daemon 引入认证/安装复杂度 | 中 | optional；in-process fallback |
| 自动化越权 | 高 | 只生成 suggestion；accept 后复用用户触发 API |
| Skill asset 和 tool registry 混淆 | 中 | skill 描述业务资产，runtime capability 描述执行能力 |
| 事件表膨胀 | 中 | event type 白名单、payload 限制、保留策略 |
| 外部 connector 泄漏敏感信息 | 高 | execFile、token redaction、event message 禁止原始 stderr 全量入库 |
| 前端信息过载 | 中 | Work Runs 做聚合入口，详情抽屉按需展开 |

## 19. 关键决策

1. 用聚合视图，不建统一 task 表。
   - 原因：DesignOS 已有多个事实源，强行统一会制造双真相。
   - 代价：映射逻辑要维护。
   - 收益：低风险，可逐步收敛。

2. 先 runtime registry，再 daemon。
   - 原因：先让系统知道能力是否存在，再改执行路径。
   - 代价：Phase 3 看起来只是状态页。
   - 收益：Phase 4 风险小很多。

3. Autopilot 只产 suggestion。
   - 原因：符合工具用户触发、人审记忆、外部 connector 只读规则。
   - 代价：自动化不够炫。
   - 收益：不会越权污染项目事实。

4. Skill asset 不替代 tool registry。
   - 原因：工具是执行能力，skill 是业务资产。
   - 代价：有两套概念。
   - 收益：边界清楚，不把所有 connector 都 prompt 化。

5. Connector daemon 可选。
   - 原因：当前本地开发仍要简单。
   - 代价：有 fallback 分支。
   - 收益：部署可演进，不一次性切断旧路。

## 20. 最小可行版本

如果只做一个最小版本，做这三件：

1. Project Work Runs read-only 聚合。
2. `work_run_events` + error_category。
3. Runtime Registry 只接 in-process + connector health。

不要先做 daemon，不要先做 autopilot。

原因：先把看得见、解释得清、失败可定位补齐。否则直接上 daemon / autopilot，会把不可观测的复杂性放大。

## 21. 最终推荐

执行顺序：

```text
P1 Work Runs 聚合
-> P2 Run Events / Error Taxonomy
-> P3 Runtime Registry
-> P4 Optional Connector Daemon
-> P5 Skill Asset Registry
-> P6 Autopilot Suggestions
```

这条路线的核心收益：

- 不改变 DesignOS 的产品边界。
- 不引入重型 agent 框架。
- 不破坏 memory / source / review 的治理模型。
- 能逐步吸收 Multica 的 runtime、heartbeat、执行历史、技能治理优点。
- 每一步都能单独上线、单独回滚。
