# DesignOS 记忆系统分层治理 TODO

> 日期：2026-06-21  
> 对应方案：`doc/2026-06-21-DesignOS记忆系统分层治理优化方案.md`  
> 执行原则：小步提交、保持现有表可用、DesignOS 数据库继续作为唯一事实源。

## P0：边界确认与回归基线

- [x] 梳理当前工具结果候选生成链路，确认四个工具和 Oxygen 后续都只生成候选，不直接写正式记忆。
- [x] 梳理当前 chat 调用链路，确认哪里可以挂载 chat 记忆抽取。
- [x] 梳理当前 `MemoryRetriever` 调用点：chat、工具、会议。
- [x] 补充当前记忆系统状态文档，明确“候选记忆”和“chat 自动记忆”的边界。
- [x] 建立回归样例：工具报告、chat 用户偏好、chat 项目事实、AI 推断结论、团队记忆引用。

## P1：数据库与数据模型

- [x] 新增 `memory_source_events` 迁移。
- [x] 新增 `chat_session_memories` 迁移。
- [x] 给 `user_memories` 增加 `source_kind`、`source_event_id`、`confidence`、`status`、`valid_from`、`valid_until`、`superseded_by`、`metadata`。
- [x] 给 `project_memories` 增加同一组元数据字段。
- [x] 给 `team_memories` 增加同一组元数据字段。
- [x] 为旧数据回填默认 `status = active`。
- [x] 增加必要索引：`source_event_id`、`status`、`project_id/status`、`user_id/status`、`team_id/status`。
- [x] 编写迁移回滚说明，确保可恢复。

## P2：后端服务抽象

- [x] 新增 `MemorySourceService`，统一记录 chat、工具、会议、Oxygen、文档来源事件。
- [x] 新增 `ChatMemoryExtractor`，从 chat 中抽取短期摘要、个人偏好、项目事实、风险、决策。
- [x] 新增简版 chat 记忆策略服务，集中判断 `short_term / personal / project / candidate / ignore`。
- [x] 新增正式记忆写入服务，封装 `user_memories`、`project_memories`、`team_memories` 写入。
- [x] 增加去重逻辑，避免 chat 连续对话重复写入同一条记忆。
- [x] 增加记忆状态更新接口：归档、恢复、废弃、替代。
- [x] 增加 `memory_events` 事件写入：自动写入、归档、恢复、替代。

## P3：Chat 记忆链路

- [x] 在 chat 请求结束后触发 `ChatMemoryExtractor`。
- [x] 将会话摘要写入 `chat_session_memories`。
- [x] 将用户明确偏好自动写入 `user_memories`。
- [x] 将用户明确项目事实自动写入 `project_memories`。
- [x] 将 AI 推断的高影响结论转为候选或仅短期使用。
- [x] 给自动写入记忆标注来源 chat、置信度和创建事件。
- [x] 前端 chat 中展示“已自动记忆”的轻量提示，避免打断用户。
- [x] 支持用户从提示中撤销刚写入的记忆。

## P4：候选记忆治理增强

- [x] 明确工具完整报告候选的数据结构，保留来源工具运行和完整结果页链接。
- [-] Oxygen 查询结果接入候选记忆时标记 `source_kind = oxygen`。
  - 备注：数据库、来源事件和记忆筛选已支持 `oxygen`；实际候选写入随 Oxygen 工具 adapter 接入。
- [x] 被忽略候选在管理页保留可见状态。
- [x] 增加“恢复为待确认”接口和 UI 操作。
- [x] 候选详情页展示完整来源证据，而不是只展示摘要。
- [x] 候选确认时支持选择个人/项目目标，并写入来源事件。
- [x] 候选确认后自动建立 `derived_from` 关系。

## P5：检索与上下文注入

- [x] 升级 `MemoryRetriever` 支持短期会话记忆。
- [x] 升级 `MemoryRetriever` 支持团队记忆。
- [x] 检索时默认过滤非 `active` 记忆。
- [x] 检索结果按作用域分组：短期、项目、个人、团队、来源报告。
- [x] 上下文组装时优先项目决策和风险，其次个人偏好和团队规范。
- [x] AI 响应中记录实际引用的记忆到 `memory_usage_logs`。
- [x] 工具运行前注入相关项目记忆、用户偏好和团队记忆。
- [x] 会议助手按议题检索项目记忆、团队记忆和短期上下文。

## P6：前端记忆管理页

- [x] 将记忆管理页拆成 Tab：候选确认、个人记忆、项目记忆、团队记忆、时间线、已忽略/已归档。
- [x] 每条记忆展示作用域、来源、状态、确认人、最近引用时间。
- [x] 增加记忆详情抽屉或详情页。
- [x] 详情页展示来源证据、关联工具/会议/chat、引用记录、关系和操作。
- [x] 增加归档、恢复、废弃、替代入口。
- [x] 增加“提升团队候选”的状态反馈，避免用户不知道是否已提交。
- [x] 优化大列表阅读体验：筛选、搜索、类型过滤、状态过滤。

## P7：时间线与关系图谱

- [x] 项目记忆时间线展示候选创建、确认、引用、替代、归档、团队提升。
- [x] 记忆详情页展示 `memory_relations`。
- [x] 支持手动建立 `supports / contradicts / updates / replaces` 关系。
- [x] 工具结果页展示它生成了哪些候选和正式记忆。
- [x] 会议详情页展示它生成或引用了哪些记忆。
- [x] 项目复盘使用时间线生成“项目认知演化”摘要。

## P8：外部 Agent Memory Adapter 预留

- [x] 定义 `MemoryProvider` 接口：`extract`、`retrieve`、`rank`、`summarize`、`detectConflicts`。
- [x] 实现默认 `PostgresMemoryProvider`。
- [x] 将外部 provider 配置设计为可关闭，默认关闭。
- [x] 评估 pgvector 或现有 embedding 存储方案。
- [x] 评估 Mem0 对个人偏好聚类的收益和隐私风险。
- [x] 评估 Zep 对时间线和事实演化的收益和数据同步成本。
- [x] 形成外部 adapter 接入 ADR，明确外部系统不能成为事实源。

## P9：权限、安全与合规

- [x] 个人记忆只能本人和 admin 查看，项目上下文只能使用当前用户有权访问的个人记忆。
- [x] 项目记忆遵循项目权限。
- [x] 团队记忆只在团队成员或项目授权范围内检索。
- [-] Oxygen 来源记忆标记敏感来源，避免无权限扩散。
  - 备注：`memory_source_events.source_kind = oxygen` 已预留；敏感级别需随 Oxygen 数据接入定义权限字段。
- [x] 自动写入记忆必须可撤销、可归档。
- [x] 所有正式记忆写入和状态变更都写审计事件。

## P10：测试与验收

- [x] API 测试：chat 用户偏好自动写入个人记忆。
- [x] API 测试：chat 项目事实自动写入项目记忆。
- [x] API 测试：AI 推断结论不会直接写正式记忆。
- [x] API 测试：工具报告只生成候选。
- [x] API 测试：被忽略候选可恢复。
- [x] API 测试：团队记忆参与检索。
- [x] API 测试：非 active 记忆不参与默认检索。
- [x] UI 冒烟：记忆管理页 Tab 可用。
- [x] UI 冒烟：记忆详情可查看来源和引用记录。
- [x] UI 冒烟：chat 自动记忆提示可撤销。
- [x] 构建验证：`cd backend && npm run build`。
- [x] 构建验证：`cd frontend && npm run build`。

## 推荐执行顺序

1. P0：先锁定边界和回归样例。
2. P1：补数据模型，但保持兼容。
3. P2：抽后端服务，避免规则散在 route 里。
4. P3：接入 chat 自动记忆。
5. P5：让短期、个人、项目、团队记忆都进入检索。
6. P4：强化候选治理和恢复机制。
7. P6：优化记忆管理页。
8. P7：做时间线和关系图谱体验。
9. P8：最后再评估外部 agent memory。
10. P9/P10：贯穿每个阶段做权限和测试。

## 第一轮建议开发切片

第一轮只做最小闭环，避免过度设计：

- [x] 新增 `memory_source_events` 和 `chat_session_memories`。
- [x] 实现 `MemorySourceService`。
- [x] 实现简版 chat 记忆策略服务。
- [x] `MemoryRetriever` 加入团队记忆。
- [x] chat 后置抽取只支持两类：用户偏好、项目事实。
- [x] 记忆管理页增加“已忽略/已归档”入口和恢复候选。
- [x] 补对应 API 测试。
- [x] 补前端冒烟。
