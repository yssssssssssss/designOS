# 任务清单: 会议决策闭环

目录: `helloagents/plan/202607191137_meeting-decision-loop/`

> 每个阶段可单独合并、发布和回滚。完成某一阶段不依赖后续阶段才可使用。
>
> 例外:阶段三、五依赖阶段二迁移 036 引入的 `outcome_metadata` 列与 `project_memories` 行动截止索引。阶段二必须先于阶段三/五发布,或将行动相关列拆为阶段三独立迁移。

## 1. 阶段一: 历史会议工作台

- [ ] 1.1 在 `backend/src/modules/meetings/application/meetingService.ts` 新增 `getWorkspaceSnapshot`，在一次会议权限检查后读取目标、分页转写、语义事件、状态、建议、最新总结和候选记忆，验证 why.md#需求-历史会议可完整回放-场景-设计师重新打开已总结会议。
- [ ] 1.2 在 `backend/src/modules/meetings/transport/meetingRoutes.ts` 增加 `GET /:meetingId/workspace` 及分页 query Zod schema，验证 why.md#需求-历史会议可完整回放-场景-设计师重新打开已总结会议，依赖任务 1.1。
- [ ] 1.3 在 `frontend/src/features/meeting-copilot/api.ts` 和 `types.ts` 增加工作台快照 DTO/client，验证 why.md#需求-历史会议可完整回放-场景-设计师重新打开已总结会议，依赖任务 1.2。
- [ ] 1.4 在 `frontend/src/features/meeting-copilot/hooks/useMeetingCopilotSession.ts` 使用快照初始化及分页加载转写，并在切换 meetingId 时取消过期请求，验证 why.md#需求-历史会议可完整回放-场景-设计师重新打开已总结会议，依赖任务 1.3。
- [ ] 1.5 在 `backend/src/scripts/check-meeting-api.ts` 覆盖快照的有总结、无总结、分页、无权限四种场景，依赖任务 1.2。
- [ ] 1.6 执行 `cd backend && npm run test:meeting-api`、`cd backend && npm run build`、`cd frontend && npm run build`，确认历史回放阶段可独立发布。

## 2. 阶段二: 固定会议预设与计划时间

- [ ] 2.1 新建 `backend/src/modules/meetings/domain/meetingGoalPresets.ts`，定义五个只读预设及其目标、预期产出、约束、问题和成功标准，验证 why.md#需求-预设驱动的会议创建-场景-设计师创建方案评审会议。
- [ ] 2.2 新建 `database/migrations/036_meeting_decision_loop.sql`，为 `meeting_goals` 添加 `preset_key`、`scheduled_at`、`duration_minutes` 和计划时间索引；为会议候选添加 `outcome_metadata` 与行动截止时间索引，依赖任务 2.1。
- [ ] 2.3 在 `backend/src/modules/meetings/transport/meetingRoutes.ts` 和 `application/meetingService.ts` 增加预设列表接口，并扩展创建目标的输入验证和持久化，验证 why.md#需求-预设驱动的会议创建-场景-设计师创建方案评审会议，依赖任务 2.2。
- [ ] 2.4 在 `frontend/src/features/meeting-copilot/api.ts`、`types.ts`、`frontend/src/pages/Meetings.tsx` 中展示预设选择、可编辑预填目标、计划时间和时长，验证 why.md#需求-预设驱动的会议创建-场景-设计师创建方案评审会议，依赖任务 2.3。
- [ ] 2.5 在 `backend/src/scripts/check-meetings.ts` 与 `check-meeting-api.ts` 覆盖预设冻结、非法 key、时间范围和旧自定义创建请求兼容性，依赖任务 2.3。
- [ ] 2.6 执行 migration 后运行 `cd backend && npm run test:meetings && npm run test:meeting-api && npm run build` 与 `cd frontend && npm run build`。

## 3. 阶段三: 会议结果编辑、确认与项目注意事项

- [ ] 3.1 在 `backend/src/modules/meetings/application/meetingService.ts` 定义 outcome metadata Zod schema，并实现候选行动/决策/风险的受限编辑和 `candidate_edited` 审计，验证 why.md#需求-行动项和决策闭环-场景-用户确认带负责人和截止时间的行动项。
- [ ] 3.2 在 `backend/src/modules/meetings/transport/meetingRoutes.ts` 增加候选编辑 `PATCH`，并扩展确认接口以复制 outcome metadata 到 `project_memories.metadata`，验证 why.md#需求-行动项和决策闭环-场景-用户确认带负责人和截止时间的行动项，依赖任务 3.1。
- [ ] 3.3 在 `frontend/src/features/meeting-copilot/components/MeetingCopilotWorkspace.tsx` 及相关类型/API 中增加候选编辑和已确认结果状态展示；正式项目记忆仍通过既有确认操作写入，依赖任务 3.2。
- [ ] 3.4 在 `backend/src/modules/meetings/application/meetingService.ts` 与 `transport/meetingRoutes.ts` 增加 `PATCH /:meetingId/memory-updates/:updateId/execution`,仅对 `type='action_item'` 且已确认候选生效,直接更新 `project_memories.metadata` 的执行状态(唯一事实源),不改已冻结的候选 `outcome_metadata`,并写 `candidate_edited` 审计,验证 why.md#需求-行动项和决策闭环-场景-用户确认带负责人和截止时间的行动项,依赖任务 3.2。
- [ ] 3.5 在 `backend/src/routes/designProjects.ts` 增加 `GET /:id/meeting-attention`,只读计算计划会议、待确认候选、逾期/缺字段行动项和未处理风险;逾期/未完成一律以 `project_memories.metadata` 为准,不读候选 `outcome_metadata`,验证 why.md#需求-低干扰的项目注意事项-场景-负责人打开项目工作台。
- [ ] 3.6 在 `frontend/src/features/meeting-copilot/components/MeetingCopilotWorkspace.tsx` 增加已确认行动项的执行状态切换(完成/取消)入口,调用 3.4 写路径,依赖任务 3.4。
- [ ] 3.7 在 `frontend/src/pages/DesignProjectWorkspace.tsx` 接入注意事项卡片和跳转入口,不发送外部通知,依赖任务 3.5。
- [ ] 3.8 在 `backend/src/scripts/check-meeting-api.ts` 和 `check-design-project-memories.ts` 覆盖候选编辑审计、确认 metadata 投影、确认后执行状态改写、注意事项可见性与逾期计算,依赖任务 3.2、3.4、3.5。
- [ ] 3.9 执行 `cd backend && npm run test:meeting-api && npm run test:design-project-memories && npm run build` 与 `cd frontend && npm run build`。

## 4. 阶段四: 会前简报与跨会议结论演化

- [ ] 4.1 在 `backend/src/modules/meetings/application/meetingService.ts` 实现用户显式调用的会前简报，基于会议目标、已确认项目记忆、未完成行动、未解决问题和需求变更返回只读 DTO，验证 why.md#需求-低干扰的项目注意事项-场景-负责人打开项目工作台。
- [ ] 4.2 在 `backend/src/modules/meetings/domain/` 新建纯函数,按 how.md ADR-MEETING-03 的确定性映射表将 UI 七种关系语义映射到既有 `memory_relations` 类型与 `project_memories.status`(replacement→replaces+superseded、withdrawal→contradicts+archived、continuation/supplement→supports、revision→updates、unresolved/needs_confirm→无关系);不得依据字符串相似度自动修改数据,验证 why.md#需求-跨会议结论演化-场景-新会议确认的决策替代旧决策。
- [ ] 4.3 在 `meetingService.confirmMemoryUpdate` 和会议路由中加入用户选择的关系目标校验、`memory_relations` 写入、旧记忆 supersede 与 `memory_superseded` 审计，依赖任务 4.2。
- [ ] 4.4 在 `frontend/src/features/meeting-copilot/components/MeetingCopilotWorkspace.tsx` 增加会前简报入口和确认前的关系选择器；没有可信建议时只允许“无关系”确认，依赖任务 4.1、4.3。
- [ ] 4.5 在 `backend/src/scripts/check-meetings.ts`、`check-meeting-api.ts`、`check-design-project-memories.ts` 覆盖七种语义、跨项目拒绝、替代可回溯和 LLM/检索失败降级，依赖任务 4.3。
- [ ] 4.6 执行 `cd backend && npm run test:meetings && npm run test:meeting-api && npm run test:design-project-memories && npm run build` 与 `cd frontend && npm run build`。

## 5. 阶段五: 闭环指标与发布验收

- [ ] 5.1 在 `backend/src/routes/designProjects.ts` 增加项目会议闭环只读汇总：预设使用、待确认候选、已确认行动、负责人/截止时间完整率、逾期行动、已替代决策；不采集原始音频或新增行为跟踪。
- [ ] 5.2 在项目概览中以紧凑统计与可跳转清单展示汇总，避免新增独立仪表盘，验证 why.md#需求-低干扰的项目注意事项-场景-负责人打开项目工作台。
- [ ] 5.3 使用真实设计项目完成手工验收：预设创建、刷新回放、候选编辑确认、逾期提示、跨会议替代、无权限访问和 AI 降级。
- [ ] 5.4 执行完整回归：`cd backend && npm test`、`cd backend && npm run test:design-project-memories`、`cd backend && npm run test:meeting-realtime-async`、`cd backend && npm run test:meeting-realtime-ws`、`cd backend && npm run build`、`cd frontend && npm run build`、`git diff --check`。

## 6. 安全检查

- [ ] 6.1 验证所有新增请求都使用 Zod 限制 UUID、枚举、时间、文本长度和 JSON metadata schema。
- [ ] 6.2 验证会议、项目记忆和关系目标均经过项目归属与角色权限校验；设计师无法读取或替代其他项目的记忆。
- [ ] 6.3 验证 partial ASR 永不进入转写、建议或记忆；AI/检索失败不阻断人工操作；所有编辑、确认、拒绝、替代均写审计事件。

## 7. 文档更新

- [ ] 7.1 实施完成后更新 `JOYCODE.md` 的 Meeting Model、API Surface、数据模型和测试命令。
- [ ] 7.2 实施完成后更新 `doc/2026-06-24-DesignOS优化TODO.md` 中会议总结来源、记忆治理和项目工作台相关完成状态。
- [ ] 7.3 实施完成后将本方案包迁移至 `helloagents/history/2026-07/`，更新 `helloagents/history/index.md` 与知识库模块文档。
