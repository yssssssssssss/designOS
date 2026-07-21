# 用研 AI 专项与 DesignOS 结合落地方案-codex-v1版

> 版本:codex-v1 · 日期:2026-07-09
> 源方案:`doc/用研AI专项_底座搭建方案_优化版_codex.md`
> 结论一句话:**DesignOS 已具备用研专项底座的大部分基础设施,结合方式是"内部新垂直模块 + 复用现有编排 + 补强 run 状态机与执行复盘",而非从零自建。**

> Codex v1 修订说明:本版在原方案基础上收紧三处关键边界——新增 `research_runs` 作为一次用研任务运行的真相源、将 `research_execution_steps` 提升为 MVP 必需、明确"计划确认"是用户触发整次 run 的硬闸门。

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

**源方案想从零搭的大部分基础设施,DesignOS 已有可复用的雏形或成品。** 因此本方案不是"从零结合",
而是**以最小增量把用研专项作为 DesignOS 的一个新垂直模块落地,复用现有基础设施,只补真正缺口**。

需要克制一个乐观判断:DesignOS 有底座,不等于用研任务操作系统已经完成。ResearchTask schema、decision graph、plan builder、计划确认卡片、报告 linter、per-step replay 都仍是本专项要新增的核心工程件。

### 1.3 三个已定地基决策(2026-07-09 拍板)

1. **落地形态 = DesignOS 内新垂直模块**(`backend/src/modules/research/`),复用现有 users /
   会话 / 记忆 / 溯源 / 工具执行 / 审查收件箱全部基础设施。不新建独立仓库。
2. **运行时 = 复用现有原生 TS 编排,不引入 OpenAI Agents SDK**。源方案要的
   `agent-runtime / llm-client / tool-adapter` 三接口,现有 `services/ai.ts` +
   `researchToolAdapter.ts` + `executeToolRun` 已满足。此决策直接对齐 `CLAUDE.md`
   "禁止重 agent 框架,V1 只用原生 TS/Express/PostgreSQL"。
3. **数据模型只做最小增量**:源方案 8 表中多张已有等价物,但不能把一次用研 run 的状态塞进
   `design_projects`。MVP 新增 `research_runs` + `task_decision_states` + `research_execution_steps`,不与现有
   `chat_sessions`/`tool_runs`/`sources` 重复造库。

---

## 二、复用映射:源方案要素 → DesignOS 现成实现

| 源方案要素 | DesignOS 现成实现 | 复用判断 |
|---|---|---|
| SKILL.md 渐进加载 | `services/markdownSkillRegistry.ts` + `designos-skills/`(已有 `competitor-analysis.md`);列表不含正文、详情才注入 `content` | 已就绪 · 直接复用,补治理字段 |
| tool-registry | `services/toolRegistry.ts`(14 个工具,`ToolDefinition` 即 manifest 雏形,含 `inputSchema`/`scope`/`confirmationRequired`/`memoryPolicy`) | 已就绪 · 复用,补 owner/risk_level/when_to_use |
| tool-adapter / o2 adapter | `services/researchToolAdapter.ts`:外部 `users-research-all`(`config.researchTools.baseUrl`)+ 本地 fallback 双层抽象,`runResearchTool(kind,ctx,input)` 单一出口 | 已就绪 · 边界干净,直接复用 |
| execution_log | `tool_runs`(migration 017,`status` 含 `requires_confirmation`)+ `GET /design-projects/:id/agent-activity`(UNION tool_runs/memory_events/project_sources) | 需补 · 复用异步骨架,但 `research_execution_steps` 是 MVP 必需 |
| orchestrator-runtime | `executeToolRun`(INSERT→setImmediate→write-back,`toolRegistry.ts:1567/1642`)+ `aiJobService`(migration 029) | 已就绪 · 异步执行器现成,只需加薄编排层 |
| research_tasks 真相源 | `design_projects`(顶层容器)+ `research_runs`(一次用研运行) | 需补 · 项目是容器,run 才是状态机真相源 |
| 人工确认闭环 | candidate 表(019/012/021)+ `reviewInboxService`(read-only UNION)+ `memory_events`/`memory_usage_logs` 审计 | 已就绪 · 完全覆盖,零改动 |
| 溯源 source_refs | `sources`+`artifact_sources`(migration 030),`citation_status(cited/no_source/pending)`,禁伪造引用 | 已就绪 · 完全覆盖,质量高 |
| 知识库 + 检索 | `document_knowledge`(migration 025:collections/sources/chunks/index_jobs)+ `npm run docs:index` | 已就绪 · 复用,检索是 keyword ILIKE(非 BM25,MVP 可接受) |
| conversations / messages | `chat_sessions`/`chat_messages`(init.sql:158/170) | 已就绪 · 复用,`message.metadata` 承载 plan/execution_update 类型 |
| user_feedback | candidate confirm/reject + `memory_events` | 已就绪 · 已覆盖,或轻量加 `research_feedback` |
| 审批闭环(need_approval) | `tool_runs.requires_confirmation` + `confirmed_by/confirmed_at` + `confirmToolRun` | 已就绪 · 状态机雏形已在 |

**小结:源方案的大部分底座能力已有等价物,registry / adapter / 溯源 / 确认闭环 / 知识库可复用;但 run 状态机、per-step 复盘和治理门禁必须新增。**

---

## 三、四处真正的缺口(唯一需要新写的部分)

### 缺口 0:research run 状态机(核心新增)

- **现状**:`design_projects` 是项目容器,`chat_sessions` 是对话容器,`tool_runs` 是单个工具运行记录;三者都不是"一次用研任务运行"的真相源。若把 run 状态塞进 `design_projects` 或 `chat_messages.metadata`,一个项目内多次用研会混在一起,重试/取消/复盘都会变脏。
- **要新增**:`research_runs` 表,承载一次用研 run 的状态机:原始输入、结构化 ResearchTask、确认状态、执行状态、计划快照、最终报告引用、关联 project/chat/user。
- **状态建议**:`draft → plan_pending_confirmation → confirmed → running → completed / failed / cancelled`。高风险 step 可在 `running` 内部进入 `step_pending_approval`,但不得绕过 run 级计划确认。
- **落点**:`backend/src/modules/research/` 的 application 层统一读写 run;`design_projects` 只做顶层归属,`chat_sessions` 只做交互载体。

### 缺口 1:决策节点池 + 计划-确认硬闸门(核心新增)

- **现状**:DesignOS 是"用户点一个工具就直跑"(`POST /tools/runs`),无 decision-graph、无
  "执行前计划确认"。现有确认是"执行后产物写回前的 memory candidate 确认",语义不同。
- **要新增**:
  - `orchestrator/decision-graph.yaml`(节点池,每节点含 `key / applies_to / tier /
    trigger_conditions / related_tags`,状态 6 态:satisfied / need_clarify / need_execute /
    need_annotate / need_approval / blocked)。
  - 薄编排层:一句话 → ResearchTask → 按 `applies_to` 激活节点子集 → LLM 选候选 skill/tool →
    生成 `plan.json` → 写入 `research_runs.plan_snapshot` → 等用户确认(硬闸门)→ 复用 `executeToolRun` 逐步执行。
  - `task_decision_states` 表(每节点判成什么状态 + reason/confidence + 用户修正 + final_state),外键指向 `research_runs.id`。
- **落点**:`backend/src/modules/research/`,参照 `modules/meetings/` 的 domain/application/transport 分层。
- **边界**:确认计划本身就是用户触发整次 run,因此不违反 `CLAUDE.md` 的"工具执行必须用户触发";确认前不得创建真实 `tool_runs`。

### 缺口 2:溯源 / 复盘字段补齐(MVP 必需)

- **现状**:`tool_runs` 无 `manifest_hash / prompt_hash / model_version / trace_id / 耗时`;
  记录粒度到 tool-run 而非 per-step。
- **要新增**:一张 `research_execution_steps`(per-step 明细 + 上述追溯字段 +
  `context_manifest_ref` + `tool_run_id`)。不要把这些字段都塞进 `tool_runs`,否则一个 run 多步、多 LLM 调用、多 tool 调用时会失真。
- **不做**:不建 `skill_versions` 配置表(配置留 Git/YAML,可 diff/回滚)。

### 缺口 3:数据分级 sensitivity/pii(小改,可延后)

- **现状**:仅连接器 token 脱敏(`redactSensitiveText`),无行级 sensitivity/pii 字段、无脱敏管线。
- **要新增**:`research_runs` / artifact 加 `sensitivity(public/internal/confidential)` +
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
  │   ├── researchRun.ts                 # run 状态机与状态转移约束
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
  executeToolRun / tool_runs   → 单个 tool 异步执行
  research_execution_steps     → run 内 step 级 execution_log 与复盘
  sources / artifact_sources   → 来源标注(直接复用)
  reviewInboxService           → 人工确认(直接复用)
  document_knowledge           → 知识库检索(直接复用)
```

### 硬约束(承接 CLAUDE.md + 源方案主原则)

- 决策逻辑放 `decision-graph.yaml` + prompt,**不写进 TS 分支**(禁 `if task_type == x` 领域分支)。
- 不引入新框架 / 新队列 / 新数据库;编排层是薄壳,业务判断全在 LLM + YAML。
- `research_runs` 是一次用研运行的真相源;`design_projects` 只做项目容器,`tool_runs` 只做单工具执行记录。
- 计划确认是用户触发整次 run 的硬闸门;确认前不得创建真实 `tool_runs`,高风险 step 可追加二次审批。
- AI 输出经 candidate + 人工确认才成正式记忆(承接现有记忆铁律)。
- 结论必须带来源(复用 `citation_status`,禁伪造引用)。

---

## 五、数据模型增量(只加不改)

| 动作 | 对象 | 说明 |
|---|---|---|
| 新增表(P0) | `research_runs` | 一次用研运行的真相源:project_id / chat_session_id / owner_user_id / original_input / structured_task / plan_snapshot / status / approval_state / report_artifact_id / sensitivity / pii_detected |
| 新增表(P0) | `task_decision_states` | research_run_id / node_key / state / reason / confidence / user_override / final_state,UNIQUE(research_run_id, node_key) |
| 新增表(P0) | `research_execution_steps` | research_run_id / step_no / actor_type / actor_id / status / tool_run_id / manifest_hash / prompt_hash / model_version / trace_id / latency_ms / context_manifest_ref |
| 加列(延后) | artifact | sensitivity / pii_detected |
| 复用不动 | `chat_sessions` / `chat_messages` | = conversations / messages |
| 复用不动 | `tool_runs` / `ai_jobs` | = 单工具异步执行 / AI 异步 job |
| 复用不动 | `sources` / `artifact_sources` | = source_refs |
| 复用不动 | candidate 表 + `reviewInboxService` | = 人工确认闭环 |
| 复用不动 | `document_*` | = 知识库 |

`research_runs` 的语义必须单纯:它不是新项目、不是新会话、不是新工具日志,只代表一次从"一句话需求"到"确认计划、执行、报告、复盘"的用研运行。这样一个 `design_project` 下可以有多次用研 run,一个 run 可以绑定多条 `tool_runs` 和多条 step。

MVP 不建源方案里的 `research_tasks` 主表,避免与 `design_projects` 争夺顶层实体;如果后续要跨项目沉淀长期用研任务池,再从 `research_runs` 抽象出 `research_tasks`。

---

## 六、分阶段落地路径(对齐源方案 V0–V2)

| 阶段 | 目标 | 落点 | 复用 vs 新增 |
|---|---|---|---|
| S0 骨架 | schema + run 状态机 + 决策图 + 编排薄壳跑通"一句话→计划" | `schemas/research-*.json`、`orchestrator/decision-graph.yaml`、`modules/research/`、`research_runs` | 新增核心骨架,复用 `services/ai.ts` |
| S1 单链路 | 竞品研究 task_type 跑通四段流 | 复用 `researchToolAdapter`($research.*)+ `tool_runs` + `sources`,新增 `research_execution_steps` | 复用执行器,新增计划确认与 step 复盘 |
| S2 复盘视图 | 展示 step 时间线、失败点和重试入口 | 扩展 `ProjectAgentActivity.tsx` | 小改 |
| S1.5 多能力 | skill 治理字段 + 迁移模板 | `markdownSkillRegistry` frontmatter 补 owner/status/risk | 小改 + 存量 skill 迁移 |
| V2 安全/看板 | sensitivity/pii + 飞书同步 | 补字段 + context linter | 延后 |

**首个 task_type 推荐 `competitive_research`**,但 MVP 要收窄定义:先做"用研方法编排与报告生成",验证 ResearchTask → 决策节点 → 计划确认 → tool 执行 → 来源报告 → 复盘。不要在第一版承诺完整竞品网页抓取、外网情报归档和竞品数据库建设;现有 `$research.*` 更偏 persona / aesthetic / vision / experience 能力,不是完整竞品情报链路。

---

## 七、开发任务拆解

拆解原则:每个任务是一个可独立验收的纵向切片;落到 DesignOS 复用现实,凡"已就绪"的能力不重造。
优先级 P0(架构成立必需)/ P1(MVP 端到端必需)/ P2(增强可延期)。

### S0 骨架(P0)

- **T1 · schema 文件协议**:建 `schemas/research-task.schema.json` / `decision-state.schema.json` /
  `execution-plan.schema.json` / `research-report.schema.json` / `research-run.schema.json` + 一个校验脚本。
  验收:样例文件全部通过校验;缺 owner/status/schema 的 skill 无法进 active;ResearchRun 状态枚举不可越权跳转。
- **T2 · 决策图**:建 `orchestrator/decision-graph.yaml`,先只覆盖竞品任务相关节点(声明 `applies_to`/`tier`)。
  验收:节点含 `key/applies_to/tier`;竞品任务不激活用户访谈/眼动节点。
- **T3 · 模块骨架**:建 `backend/src/modules/research/`(domain/application/transport 三层)+
  `researchRoutes.ts` 挂到 `app.ts`,新增 `research_runs` migration。参照 `modules/meetings/` 结构。
  验收:`/api/research/*` 路由可访问;能创建 draft run;`npm run build` 通过。
- **T4 · 段1 任务理解 + run 状态机**:`researchOrchestrator` 一句话 → ResearchTask,复用 `services/ai.ts`,写入 `research_runs.structured_task`。
  验收:普通竞品需求识别为 `competitive_research`;缺研究目标进 `confirmations`;schema 不合规重试一次;状态只能从 `draft` 进入 `plan_pending_confirmation`。

### S1 单链路 · 竞品研究(P1)

- **T5 · 决策节点激活**:`domain/decisionGraph.ts` 按 `applies_to/tier` 激活子集,LLM 判 6 态;
  新增 `task_decision_states` 表写入,外键指向 `research_runs.id`。
  验收:每个激活节点有 reason + confidence;状态写 DB 可复盘;同一 run 下同一节点唯一。
- **T6 · 计划生成**:`planBuilder` 读 markdownSkill + toolRegistry 轻量摘要,LLM 选候选,生成 `plan_snapshot`。
  验收:计划每步绑定要调用的 skill/tool;高风险步骤标 `need_approval`;只更新 `research_runs.plan_snapshot`,不创建 `tool_runs`。
- **T7 · 计划确认硬闸门**:API + 前端确认卡片(复用/扩展 `AIChat.tsx`);未确认不执行。
  验收:确认前 `tool_runs` 无执行记录;确认后 `research_runs.status=confirmed`;改假设后受影响步骤刷新并回到待确认。
- **T8 · 执行段**:确认后复用 `executeToolRun` + `researchToolAdapter`($research.*)逐步执行,写 `tool_runs` 与 `research_execution_steps`。
  验收:每步有 step 状态、tool_run_id、耗时和错误;tool 失败只停在失败步骤不整体重跑;高风险 step 二次审批后才执行。
- **T9 · 交付段**:synthesis 汇总为方案(目标/方法/时间线/产出物/能力编排),复用
  `sources`/`artifact_sources` 打来源标注。
  验收:报告过 schema;无来源关键结论不通过 report linter;artifact 可从历史打开;`research_runs.report_artifact_id` 回填。

### S2 复盘视图(P1)

- **T10 · per-step 复盘查询 API**:按 `research_run_id` 聚合 `research_execution_steps`、`tool_runs`、`task_decision_states`、`artifact_sources`。
  验收:能回答"为什么这次选了 X skill、没激活 Y 节点、哪一步失败、引用来自哪里"。
- **T11 · 复盘视图**:复用/扩展 `ProjectAgentActivity.tsx` 展示 run 时间线与失败步骤。
  验收:强制 tool 失败后能从失败步骤重试/跳过/终止。

### S1.5 多能力接入(P1/P2)

- **T12 · skill 治理字段**:`markdownSkillRegistry` frontmatter 补 `owner/status/risk_level/when_to_use`;
  加 registry linter(缺字段不进 active)。
- **T13 · 迁移模板**:写 `migration-checklist.md` + skill 模板;用 1 个存量 skill(如 competitor-analysis)
  完成迁移演示 + 2-3 条 eval。

### V2 延后(P2)

- **T14 · 数据分级**:`research_runs`/artifact 加 sensitivity/pii + context linter 拦截。
- **T15 · 飞书看板同步**:飞书为真相源,PG 存 `feishu_record_id`。

**推荐开发顺序**:T1+T2+T3 → T4 → T5+T6+T7 → T8+T9 → T10+T11 → T12+T13 → (V2)。
T4 后做一次技术评审确认 run 状态机和薄编排层成立;T9 后做 MVP 验收,跑通
"一句话 → 确认计划 → 执行 skill/tool → 报告 → 历史复盘"再进多团队迁移。

---

## 八、与源方案的三处主动偏离(评审需说明)

1. **不引入 OpenAI Agents SDK**(源方案 P0 / Q5 强推)。理由:`CLAUDE.md` 硬约束 + 现有异步骨架
   (`executeToolRun`/`aiJobService`)已满足源方案要的三接口能力,引入 SDK 会与现有骨架重复、
   增加维护债与数据外发合规风险。源方案自己也留了"业务代码只依赖三接口"的抽象口子,本方案用
   现有实现填充这三个接口。
2. **不新建 8 张表,但新增 3 张必要表**。源方案多张表已有等价物,但 MVP 必须新增
   `research_runs` / `task_decision_states` / `research_execution_steps`。少于这三张,状态机和复盘会失真;
   多于这三张,容易与现有 `chat_sessions`/`tool_runs`/`sources` 重复造库。
3. **不把 `design_projects` 当 run 状态机**。`DesignProject` 是顶层容器,不是一次用研任务运行。run 状态单独建模,才能支持同一项目多次用研、失败重试、计划变更和历史复盘。

---

## 九、验证方式(端到端)

1. **映射复用验证**:一条收窄版竞品研究需求走 `$research.*` 现有工具,确认 `tool_runs` + `sources` +
   `reviewInboxService` 全链路已能承载。命令:
   `cd backend && npm run test:tool-runs && npm run test:research-tool-runs && npm run test:design-project-memories`。
2. **run 状态机验证**:draft run 生成计划后进入 `plan_pending_confirmation`;确认后进入 `confirmed`;执行中进入 `running`;完成后进入 `completed`。非法跳转必须失败。
3. **决策图空跑**:喂 ResearchTask 给决策图,确认竞品任务只激活相关节点子集(不激活用户访谈/眼动)。
4. **计划确认闸门**:确认前 `tool_runs` 无执行记录;确认计划后才允许创建 step 和 tool_run。
5. **溯源复盘**:报告每条结论带 `citation_status`,能回答"为什么选 X skill"和"哪次 LLM/tool 产生这条结论"。
6. **回归**:`cd backend && npm run build && npm test` + `cd frontend && npm run build` 全绿。

---

## 十、关键文件索引(实施锚点)

- 分层模板:`backend/src/modules/meetings/`(domain/application/transport)
- 路由挂载:`backend/src/app.ts:42-57`
- skill 渐进加载:`backend/src/services/markdownSkillRegistry.ts`(`designos-skills/`)
- tool 注册 + 异步执行:`backend/src/services/toolRegistry.ts`(`createToolRun:1650` / `executeToolRun:1567`)
- tool-adapter:`backend/src/services/researchToolAdapter.ts`(`runResearchTool:444`)
- run 状态机新增:`backend/src/modules/research/domain/researchRun.ts` + `database/migrations/0xx_research_runs.sql`
- step 复盘新增:`database/migrations/0xx_research_execution_steps.sql`
- 溯源:`backend/src/services/sourceService.ts` + `database/migrations/030_sources_citations.sql`
- 确认收件箱:`backend/src/services/reviewInboxService.ts` + `routes/reviewItems.ts`
- 顶层容器:`database/migrations/015_design_project_workspace.sql` + `routes/designProjects.ts`
- 前端工作台:`frontend/src/pages/AIChat.tsx` / `Skills.tsx` / `ProjectAgentActivity.tsx`

---

## 附:非目标(MVP 不做)

- 不做 OpenAI Agents SDK 或任何重 agent 框架。
- 不做复杂 DAG 引擎、自动 saga / 补偿事务。
- 不做无确认的自动工具路由;计划确认是用户触发整次 run,高风险 step 仍需二次确认。
- 不做完整竞品网页抓取、外网情报归档和竞品数据库建设;MVP 只验证用研方法编排与来源报告。
- 不上 pgvector(检索先用现有 keyword ILIKE)。
- 不把 skill/tool 配置写进运行时 DB(配置留 Git/YAML)。
- 不把大文件 / tool 原始输出塞进 PostgreSQL(只存 storage_uri)。
