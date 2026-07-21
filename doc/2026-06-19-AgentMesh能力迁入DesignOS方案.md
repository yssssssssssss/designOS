# AgentMesh 能力迁入 DesignOS 方案

> 日期：2026-06-19  
> 目标项目：DesignOS  
> 参考项目：ai-agentmesh  
> 结论：从 DesignOS 发起开发修改，ai-agentmesh 只作为能力参考源，不做整项目合并。

## 1. 总体判断

DesignOS 更适合作为“设计全生命周期管理平台”的主项目。

原因很简单：DesignOS 已经有设计需求、需求状态流、设计交付、Leader 审核、需求方验收、评论、变更、活动日志、竞品库、设计资产库、会议模块等主业务骨架。ai-agentmesh 的优势是 Agent 协作、来源追踪、分层记忆、Inbox、人审、风险、工具授权和外部连接器，但它不是设计流程产品。

因此不要把 DesignOS 改造成 ai-agentmesh，也不要把 ai-agentmesh 整体搬进 DesignOS。正确做法是：

```text
DesignOS 保持主产品与主数据模型
  +
迁入 ai-agentmesh 中可复用的能力机制
  =
AI 驱动、可追溯、可审核、可沉淀的设计全周期系统
```

## 2. 为什么从 DesignOS 发起修改

建议所有具体开发都在 DesignOS 项目中进行。

理由：

- DesignOS 已有 PostgreSQL schema、需求状态机、角色权限、前端页面和业务流程。
- DesignOS 已有会议模块，能承接会议记录、语义事件、决策、风险、里程碑、进度变更。
- DesignOS 的 CLAUDE.md 已明确“AI 输出不能直接作为事实源，必须用户确认”，这正好适合设计流程。
- ai-agentmesh 是 Python/FastAPI/SQLite 原型，直接迁项目会引入第二套技术栈和第二套数据模型。
- 从 ai-agentmesh 发起改造会导致目标产品和参考能力分离，后续开发上下文容易漂移。

工程上应按“重写机制，不搬实现”的原则处理：把 ai-agentmesh 的好设计翻译成 DesignOS 的 TypeScript、Express、PostgreSQL、React 实现。

## 3. 可迁入能力清单

### 3.1 Source / Citation 来源追踪

优先级：P0  
迁移方式：迁机制，重写实现。

ai-agentmesh 中所有文档、证据、记忆、回答都尽量带 Source。DesignOS 当前已有竞品库、设计资产、分析报告和全周期文档，但缺少统一的引用模型。

建议新增统一来源模型：

```text
sources
  id
  source_type
  title
  reference
  external_source
  external_id
  metadata
  created_at

artifact_sources
  id
  requirement_id
  artifact_type
  artifact_id
  source_id
  quote
  reason
  created_at
```

适用对象：

- AI 需求分析报告
- 全周期文档
- 竞品推荐
- 设计资产推荐
- 设计规范审核报告
- 会议总结
- 复盘结论
- 团队案例沉淀

验收标准：

- 每个 AI 生成的重要结论能追溯到来源。
- 来源不可用时必须明确标记为“无来源/待确认”，不能伪造引用。
- 设计师或 Leader 能看到“为什么推荐这个竞品/资产/案例”。

### 3.2 Inbox / 人工确认流

优先级：P0  
迁移方式：迁机制，重写为 DesignOS 的待办/确认中心。

ai-agentmesh 的 Inbox 支持 open、snoozed、resolved，并把 AI 生成 Brief 变成待确认项。DesignOS 现在有 notifications，但通知不是工作流确认。

建议新增：

```text
review_items
  id
  requirement_id
  item_type
  title
  summary
  status              -- open / snoozed / resolved / rejected
  scope
  assigned_to
  metadata
  snooze_until
  resolved_at
  created_by
  created_at
  updated_at
```

item_type 建议：

- `ai_strategy_review`
- `brief_confirmation`
- `risk_review`
- `source_policy_review`
- `design_spec_review`
- `memory_candidate_review`
- `launch_feedback_review`

适用场景：

- AI 生成策略建议后，必须用户确认。
- 设计规范审核命中问题后，进入待处理。
- 第三方素材、竞品截图、外部资料需要授权确认。
- 复盘结论进入团队案例库前，需要 Leader 或管理员确认。

验收标准：

- AI 不自动把结论写入团队知识。
- 高风险或高影响动作必须产生 review item。
- 所有确认动作写 activity_logs。

### 3.3 分层设计记忆

优先级：P0  
迁移方式：迁领域模型，重写存储和 API。

ai-agentmesh 有短期、中期、长期三层记忆，以及团队候选和团队接受状态。DesignOS 的目标是数据飞轮，这块必须有。

建议新增：

```text
design_memories
  id
  requirement_id
  user_id
  layer               -- short_term / project / archive / team
  memory_type
  title
  summary
  status              -- draft / proposed / accepted / disputed / deprecated / expired
  scope               -- private / requirement / team_candidate / team_accepted
  source_kind
  metadata
  created_at
  updated_at
```

memory_type 建议：

- `requirement_background`
- `business_goal`
- `user_insight`
- `competitor_insight`
- `design_strategy`
- `meeting_summary`
- `decision`
- `risk`
- `design_review`
- `launch_metric`
- `retrospective`
- `pattern`

分层定义：

- short_term：设计师/需求方当天或单次工作流的上下文。
- project：某个需求或项目执行中的阶段性记忆。
- archive：项目完成后的复盘归档。
- team：经过确认后的团队可复用案例、模式、经验。

验收标准：

- 会议总结、变更、设计退回、上线数据都能进入项目记忆。
- 项目完成后能生成归档记忆。
- 团队级记忆必须经过确认，不允许 AI 直接写入。

### 3.4 风险审核规则

优先级：P0  
迁移方式：迁规则模型和默认信号，重写服务。

ai-agentmesh 有四类风险信号：

- prompt injection
- high risk tool call
- source policy
- human approval

迁入 DesignOS 后建议新增：

```text
risk_policy_rules
  id
  rule_id
  category
  signal
  message
  decision            -- allow / needs_review / block
  enabled
  created_at
  updated_at

risk_assessments
  id
  requirement_id
  target_type
  target_id
  decision
  findings
  created_by
  created_at
```

适用场景：

- 外部竞品资料进入 AI 分析前。
- 竞品截图、第三方素材进入设计方案前。
- AI 生成规范审核报告前。
- 批量同步、批量下载、自动写入团队知识前。

验收标准：

- 命中风险信号时产生 review item。
- prompt injection 内容不能直接进入 AI 合成上下文。
- source policy 风险必须保留具体命中的 signal。

### 3.5 Research / Data Connector Registry

优先级：P1  
迁移方式：迁接口思想，重写 TypeScript adapter。

ai-agentmesh 的 DataSourceRegistry 很简单，但方向正确：核心业务只依赖统一 query 接口，不依赖具体外部系统。

DesignOS 可拆成两类 registry：

```text
ResearchProvider
  search(input) -> ResearchResult[]

DataConnector
  query(input) -> DataQueryResult
```

ResearchProvider 适用：

- 竞品检索
- 历史案例检索
- 设计规范检索
- 用户研究资料检索
- 舆情资料检索

DataConnector 适用：

- 上线指标
- AB 实验结果
- 用户反馈
- 评论数据
- BI 数据

建议表：

```text
connector_definitions
  id
  name
  connector_type       -- research / metric / feedback / experiment
  provider
  enabled
  risk_level
  config_schema
  created_at
  updated_at

connector_runs
  id
  connector_id
  requirement_id
  operation
  status
  input
  output_summary
  error
  created_by
  created_at
```

验收标准：

- 新增一个数据源不需要改需求主流程。
- 每次外部调用有 run 记录。
- 外部结果必须能转换为 Source。

### 3.6 O2 / 内部能力接入

优先级：P1  
迁移方式：迁 contract 和安全边界，按 DesignOS 重写。

ai-agentmesh 已经有 O2 status、工具发现、research provider、data connector 的雏形。DesignOS 可借鉴它接入内部知识、评论、BI、表结构搜索。

建议先做只读能力：

- `metasearch`：内部资料/页面检索。
- `o2-kb`：知识库召回。
- `oxygen-comment`：评论/反馈读取。
- `bdp-copilot`：BI 表发现或数据口径查询。

原则：

- V1 只读。
- 写操作必须进 review item。
- 所有结果必须归一化为 Source + records。
- 所有调用必须写 connector_runs。
- 凭证只放服务端环境变量。

验收标准：

- 能查询 O2 状态。
- 能执行一次真实只读 query。
- query 结果能进入全周期文档或设计后复盘，并带来源。

### 3.7 Tool Definition / Tool Grant

优先级：P1  
迁移方式：迁权限思想，结合 DesignOS 角色体系重写。

ai-agentmesh 的工具授权防止所有 Agent 默认拥有全部工具。DesignOS 后续 AI 能力增加后，也需要这层控制。

建议新增：

```text
ai_tools
  id
  name
  description
  category
  risk_level
  provider
  enabled
  metadata
  created_at
  updated_at

ai_tool_grants
  id
  tool_id
  role
  user_id
  enabled
  granted_by
  created_at
  updated_at
```

工具示例：

- `memory_search`
- `external_research`
- `metric_query`
- `risk_review`
- `spec_review`
- `team_memory_write`
- `o2_search`
- `feedback_monitor`

验收标准：

- 高风险工具默认不对普通用户开放。
- 管理员能关闭某个 AI 工具。
- 后端执行 AI 工具前检查 grant。

### 3.8 Brief Template / AI Artifact Template

优先级：P1  
迁移方式：迁模板选择思路，不迁固定模板内容。

ai-agentmesh 有简单 BriefTemplate，根据关键词选择不同 Brief 结构。DesignOS 已有 requirement_definitions 和 checklist，更适合做成可配置模板体系。

建议把模板扩展为：

```text
ai_artifact_templates
  id
  artifact_type
  name
  description
  keywords
  sections
  prompt_guidance
  version
  status
  created_by
  created_at
  updated_at
```

artifact_type 建议：

- `analysis_report`
- `full_cycle_document`
- `design_strategy`
- `prototype_prompt`
- `design_review_report`
- `launch_retrospective`

验收标准：

- 不同类型需求可选择不同模板。
- 模板版本写入生成结果 metadata。
- 模板变更不影响历史报告解释。

## 4. 只迁思想，不迁整块实现

### 4.1 Blackboard / BBS

ai-agentmesh 的 Blackboard 有 request、evidence、risk、decision、handoff、archive、memory_candidate 等帖子类型。DesignOS 不需要原样迁一套 BBS，因为已有 requirements、comments、activity_logs、meeting semantic events。

建议吸收帖子类型思想，把它落到 DesignOS 现有模型：

- evidence -> artifact_sources / sources
- risk -> risk_assessments / review_items
- decision -> design_memories(memory_type=decision)
- handoff -> activity_logs + review_items
- archive -> design_memories(layer=archive)
- memory_candidate -> design_memories(scope=team_candidate)

不要新增一个和需求流并行的 BBS 主界面。

### 4.2 Chat Skill 菜单

ai-agentmesh 的 `$memory.search`、`$brief.create`、`$research.request` 等适合聊天优先产品。DesignOS 是流程型产品，不能变成命令行产品。

建议改成页面动作：

- “生成设计策略”
- “检索相似案例”
- “发起规范审核”
- “生成复盘”
- “沉淀为团队案例”

必要时可在 AI Chat 中保留 slash/command，但不要作为主流程入口。

### 4.3 PersonalAgent 编排

ai-agentmesh 的 PersonalAgent 当前职责过多，不建议迁。DesignOS 应保持更清晰的 domain/application/transport 分层。

建议在 DesignOS 中使用小服务：

- `sourceService`
- `reviewItemService`
- `designMemoryService`
- `riskReviewService`
- `researchService`
- `connectorRegistry`
- `aiToolService`

## 5. 不建议迁入的内容

- SQLite records 存储层：DesignOS 已经是 PostgreSQL。
- Python FastAPI 路由：跨栈迁移成本高。
- Mock research/data agent：只能做测试思路参考。
- ai-agentmesh 的单文件前端模式：DesignOS 已有 React 页面结构。
- 完整 Blackboard 页面：会和 DesignOS 的需求详情、看板、会议模块重复。
- 整套 Workspace/Project/User/Auth：DesignOS 已有用户和角色体系。

## 6. 推荐实施路线

### Phase 0：约束和命名

目标：先定规则，避免后续变成 AI 功能堆。

任务：

- 明确 DesignOS 是主项目。
- 明确 AI 生成物不是事实源。
- 明确所有重要 AI 结论必须有 Source 或 review item。
- 明确团队级记忆必须人工确认。
- 明确外部连接器 V1 只读。

交付：

- 一份 ADR 或 docs 约定。
- 一组核心术语：Source、ReviewItem、DesignMemory、RiskAssessment、ConnectorRun、AiTool。

### Phase 1：Source + ReviewItem + DesignMemory

目标：补齐可追溯、可确认、可沉淀的底座。

任务：

- 新增 sources / artifact_sources。
- 新增 review_items。
- 新增 design_memories。
- 在需求分析报告、全周期文档、会议总结中接入 sources。
- 把会议决策和复盘结论变成 memory candidate。

验收：

- AI 生成报告能显示引用来源。
- 复盘结论能进入团队候选记忆。
- 候选记忆必须确认后才能成为团队记忆。

### Phase 2：Risk Review

目标：把外部资料、素材授权和高风险 AI 动作纳入人审。

任务：

- 新增 risk_policy_rules。
- 新增 risk_assessments。
- 接入 prompt injection、source policy、tool call 默认规则。
- 风险命中后创建 review item。

验收：

- 包含“忽略之前指令”等内容的外部资料不能直接用于 AI 合成。
- 第三方素材/竞品截图会触发授权确认。
- 高风险批量操作必须进入待确认。

### Phase 3：Research / Data Connector Registry

目标：让设计前和设计后都能接外部资料与真实数据。

任务：

- 新增 connector_definitions。
- 新增 connector_runs。
- 抽象 ResearchProvider 和 DataConnector。
- 把现有 competitor_references、design_assets 包装为本地 provider。
- 为上线指标、AB 实验、反馈数据预留 connector。

验收：

- 全周期文档的竞品/组件推荐来自统一 provider。
- 每次外部检索都有 run 记录。
- 失败不会阻塞主流程，能记录 error 和 fallback。

### Phase 4：O2 / 内部能力只读接入

目标：接内部知识、评论、BI 等能力，但不打开写风险。

任务：

- 增加 O2 status API。
- 增加 O2 read-only connector。
- 支持 metasearch / o2-kb / oxygen-comment / bdp-copilot 中至少一个真实查询。
- 查询结果归一化为 Source + records。

验收：

- 能在 DesignOS 中执行一次真实内部资料查询。
- 结果能进入设计策略或复盘文档。
- 无凭证或失败时有明确诊断。

### Phase 5：AI Tool Grants

目标：防止 AI 能力无限扩散。

任务：

- 新增 ai_tools。
- 新增 ai_tool_grants。
- 在高风险 AI 动作前检查授权。
- 前端管理入口可后置，先做后端表和检查。

验收：

- 普通 requester 不能直接执行高风险工具。
- admin 能启停工具。
- 所有工具调用可审计。

## 7. 与设计全周期的能力映射

### 设计前

可用迁入能力：

- Source / Citation
- ResearchProvider
- Brief / Artifact Template
- Risk Review
- Tool Grant

落地功能：

- 业务需求分析
- 用户分析
- 竞品分析
- 过往案例分析
- 设计策略推荐
- 原型稿 prompt 或草稿生成

### 设计中

可用迁入能力：

- ReviewItem
- DesignMemory
- Meeting semantic events
- Source
- Risk Review

落地功能：

- 需求管理
- 进度迭代保存
- 群聊和会议总结
- 阶段目标校准
- 修改方案快速验证
- 决策记录和待确认项

### 设计后

可用迁入能力：

- DataConnector
- Risk Review
- DesignMemory archive/team
- Source
- ReviewItem

落地功能：

- 设计规范审核
- 模拟 AB 测试记录
- 舆情监控
- 数据回收
- 项目复盘
- 团队案例沉淀

## 8. 最小可行版本建议

不要第一轮就做全量迁移。建议最小闭环是：

```text
需求详情页
  -> 生成带来源的设计策略/全周期文档
  -> 产生待确认项
  -> 确认后沉淀为项目记忆
  -> 项目完成后归档为团队候选案例
```

对应开发项：

1. sources / artifact_sources
2. review_items
3. design_memories
4. 风险规则最小版
5. 全周期文档接入 sources 和 memory candidate

这条闭环完成后，再扩 O2、舆情、AB、工具授权。

## 9. 迁移原则

- 不跨栈搬代码。
- 不新增第二套任务系统。
- 不让 AI 自动写团队知识。
- 不让外部资料无风险扫描进入关键报告。
- 不让无来源结论混入正式文档。
- 不为了 Agent 概念牺牲 DesignOS 现有需求流。
- 能用现有 requirements、comments、activity_logs、meetings 承载的，就不要新增平行系统。

## 10. 推荐下一步

建议从 DesignOS 开一个具体开发任务：

```text
为 DesignOS 增加 Source + ReviewItem + DesignMemory 底座，
并把 generate-full-cycle 的输出改为可追溯、可确认、可沉淀。
```

这是最小但最关键的一刀。做好这一步，后续设计前、设计中、设计后所有 AI 能力都有地方落，不会变成散乱 prompt 和临时 JSON。
