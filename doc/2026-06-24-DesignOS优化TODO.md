# DesignOS 优化 TODO

> 日期:2026-06-24
> 配套方案:`doc/2026-06-24-DesignOS优化方案.md`
> 约定:每项独立可验收,小步提交;不与 M4 等高风险项并行做其他重构。
> 优先级:P0 阻断生产化 / P1 重要 / P2 体验或长期收益。

---

## 短期:止血与收口

### S1. AI Job 持久化(P0,无依赖)

- [ ] 设计 `ai_jobs` 表(id / type / status / input / result / error / owner_id / 时间戳 / expires_at)
- [ ] 编写 `migrations/029_ai_jobs.sql`
- [ ] `aiJobService.enqueueAiJob` 改为先 INSERT 再 setImmediate 执行(对齐 `executeToolRunInBackground`)
- [ ] 完成/失败回写 status / result / error
- [ ] `GET /api/requirements/ai-jobs/:jobId` 改为查表,保留 owner/admin 鉴权
- [ ] 新增 `scripts/check-ai-jobs.ts`:enqueue→running→succeeded、失败回写、鉴权 403
- [ ] 把 `test:ai-jobs` 加入 `npm test`(若 DB-free 可行)
- [ ] 验收:重启后旧 jobId 仍可查到终态

### S2. 收口 IA 双中心(P1,无依赖,纯前端)

- [ ] 左栏改六入口:工作台 / 项目 / 工具 / 记忆 / 团队 / 系统(按角色显隐)
- [ ] `/projects` 收敛为项目列表 + 全局待办,移除"作战室"主流程职责
- [ ] 项目主流程统一到 `/projects/:id` tab:总览 / 对话 / 工具运行 / 记忆 / 资料 / 复盘
- [ ] 右侧栏降级为 Inspector(当前对象摘要 + 当前上下文),移除功能主入口
- [ ] 小步重构 `DesignProjects.tsx` / `DesignProjectWorkspace.tsx`(避免一次性大改)
- [ ] 验收:项目主流程仅一个承载页;六入口角色显隐正确

### S3. 隐藏技术命令(P2,无依赖)✅

调查结论:title 基础设施已端到端存在(`toolRegistry` 工具均有人类可读 `title`;`createToolRun` 落库时写入 `tool.title`;前端 `getToolDisplayName` 已做 command→label→title 回退)。真正的裸命令泄漏只在后端 SQL 的 description 末位回退 `tr.command`。

- [x] `designProjects.ts` agent-activity SQL(473 行、653 行)description 末位回退由 `tr.command` 改为 `tr.title`
- [x] 保留 `metadata.command`(660 行)与 `source_command`(834/878/894 行)作为技术参照,不在展示位露出
- [x] `check-agent-activity.ts` 新增「裸命令非露出」场景:summary/text/error 全空时,agent-activity 与项目详情 timeline 的 description 均回退到 title,且 `$research.persona` 仅存于 metadata
- [x] 验收:全链路无 description 位裸 `$` 命令;前端 `ProjectToolRunResult` 的「命令」chip 为带标签的技术参照,保持不变

---

## 中期:AI 质量与范式收口

### M1. 向量 / 混合检索(P0,对应记忆/文档质量)⏸ 暂缓

> 2026-06-25 决定:涉及外部依赖(pgvector 扩展安装影响共享 DB 环境、embedding API 调用与记忆内容外发成本),需环境与成本决策后再启动。先做无外部依赖的 M2。
> 注:`memory_embeddings` 表已存在但为 `embedding REAL[]`(非 pgvector 类型),且无任何 embedding 生成/使用代码,启动时需先确认列类型与扩展。

- [ ] PostgreSQL 安装 `pgvector` 扩展(确认部署环境权限)
- [ ] `memory_embeddings` / `document_chunks` 增 `embedding` 列 + 索引(沿用现表,不新增向量库)
- [ ] 新增 `services/embeddingService.ts`:OpenAI 兼容 embeddings + 本地缓存 + 失败降级
- [ ] 写入路径:记忆确认入库、文档分块索引时异步生成 embedding(失败可补偿)
- [ ] `memoryRetriever.retrieveMemories` 改为 向量 topK ∪ 关键词,复用 `memoryEngine.score()` 融合
- [ ] `searchDocumentChunks` 同样改为 hybrid,保留 ILIKE 为 fallback
- [ ] 扩展 `check-memory-layered-governance.ts` / `check-document-knowledge.ts` 覆盖语义召回与降级
- [ ] 验收:近义查询召回关键词不中的记忆;embedding 服务挂掉自动退化不报错

### M2. 统一来源追踪 Source/Citation(P0)✅ 后端全产物经路完成,仅余前端展示

后端基盤与四类产物经路(分析报告 / 会议总结 / 复盘 / 竞品·资产推荐)已全部落地并测试通过(`test:sources` 10 组场景)。仅余「前端产物详情页展示引用」一项,待前端改造约束放开后做。

- [x] `migrations/030_sources_citations.sql`:`sources` + `artifact_sources` 两表(init.sql 同步)
- [x] 新增 `services/sourceService.ts`:registerSource(冪等 upsert)、linkArtifactSource、getArtifactSources、recordAnalysisReportSourcesBestEffort
- [x] 接入分析报告产出(`requirementService.generateRequirementAnalysis`)写 `artifact_sources`,可溯源到需求/PRD/需求定义
- [x] 来源不可用时显式标注 `pending`/`no_source`,无 sourceId 却要求 cited 报 400(禁止伪造引用)
- [x] 与 `project_sources` 用 external_source/external_id 对齐
- [x] `GET /requirements/:id/sources` 暴露引用查询(API 先行)
- [x] 新增 `scripts/check-sources.ts` + `test:sources`(冪等/cited/pending/防伪造/实接入/对齐)
- [x] 接入会议总结(`meetingService.createSummary`)— `recordMeetingSummarySourcesBestEffort`:总结结论的 `sourceEventIds` → 登记 `semantic_events` 为 source(`source_type=meeting`/`externalSource=semantic_event`)并 cited(quote=事件 summary);无事件落 pending 不伪造;test:sources 加 8a 单元/8b 去重/8c pending 三场景
- [x] 接入复盘结论(`project_retrospective_candidates`)— `recordRetrospectiveSourcesBestEffort`:复盘的 decisions/risks/reusable 项目记忆登记为 source(`source_type=memory`/`externalSource=project_memory`)并 cited;去重同一记忆;无记忆落 pending 不伪造;接入点 `designProjects.ts` retrospectives 路由(INSERT 后 best-effort);test:sources 加 9a 单元+去重/9b pending
- [x] 接入竞品推荐 / 资产推荐引用 — `recordRecommendationSourcesBestEffort`:竞品(`source_type=competitor`/`externalSource=competitor_reference`/`competitor_recommendation`)与资产(`source_type=design_asset`/`externalSource=design_asset`/`design_asset_recommendation`)分组各自 cited;某类为空该类独立落 pending;接入点 `requirementService.generateRequirementFullCycleDocument`(UPDATE 后 best-effort);test:sources 加 10a 单元/10b 分组独立 pending
- [ ] 前端产物详情页展示引用(来源 + quote + reason)— 待前端约束放开后做

### M3. 人审 Inbox / 确认中心(P1,与 M2 同期)✅ 后端只读聚合基盤完成

决策修正:**不新建 `review_items` 表**。四张候选表(`tool_memory_candidates` /
`meeting_memory_update_candidates` / `team_memory_candidates` /
`project_retrospective_candidates`)字段同构,Inbox 改为对它们做**只读 UNION 聚合**,
候选表仍是唯一事实源。这样避免双写/一致性问题,也符合"候选表仍为事实源"约束。
确认/拒绝**不在 Inbox 重写**,而是在聚合结果里附 `actions` 字段,分发回各候选表已有
的 confirm/reject 端点。

- [x] ~~`migrations/032_review_items.sql`~~ 改为只读聚合,无需新表(决策修正)
- [x] 新增 `services/reviewInboxService.ts`(UNION 聚合四类候选为统一 `ReviewItem` + summary)
- [x] 新增 `routes/reviewItems.ts`:`GET /api/review-items`(status / itemType / projectId / 分页),挂载到 `app.ts`
- [x] 聚合工具/会议/团队/复盘四类候选(候选表仍为事实源)
- [x] 确认/拒绝回写仍走各候选表已有端点(`actions.confirm`/`actions.reject` 字段指向),不改候选治理逻辑
- [x] 可见性:项目级候选对有项目管理权限角色可见;个人级工具候选仅 `created_by` 本人可见(与项目详情端点一致)
- [x] 新增 `scripts/check-review-items.ts` + `test:review-items`(8 场景:四类聚合/itemType 过滤/status=all/summary 计数/项目隔离/个人候选仅本人/requester 空/401)
- [ ] snooze 暂缓:只读聚合无法持久化 snooze,需要时再加最小状态列,不为此引入新表
- [ ] 前端:工作台首页 + 右侧 Inspector 暴露"待我确认"— 待前端约束放开后做
- [x] 验收:四类候选一处可查;`actions` 与候选表已有端点一致;状态/可见性过滤正确

### M4. 完成 design_project 中心化(P2,单独排期,高风险)

> 详细方案见 `doc/2026-06-29-M4-design-project-centralization-plan.md`

**Phase 0: 可选关联(已完成 2026-06-29)**
- [x] `createRequirement` 接受可选 `designProjectId`,存在性校验后写入 `design_project_id`
- [x] `GET /requirements` 支持 `?projectId=` 过滤
- [x] 前端提需表单增「所属项目」选择器(可选,allowClear)
- [x] requester 角色可访问 `GET /design-projects`(仅 active 列表)
- [x] `check-api.ts` 新增 6 组 M4 Phase 0 场景并通过
- [x] 验收:带/不带 projectId 创建均正常;非法 projectId 400;过滤正确

**Phase 1: 孤儿归集 + NOT NULL + ON DELETE RESTRICT(已完成 2026-06-29)**
- [x] `migrations/031_m4_default_project.sql`:创建默认项目 → 全量归集(含软删除) → FK 改 RESTRICT → NOT NULL
- [x] `init.sql` 同步更新列定义
- [x] `createRequirement` designProjectId 改必填,缺失返回 400
- [x] 前端提需表单「所属项目」改必填(带 required 校验)
- [x] 解绑接口 `DELETE /:id/requirements/:rid` 改为移动到默认项目(不再置 NULL)
- [x] `check-api.ts` 覆盖:必填 400、解绑移到默认项目、不存在项目 400
- [x] 验收:全表无 NULL;NOT NULL 约束生效;解绑不违反约束

**Phase 2: stakeholder 用户映射 + 权限扩展(已完成 2026-06-29)**
- [x] `migrations/032_m4_stakeholder_user_link.sql`:加 `linked_user_id` 列 + 索引
- [x] `utils/access.ts`:新增 `getUserStakeholderProjectIds` helper;`canAccessRequirementRow` / `getRequirementForAccess` 支持 originator 判定
- [x] `requirementWorkflow.ts`:新增 `isRequirementOriginator` 纯函数;所有守卫函数(canDelete/canStartClarify/canWorkOnDocs/canManageAssignment/canGenerateAnalysis/canGenerateFullCycle)+ violation 函数 + capabilities 全部接受 `userStakeholderProjectIds`
- [x] `requirementService.ts`:deleteRequirement/updateStatus/generateAnalysis/generateFullCycle/assignRequirement 签名扩展 stakeholderProjectIds
- [x] `routes/requirements.ts`:列表 WHERE 条件扩展(requester + designer 角色均支持 stakeholder 项目);详情页 capabilities 传入 stakeholder 项目
- [x] `check-api.ts`:stakeholder 代理权限测试(linked user 能列表/详情/拥有 canDelete+canStartClarify)
- [x] 验收:原 requester 行为不变;linked stakeholder 登录后能看到+操作所属项目需求;capabilities 正确

**Phase 1–3: 待排期**
- [x] Phase 1: 孤儿迁移 + NOT NULL + ON DELETE RESTRICT ✅ 2026-06-29
- [x] Phase 2: linked_user_id + 权限重构 ✅ 2026-06-29
- [x] Phase 3: originator_stakeholder_id ✅ 2026-06-29
- [x] 验收:无孤儿需求;权限与画像正确;代提需求显示 stakeholder 名称

---

## 长期:可扩展性与自动化

### L1. 连接器服务化(P1,对应部署解耦)

- [ ] 抽象 `services/connectorGateway.ts` 接口(search / kb / comment 等)
- [ ] `oxygenConnector` / `joyspaceConnector` 改为 Gateway 的 execFile 实现
- [ ] 增 HTTP 实现 + config 模式开关(local / http)
- [ ] (跨系统)把 CLI 能力包成 sidecar/HTTP 服务
- [ ] 验收:本地模式行为不变;HTTP 模式可在无本机 CLI 容器运行

### L2. 测试框架化(P1,可渐进)

- [ ] backend 引入 vitest 配置
- [ ] 优先迁移领域纯函数:meeting domain / memory scoring / workflow transition matrix
- [ ] 逐步覆盖 service 层
- [ ] 建立覆盖率基线并接 CI
- [ ] 保留 `check-*.ts` 作为 E2E 冒烟过渡
- [ ] 验收:纯函数模块有可度量覆盖率;CI 跑 vitest 绿

### L3. 谨慎引入轻量编排(P2,严格依赖 M2 + M3)

- [ ] 前置确认:来源追踪 + 人审 Inbox + 记忆闭环已稳固
- [ ] 用原生 TS 实现事件触发的工具链状态机(不引入 LangGraph/CrewAI/PI)
- [ ] 链路:事件 → 工具链 → 候选 → 人审,全程可审计 + 可干预
- [ ] 验收:编排失败不影响主流程;每步可人工介入

---

## 依赖关系

```text
S1 / S2 / S3   并行,立即可做
M1             独立,提升检索质量
M2 + M3        成对,构成"AI 可信"地基
M4             单独排期,不与其他重构并行
L1 / L2        独立,长期收益
L3             必须在 M2 + M3 之后
```

---

## 后续落地补记:会议决策闭环(2026-07)

> 方案包:`helloagents/history/2026-07/202607191137_meeting-decision-loop/`(why/how/task)。
> 本节仅记录与上文「会议总结来源 / 记忆治理 / 项目工作台」相关的完成状态,细节以方案包与 `JOYCODE.md` Meeting Model 为准。

- [x] 会议总结来源:历史会议可完整回放(`GET /api/meetings/:id/workspace` 一次聚合读取目标/转写/状态/建议/总结/候选;分页转写)。
- [x] 记忆治理:候选可编辑(`PATCH .../memory-updates/:id`,仅 `pending`),确认时 `outcome_metadata` 投影到 `project_memories.metadata` 作为执行状态唯一事实源;行动闭环经 `PATCH .../execution` 关闭。
- [x] 记忆治理:跨会议关系由用户确认,七语义确定性映射到 `memory_relations` + `project_memories.status`(见 `domain/meetingRelationMapping.ts`);替代/撤回写审计,可回溯。
- [x] 项目工作台:只读注意事项(`GET /api/design-projects/:id/meeting-attention`)与闭环统计(`.../meeting-metrics`),不新增 scheduler / 通知。
- [x] 固定会议预设(五类,代码常量)+ 计划时间 / 时长;`preset_key` 仅用于展示与统计。
- [ ] 桌面双路 ASR 真机验收(戴耳机验证「我的声音」/「对方声音」)—— 归属独立桌面专项 `doc/2026-06-04-meeting-copilot桌面可靠音频剩余任务TODO.md` P7,需硬件人工验收,不在本闭环代码范围。
