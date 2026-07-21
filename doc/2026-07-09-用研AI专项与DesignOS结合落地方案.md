# 用研 AI 专项与 DesignOS 结合落地方案

> 版本:v1.0 · 日期:2026-07-09
> 源方案:`doc/用研AI专项_底座搭建方案_优化版_codex.md`
> 结论一句话:**DesignOS 已是这份用研专项底座架构的约 80% 现成实现,结合方式是"内部新垂直模块 + 复用现有编排",而非从零自建。**

## 一、背景与目标

### 1.1 用研专项要解决什么

用研专项要解决三个真实痛点:每次用研从 0 起、各团队能力是孤岛、新人不知道找谁。目标是把散落在
10+ 团队的用研能力(数字人竞品 / 人群审查 / 眼动 review / 用户之声等)聚合成"一个懂用研的资深
同事"——用户输入一句话,系统输出"找谁 + 用什么方法 + 参考什么"。

源方案(`用研AI专项_底座搭建方案_优化版_codex.md`)给出的主链路是:

```text
一句话需求 → 结构化 ResearchTask → 激活决策节点子集 → 生成待确认计划(硬闸门)
  → 用户确认 → 执行 skill/tool → 带来源标注的交付方案 → 可复盘入库
```

该方案按"从零自建"来写:8 层架构、8 张核心表、skill/tool registry、四类 linter、知识库、
推荐 OpenAI Agents SDK 作为运行时。

### 1.2 与 DesignOS 的关系判断

经三路代码探查(工具/技能注册层、异步执行/项目工作台层、记忆/溯源/会话/知识库层),核心结论:

**源方案想从零搭的绝大多数组件,DesignOS 已有可复用的雏形或成品。** 因此本方案不是"从零结合",
而是**以最小增量把用研专项作为 DesignOS 的一个新垂直模块落地,复用现有基础设施,只补三处真正缺口**。

### 1.3 三个已定地基决策(2026-07-09 拍板)

1. **落地形态 = DesignOS 内新垂直模块**(`backend/src/modules/research/`),复用现有 users /
   会话 / 记忆 / 溯源 / 工具执行 / 审查收件箱全部基础设施。不新建独立仓库。
2. **运行时 = 复用现有原生 TS 编排,不引入 OpenAI Agents SDK**。源方案要的
   `agent-runtime / llm-client / tool-adapter` 三接口,现有 `services/ai.ts` +
   `researchToolAdapter.ts` + `executeToolRun` 已满足。此决策直接对齐 `CLAUDE.md`
   "禁止重 agent 框架,V1 只用原生 TS/Express/PostgreSQL"。
3. **数据模型只加不改**:源方案 8 表中 6 张已有等价物,只新增 `task_decision_states` +
   (可选)`research_execution_steps`,不与现有 `chat_sessions`/`tool_runs`/`sources` 重复造库。

---

## 二、复用映射:源方案要素 → DesignOS 现成实现

| 源方案要素 | DesignOS 现成实现 | 复用判断 |
|---|---|---|
| SKILL.md 渐进加载 | `services/markdownSkillRegistry.ts` + `designos-skills/`(已有 `competitor-analysis.md`);列表不含正文、详情才注入 `content` | 已就绪 · 直接复用,补治理字段 |
| tool-registry | `services/toolRegistry.ts`(14 个工具,`ToolDefinition` 即 manifest 雏形,含 `inputSchema`/`scope`/`confirmationRequired`/`memoryPolicy`) | 已就绪 · 复用,补 owner/risk_level/when_to_use |
| tool-adapter / o2 adapter | `services/researchToolAdapter.ts`:外部 `users-research-all`(`config.researchTools.baseUrl`)+ 本地 fallback 双层抽象,`runResearchTool(kind,ctx,input)` 单一出口 | 已就绪 · 边界干净,直接复用 |
| execution_log | `tool_runs`(migration 017,`status` 含 `requires_confirmation`)+ `GET /design-projects/:id/agent-activity`(UNION tool_runs/memory_events/project_sources) | 需补 · 复用异步骨架,补 per-step 粒度 + 溯源字段 |
| orchestrator-runtime | `executeToolRun`(INSERT→setImmediate→write-back,`toolRegistry.ts:1567/1642`)+ `aiJobService`(migration 029) | 已就绪 · 异步执行器现成,只需加薄编排层 |
| research_tasks 真相源 | `design_projects`(migration 015,顶层容器,team/owner/stage)+ requirements 放射聚合 | 需补 · 复用容器,补 task/run 状态机 |
| 人工确认闭环 | candidate 表(019/012/021)+ `reviewInboxService`(read-only UNION)+ `memory_events`/`memory_usage_logs` 审计 | 已就绪 · 完全覆盖,零改动 |
| 溯源 source_refs | `sources`+`artifact_sources`(migration 030),`citation_status(cited/no_source/pending)`,禁伪造引用 | 已就绪 · 完全覆盖,质量高 |
| 知识库 + 检索 | `document_knowledge`(migration 025:collections/sources/chunks/index_jobs)+ `npm run docs:index` | 已就绪 · 复用,检索是 keyword ILIKE(非 BM25,MVP 可接受) |
| conversations / messages | `chat_sessions`/`chat_messages`(init.sql:158/170) | 已就绪 · 复用,`message.metadata` 承载 plan/execution_update 类型 |
| user_feedback | candidate confirm/reject + `memory_events` | 已就绪 · 已覆盖,或轻量加 `research_feedback` |
| 审批闭环(need_approval) | `tool_runs.requires_confirmation` + `confirmed_by/confirmed_at` + `confirmToolRun` | 已就绪 · 状态机雏形已在 |

**小结:8 张核心表里 6 张已有等价物,registry / adapter / 溯源 / 确认闭环 / 知识库全部现成。**

---

## 三、三处真正的缺口(唯一需要新写的部分)

### 缺口 1:决策节点池 + 计划-确认硬闸门(核心新增)

- **现状**:DesignOS 是"用户点一个工具就直跑"(`POST /tools/runs`),无 decision-graph、无
  "执行前计划确认"。现有确认是"执行后产物写回前的 memory candidate 确认",语义不同。
- **要新增**:
  - `orchestrator/decision-graph.yaml`(节点池,每节点含 `key / applies_to / tier /
    trigger_conditions / related_tags`,状态 6 态:satisfied / need_clarify / need_execute /
    need_annotate / need_approval / blocked)。
  - 薄编排层:一句话 → ResearchTask → 按 `applies_to` 激活节点子集 → LLM 选候选 skill/tool →
    生成 `plan.json` → 等用户确认(硬闸门)→ 复用 `executeToolRun` 逐步执行。
  - `task_decision_states` 表(每节点判成什么状态 + reason/confidence + 用户修正 + final_state)。
- **落点**:`backend/src/modules/research/`,参照 `modules/meetings/` 的 domain/application/transport 分层。

### 缺口 2:溯源 / 复盘字段补齐(小改)

- **现状**:`tool_runs` 无 `manifest_hash / prompt_hash / model_version / trace_id / 耗时`;
  记录粒度到 tool-run 而非 per-step。
- **要新增**:一张 `research_execution_steps`(per-step 明细 + 上述追溯字段 +
  `context_manifest_ref`),或给 `tool_runs` 加列。源方案 §3.4 明确这是"复盘底线"。
- **不做**:不建 `skill_versions` 配置表(配置留 Git/YAML,可 diff/回滚)。

### 缺口 3:数据分级 sensitivity/pii(小改,可延后)

- **现状**:仅连接器 token 脱敏(`redactSensitiveText`),无行级 sensitivity/pii 字段、无脱敏管线。
- **要新增**:`research_tasks` / artifact 加 `sensitivity(public/internal/confidential)` +
  `pii_detected`;context linter 在 LLM 调用前按策略拦截。
- **可延后到 V1.5**:MVP 内部场景可先只标记不强拦。

---

## 四、推荐落地架构

```text
frontend: 复用 AIChat.tsx(对话工作台)+ Skills.tsx(能力库)+ ProjectAgentActivity.tsx(复盘)
          仅补"计划确认卡片"交互(段2 硬闸门)
          ↓
backend/src/modules/research/            ← 新垂直模块(唯一大块新增)
  ├── domain/
  │   ├── decisionGraph.ts               # 加载 decision-graph.yaml + applies_to/tier 激活
  │   ├── researchTask.ts                # ResearchTask 结构 + schema 校验
  │   └── types.ts
  ├── application/
  │   ├── researchOrchestrator.ts        # 四段流:理解 → 计划 →(确认闸门)→ 执行 → 交付
  │   └── planBuilder.ts                 # LLM 选 skill/tool + 生成 plan
  └── transport/
      └── researchRoutes.ts              # /api/research/*(挂到 app.ts:42-57)
          ↓
复用现有服务(零改或补字段):
  services/ai.ts               → LLM 调用(= 源方案 llm-client)
  markdownSkillRegistry.ts     → skill 发现 + 渐进加载(补治理字段)
  toolRegistry.ts              → tool 注册(补 owner/risk_level)
  researchToolAdapter.ts       → tool 执行(= 源方案 tool-adapter,直接复用)
  executeToolRun / tool_runs   → 异步执行 + execution_log(补 per-step)
  sources / artifact_sources   → 来源标注(直接复用)
  reviewInboxService           → 人工确认(直接复用)
  document_knowledge           → 知识库检索(直接复用)
```

### 硬约束(承接 CLAUDE.md + 源方案主原则)

- 决策逻辑放 `decision-graph.yaml` + prompt,**不写进 TS 分支**(禁 `if task_type == x` 领域分支)。
- 不引入新框架 / 新队列 / 新数据库;编排层是薄壳,业务判断全在 LLM + YAML。
- AI 输出经 candidate + 人工确认才成正式记忆(承接现有记忆铁律)。
- 结论必须带来源(复用 `citation_status`,禁伪造引用)。

---

## 五、数据模型增量(只加不改)

| 动作 | 对象 | 说明 |
|---|---|---|
| 新增表 | `task_decision_states` | node_key / state / reason / confidence / user_override / final_state,UNIQUE(task_id, node_key) |
| 新增表(可选) | `research_execution_steps` | per-step 明细 + manifest_hash / prompt_hash / model_version / trace_id / latency_ms / context_manifest_ref |
| 加列(延后) | `research_tasks` / artifact | sensitivity / pii_detected |
| 复用不动 | `chat_sessions` / `chat_messages` | = conversations / messages |
| 复用不动 | `tool_runs` / `ai_jobs` | = execution_log / 异步 job |
| 复用不动 | `sources` / `artifact_sources` | = source_refs |
| 复用不动 | candidate 表 + `reviewInboxService` | = 人工确认闭环 |
| 复用不动 | `document_*` | = 知识库 |

"research_task 真相源"语义:MVP 可直接复用 `design_projects` + 一个 conversation 承载,不必新建
`research_tasks` 主表;若后续需要独立任务状态机再抽出。

---

## 六、分阶段落地路径(对齐源方案 V0–V2)

| 阶段 | 目标 | 落点 | 复用 vs 新增 |
|---|---|---|---|
| S0 骨架 | schema + 决策图 + 编排薄壳跑通"一句话→计划" | `schemas/research-*.json`、`orchestrator/decision-graph.yaml`、`modules/research/` | 90% 新增(都是配置/薄壳),复用 `services/ai.ts` |
| S1 单链路 | 竞品研究 task_type 跑通四段流 | 复用 `researchToolAdapter`($research.*)+ `tool_runs` + `sources` | 90% 复用,新增计划确认卡片 |
| S2 复盘补齐 | per-step 明细 + 追溯字段 | 新表 `research_execution_steps` 或 `tool_runs` 加列 | 小改 |
| S1.5 多能力 | skill 治理字段 + 迁移模板 | `markdownSkillRegistry` frontmatter 补 owner/status/risk | 小改 + 存量 skill 迁移 |
| V2 安全/看板 | sensitivity/pii + 飞书同步 | 补字段 + context linter | 延后 |

**首个 task_type 推荐 `competitive_research`**:边界最清(激活节点最少),且 `researchToolAdapter`
的 `$research.*` + 外部 users-research-all 服务已是现成 tool,验证骨架成本最低。

---

## 七、开发任务拆解

拆解原则:每个任务是一个可独立验收的纵向切片;落到 DesignOS 复用现实,凡"已就绪"的能力不重造。
优先级 P0(架构成立必需)/ P1(MVP 端到端必需)/ P2(增强可延期)。

### S0 骨架(P0)

- **T1 · schema 文件协议**:建 `schemas/research-task.schema.json` / `decision-state.schema.json` /
  `execution-plan.schema.json` / `research-report.schema.json` + 一个校验脚本。
  验收:样例文件全部通过校验;缺 owner/status/schema 的 skill 无法进 active。
- **T2 · 决策图**:建 `orchestrator/decision-graph.yaml`,先只覆盖竞品任务相关节点(声明 `applies_to`/`tier`)。
  验收:节点含 `key/applies_to/tier`;竞品任务不激活用户访谈/眼动节点。
- **T3 · 模块骨架**:建 `backend/src/modules/research/`(domain/application/transport 三层)+
  `researchRoutes.ts` 挂到 `app.ts`。参照 `modules/meetings/` 结构。
  验收:`/api/research/*` 路由可访问;`npm run build` 通过。
- **T4 · 段1 任务理解**:`researchOrchestrator` 一句话 → ResearchTask,复用 `services/ai.ts`。
  验收:普通竞品需求识别为 `competitive_research`;缺研究目标进 `confirmations`;schema 不合规重试一次。

### S1 单链路 · 竞品研究(P1)

- **T5 · 决策节点激活**:`domain/decisionGraph.ts` 按 `applies_to/tier` 激活子集,LLM 判 6 态;
  新增 `task_decision_states` 表写入。
  验收:每个激活节点有 reason + confidence;状态写 DB 可复盘。
- **T6 · 计划生成**:`planBuilder` 读 markdownSkill + toolRegistry 轻量摘要,LLM 选候选,生成 `plan.json`。
  验收:计划每步绑定要调用的 skill/tool;高风险步骤标 need_approval。
- **T7 · 计划确认硬闸门**:API + 前端确认卡片(复用/扩展 `AIChat.tsx`);未确认不执行。
  验收:确认前 `tool_runs` 无执行记录;改假设后受影响步骤刷新。
- **T8 · 执行段**:确认后复用 `executeToolRun` + `researchToolAdapter`($research.*)逐步执行,写 `tool_runs`。
  验收:每步有状态记录;tool 失败只停在失败步骤不整体重跑。
- **T9 · 交付段**:synthesis 汇总为方案(目标/方法/时间线/产出物/能力编排),复用
  `sources`/`artifact_sources` 打来源标注。
  验收:报告过 schema;无来源关键结论不通过 report linter;artifact 可从历史打开。

### S2 复盘补齐(P1)

- **T10 · per-step 溯源**:新增 `research_execution_steps` 或给 `tool_runs` 加
  manifest/prompt/model/trace/耗时列。
  验收:能回答"为什么这次选了 X skill、没激活 Y 节点"。
- **T11 · 复盘视图**:复用/扩展 `ProjectAgentActivity.tsx` 展示执行时间线与失败步骤。
  验收:强制 tool 失败后能从失败步骤重试/跳过/终止。

### S1.5 多能力接入(P1/P2)

- **T12 · skill 治理字段**:`markdownSkillRegistry` frontmatter 补 `owner/status/risk_level/when_to_use`;
  加 registry linter(缺字段不进 active)。
- **T13 · 迁移模板**:写 `migration-checklist.md` + skill 模板;用 1 个存量 skill(如 competitor-analysis)
  完成迁移演示 + 2-3 条 eval。

### V2 延后(P2)

- **T14 · 数据分级**:`research_tasks`/artifact 加 sensitivity/pii + context linter 拦截。
- **T15 · 飞书看板同步**:飞书为真相源,PG 存 `feishu_record_id`。

**推荐开发顺序**:T1+T2+T3 → T4 → T5+T6+T7 → T8+T9 → T10+T11 → T12+T13 → (V2)。
T3 后做一次技术评审确认薄编排层成立;T9 后做 MVP 验收,跑通
"一句话 → 确认计划 → 执行 skill/tool → 报告 → 历史复盘"再进多团队迁移。

---

## 八、与源方案的两处主动偏离(评审需说明)

1. **不引入 OpenAI Agents SDK**(源方案 P0 / Q5 强推)。理由:`CLAUDE.md` 硬约束 + 现有异步骨架
   (`executeToolRun`/`aiJobService`)已满足源方案要的三接口能力,引入 SDK 会与现有骨架重复、
   增加维护债与数据外发合规风险。源方案自己也留了"业务代码只依赖三接口"的抽象口子,本方案用
   现有实现填充这三个接口。
2. **不新建 8 张表**。源方案 8 表中 6 张已有等价物,只新增 `task_decision_states` +(可选)
   `research_execution_steps`。避免与现有 `chat_sessions`/`tool_runs`/`sources` 重复造库。

---

## 九、验证方式(端到端)

1. **映射复用验证**:一条竞品需求走 `$research.*` 现有工具,确认 `tool_runs` + `sources` +
   `reviewInboxService` 全链路已能承载。命令:
   `cd backend && npm run test:tool-runs && npm run test:research-tool-runs && npm run test:design-project-memories`。
2. **决策图空跑**:喂 ResearchTask 给决策图,确认竞品任务只激活相关节点子集(不激活用户访谈/眼动)。
3. **计划确认闸门**:确认前 `tool_runs` 无执行记录;确认后才有。
4. **溯源复盘**:报告每条结论带 `citation_status`,能回答"为什么选 X skill"。
5. **回归**:`cd backend && npm run build && npm test` + `cd frontend && npm run build` 全绿。

---

## 十、关键文件索引(实施锚点)

- 分层模板:`backend/src/modules/meetings/`(domain/application/transport)
- 路由挂载:`backend/src/app.ts:42-57`
- skill 渐进加载:`backend/src/services/markdownSkillRegistry.ts`(`designos-skills/`)
- tool 注册 + 异步执行:`backend/src/services/toolRegistry.ts`(`createToolRun:1650` / `executeToolRun:1567`)
- tool-adapter:`backend/src/services/researchToolAdapter.ts`(`runResearchTool:444`)
- 溯源:`backend/src/services/sourceService.ts` + `database/migrations/030_sources_citations.sql`
- 确认收件箱:`backend/src/services/reviewInboxService.ts` + `routes/reviewItems.ts`
- 顶层容器:`database/migrations/015_design_project_workspace.sql` + `routes/designProjects.ts`
- 前端工作台:`frontend/src/pages/AIChat.tsx` / `Skills.tsx` / `ProjectAgentActivity.tsx`

---

## 附:非目标(MVP 不做)

- 不做 OpenAI Agents SDK 或任何重 agent 框架。
- 不做复杂 DAG 引擎、自动 saga / 补偿事务。
- 不做自动 intent detection / 自动工具路由(工具执行用户触发)。
- 不上 pgvector(检索先用现有 keyword ILIKE)。
- 不把 skill/tool 配置写进运行时 DB(配置留 Git/YAML)。
- 不把大文件 / tool 原始输出塞进 PostgreSQL(只存 storage_uri)。
