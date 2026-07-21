# 技术设计: 会议决策闭环

> 状态: 已实现并归档（阶段一~五完成,通过自动化回归；2026-07 落地）

## 技术方案

### 核心技术

- 继续使用 React 18、React Query、Ant Design、Express、TypeScript、PostgreSQL 和现有 `ws` 传输。
- 会议业务规则放在 `backend/src/modules/meetings/domain/` 与 `application/`；路由只做验证和转发。
- 沿用 `meeting_memory_update_candidates`、`project_memories`、`memory_events`、`memory_relations` 和 `reviewInboxService`，不引入平行事实表。

### 实现要点

1. 为会议工作台增加聚合读取方法。它在一次权限校验后并行读取目标、分页转写、语义事件、状态、建议、最新总结和候选记忆，返回稳定 DTO。
2. 预设定义为后端领域常量 `meetingGoalPresets.ts`，通过 API 下发；创建时把预设字段复制到 `meeting_goals`。`preset_key` 仅用于显示和统计，不作为运行时依赖。
3. 行动项结构化字段存入会议候选记录的 `outcome_metadata JSONB`。确认时复制到 `project_memories.metadata`，此后 **`project_memories.metadata` 是执行状态与截止时间的唯一事实源**；候选表的 `outcome_metadata` 在确认瞬间冻结为历史快照，不再更新，也不再被读取。候选状态（`pending/confirmed/rejected`）、正式记忆状态（`active/archived/superseded/deleted`）和执行状态（`open/done/cancelled`）分别建模，不能混用。已确认行动项的执行状态通过独立写路径（见 API `PATCH .../execution`）改写正式记忆的 metadata，从而让闭环可被关闭。
4. 项目注意事项是只读查询：基于 `meeting_goals.scheduled_at`、已确认行动项 `project_memories.metadata.dueAt`、候选状态和记忆状态计算。它不写 `notifications`，因此不需要 scheduler。
5. 跨会议比较只对用户显式发起的“确认结果”动作运行。LLM 或规则输出 relation suggestion，确认 API 才会写关系/替代状态；远程 LLM 失败时不阻断确认流程。

## 架构设计

```text
Meeting workspace
  -> GET /api/meetings/:id/workspace
  -> meetingService.getWorkspaceSnapshot
  -> transcript + semantic events + state + suggestions + summary + candidates

Create meeting from preset
  -> GET /api/meetings/goal-presets
  -> POST /api/meetings/goals (presetKey + copied goal fields)

Confirm/edit outcome
  -> PATCH candidate metadata
  -> POST candidate confirm (optional memory relation choice)
  -> meeting_memory_update_candidates (candidate truth)
  -> project_memories (confirmed formal memory)
  -> memory_events + memory_relations (audit/provenance)

Project attention / briefing
  -> GET /api/design-projects/:id/meeting-attention
  -> explicit GET /api/meetings/:id/briefing
  -> existing project memories, meeting outcomes, requirement changes
```

依赖方向保持不变：会议 domain/application 不依赖 React 或项目路由；项目路由只能读取会议/记忆的公开服务方法，不能复制会议判断逻辑。

## 架构决策 ADR

### ADR-MEETING-01: 不创建新的会议任务或提醒系统

**上下文:** 行动项和提醒需要持久化状态，但仓库已经有会议候选、项目记忆、关系和审计链路。

**决策:** 将会后行动项/决策/风险的结构化执行字段扩展到 `meeting_memory_update_candidates.outcome_metadata`，确认后投影到 `project_memories.metadata`；项目提醒由只读注意事项查询计算。

**理由:** 同一会议结论保持唯一候选事实源，确认路径和 Review Inbox 不分叉；不需要新队列或定时服务。

**替代方案:** 新建 `meeting_tasks`、`meeting_reminders` 和后台 scheduler -> 拒绝原因: 产生第二套任务与提醒事实源，未解决已有确认链路的使用率问题，并扩大部署复杂度。

**影响:** 第一版不提供离线推送；用户必须打开项目或会议才能看到提醒。外部通知若以后需要，必须单独评估调度、失败重试、时区和权限。

### ADR-MEETING-02: 系统预设以代码常量交付

**上下文:** 首批只有五类固定设计会议，用户尚未证明需要自定义流程编排。

**决策:** 在 meeting domain 中维护只读预设，`preset_key` 记录选择结果；不建立预设管理页面或数据库表。

**理由:** 预设字段与既有 `meeting_goals` 完全一致，复制即可冻结历史会议的内容；避免把小功能扩成配置平台。

**替代方案:** 建立管理员可配置的模板库 -> 拒绝原因: 需要版本、权限、删除兼容和审计规则，当前没有足够使用信号。

### ADR-MEETING-03: 跨会议关系先由人确认

**上下文:** 项目规则要求历史比较区分延续、补充、修订、替换、撤回、未解决、待确认，且 AI 输出不能直接成为正式记忆。

**决策:** 比较服务仅产出有来源的关系建议；确认 API 接受用户选择的 relation/target，才更新 `memory_relations` 和旧项目记忆状态。

**理由:** 可审计、可回滚，且避免把文本相似度误判成事实替换。

**关系语义映射（确定性，实施依据）:** UI 的七种语义映射到既有 `memory_relations.relation_type`（仅 `derived_from/supports/contradicts/updates/replaces`）与 `project_memories.status`，映射由领域纯函数固定，不得由 AI 或字符串相似度决定：

| UI 语义 | relation_type | 旧记忆 status 变化 | 是否需 targetProjectMemoryId |
|---|---|---|---|
| 延续 continuation | `supports` | 不变 | 是 |
| 补充 supplement | `supports` | 不变 | 是 |
| 修订 revision | `updates` | 不变 | 是 |
| 替换 replacement | `replaces` | → `superseded` | 是 |
| 撤回 withdrawal | `contradicts` | → `archived` | 是 |
| 未解决 unresolved | 不写关系 | 不变 | 否 |
| 待确认 needs_confirm | 不写关系 | 不变 | 否 |

- `superseded` 与 `archived` 均在既有 `project_memories_status_check` 约束内，无需新增 status。
- `unresolved/needs_confirm` 为"无关系"确认，只在会议侧标注、不触碰正式记忆，避免把开放问题误写成关系。
- `withdrawal` 使用 `contradicts` + `archived` 而非 `superseded`，语义是"撤回旧结论但无新结论取代"，可回溯、可恢复。

## API 设计

### GET /api/meetings/goal-presets

- **响应:** 五个只读预设 `{ key, title, objective, expectedOutputs, constraints, openQuestions, successCriteria }`。
- **权限:** `admin`、`design_leader`、`designer`。

### POST /api/meetings/goals

- **新增输入:** `presetKey?: 'requirement_clarification' | 'design_review' | 'design_decision' | 'risk_schedule' | 'stage_retro'`，`scheduledAt?: ISO-8601`，`durationMinutes?: 15..480`。
- **规则:** 预设 key 只能匹配服务端常量；请求携带的目标字段是最终快照，不能由客户端引用 key 后省略必填字段。
- **兼容:** 原有自定义创建请求继续有效。

### GET /api/meetings/:meetingId/workspace

- **查询:** `transcriptLimit` 默认 100、最大 300；`before` 用于加载更早转写。
- **响应:** `{ meeting, goal, transcript: { items, nextBefore }, semanticEvents, state, suggestions, summary, memoryUpdates }`。
- **规则:** 所有子资源使用同一会议访问检查；没有总结时 `summary` 为 `null`。

### PATCH /api/meetings/:meetingId/memory-updates/:updateId

- **输入:** `{ title?, content?, outcomeMetadata?: { owner?, dueAt?, executionStatus?: 'open' | 'done' | 'cancelled', resolution?, reviewedAt? } }`。
- **规则:** 仅 `pending` 候选允许编辑；校验负责人长度、时间格式和状态枚举；写 `candidate_edited` 事件。

### POST /api/meetings/:meetingId/memory-updates/:updateId/confirm

- **新增可选输入:** `{ relation?: { kind: 'continuation' | 'supplement' | 'revision' | 'replacement' | 'withdrawal' | 'unresolved' | 'needs_confirm', targetProjectMemoryId?: UUID } }`。
- **规则:** 关系语义到 `memory_relations.relation_type` 与旧记忆 status 的映射见 ADR-MEETING-03 的确定性映射表。凡写关系的语义（延续/补充/修订/替换/撤回）必须携带 `targetProjectMemoryId`，且目标必须属于同一项目并在调用者权限内；`replacement` 把旧记忆标为 `superseded`，`withdrawal` 标为 `archived`，均写 `memory_superseded` 事件。`unresolved/needs_confirm` 不写关系、不改旧记忆。
- **兼容:** 空 body 保持现有确认行为。

### PATCH /api/meetings/:meetingId/memory-updates/:updateId/execution

- **用途:** 关闭行动项闭环——修改**已确认**行动项的执行状态。这是唯一能把行动项标记为完成/取消的写路径。
- **输入:** `{ executionStatus: 'open' | 'done' | 'cancelled', resolution?, reviewedAt? }`。
- **规则:** 仅 `type = 'action_item'` 且候选 `status = 'confirmed'` 时可用；直接更新 `project_memories.metadata`（唯一事实源），不修改已冻结的候选 `outcome_metadata`；写 `candidate_edited` 事件记录状态迁移与操作人。
- **权限:** 与确认动作一致的会议/项目访问检查。

### GET /api/meetings/:meetingId/briefing

- **规则:** 只读、用户显式调用；返回会议目标、未完成行动、相关已确认项目记忆、待确认问题和最近需求变更。复用 keyword retrieval，保留其现有审计记录。

### GET /api/design-projects/:projectId/meeting-attention

- **响应:** `{ scheduledMeetings, pendingCandidates, overdueActions, incompleteActions, unresolvedRisks }`，每项都带详情跳转 ID 和原因。
- **规则:** 只计算活跃/可见项目资料；不写数据库、不创建通知。

## 数据模型

### migration 036: `036_meeting_decision_loop.sql`

```sql
ALTER TABLE meeting_goals
  ADD COLUMN IF NOT EXISTS preset_key VARCHAR(60),
  ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS duration_minutes INTEGER
    CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 15 AND 480);

ALTER TABLE meeting_memory_update_candidates
  ADD COLUMN IF NOT EXISTS outcome_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_meeting_goals_project_schedule
  ON meeting_goals(project_id, scheduled_at DESC);

-- 逾期/未完成行动的唯一读取源是 project_memories.metadata（确认后的正式记忆），
-- 候选表 outcome_metadata 仅作确认前编辑与历史快照，不参与注意事项计算。
CREATE INDEX IF NOT EXISTS idx_project_memories_action_due
  ON project_memories ((metadata->>'dueAt'))
  WHERE status = 'active' AND type = 'action_item';
```

> `memory_events.event_type` 已在 023 迁移中包含 `candidate_edited` 与 `memory_superseded`，本方案**无需变更该 CHECK 约束**；`project_memories.status` 的 `superseded/archived` 也已在约束内，撤回/替换无需新增 status 值。

正式记忆的相同字段放在已有 `project_memories.metadata`，不新增重复列。`outcome_metadata` 的 JSON schema 由后端 Zod 校验，禁止前端写入任意对象。

## 安全与性能

- 延续既有会议访问控制：管理员/负责人全量访问，设计师仅访问自己创建或被分配需求的会议。
- 所有新 body/query 使用 Zod；UUID、枚举、时间、文本长度和项目归属必须校验。
- 关系目标必须属于当前项目，防止跨项目记忆关联和信息泄露。
- `meeting_goals.project_id`、`meeting_memory_update_candidates.project_id` 均为弱类型 `VARCHAR(120)`，与 `design_projects.id`（UUID）无数据库外键。项目归属与角色权限校验必须在应用层显式执行，不能依赖 DB 约束兜底。
- 会议快照对 transcript 分页；每类关联集合设置上限，避免大会议打开时全量加载。
- 注意事项端点只查询已确认项目记忆和当前项目候选，并使用 `(project_id, status, created_at)` 及新增日期索引。
- LLM 比较失败、记忆检索失败时降级为不提供比较建议，不能阻断用户编辑、确认、总结或查看历史。

## 测试与部署

### 自动化测试

- 扩展 `check-meeting-api.ts`: 快照回填、预设复制、候选编辑、确认后 metadata 投影、跨会议替代、越权与无总结场景。
- 扩展 `check-meetings.ts`: 预设纯函数、注意事项规则、关系语义映射和状态 reducer 去重。
- 扩展 `check-design-project-memories.ts`: 只读注意事项、旧记忆 superseded、关系与审计事件。
- 保留并回归 `check-meeting-llm-semantic-extractor.ts`、`check-meeting-asr-api.ts` 与实时 WebSocket 检查，保证本方案不改变 partial/final 语义。

### 验证命令

```bash
cd backend && npm run test:meetings
cd backend && npm run test:meeting-api
cd backend && npm run test:meeting-llm-semantic-extractor
cd backend && npm run test:design-project-memories
cd backend && npm run build
cd frontend && npm run build
git diff --check
```

### 手工验收

1. 以设计师身份创建预设会议，刷新并重新进入，验证历史完整回放。
2. 生成总结，编辑候选行动项后确认，验证项目记忆、来源和项目注意事项一致。
3. 创建第二场会议并确认替代关系，验证旧记忆变为已替代且可追溯。
4. 以无权限账号访问所有新增会议/项目端点，验证返回 403 或不会泄露跨项目数据。

### 发布与回滚

- 先部署 migration 036，再部署后端，再部署前端；旧客户端不传新字段仍可工作。
- 回滚应用时保留新增列和数据；后端忽略未知列即可。禁止在回滚中删除已写入的 metadata 或关系。
- 该方案不依赖新的 API key、第三方服务、MCP server 或 CLI。
