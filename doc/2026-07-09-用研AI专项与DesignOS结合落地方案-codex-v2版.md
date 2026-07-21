# 用研 AI 专项与 DesignOS 结合落地方案-codex-v2版

> 版本:codex-v2 · 日期:2026-07-10
> 源方案:`doc/用研AI专项_底座搭建方案_优化版_codex.md`
> 前序版本:`doc/2026-07-09-用研AI专项与DesignOS结合落地方案-claude-v1版.md`
> 结论一句话:**DesignOS 已具备用研专项底座的大部分基础设施,结合方式是"内部新垂直模块 + 复用现有编排 + 补强 run 状态机与执行复盘",而非从零自建。**
>
> **当前主版本说明:** 本文件是当前执行版。固定入口 `doc/用研AI专项与DesignOS结合落地方案-current.md` 指向当前主版本;历史版本仅用于追溯,不作为实施依据。

> **codex-v2 修订说明(相对 claude-v1):** 保留 claude-v1 的真实代码核验结论与配套 schema/配置,并修正版本管理规则:版本文件保留历史,`current.md` 作为唯一固定入口。后续若产生 codex-v3/claude-v2,必须同步更新 `current.md` 指向新的当前主版本。
>
> **继承 claude-v1 的关键代码核验更新:**
> 1. **确认语义纠正(必须先看):** codex-v1 的复用映射表把"审批闭环"标为"`tool_runs.requires_confirmation` 已就绪·状态机雏形已在"。核验证明这是**误判**——该字段语义是"产出物写回记忆前的确认",**不是"执行前计划确认闸门"**。计划闸门是纯新增逻辑,不能靠复用它。见 §二修订与 §三缺口1。
> 2. **前端成本纠正:** codex-v1 反复写"仅补计划确认卡片"。核验证明 `AIChat.tsx` 是纯文本/Markdown 流、`Message` 类型不消费 `metadata`、无结构化卡片分支——前端是**零基础独立工作量**,不是小增量。见 §四修订与 §七 T7 拆分。
> 3. **结构化输出地基(新增缺口):** 现有 LLM 调用**无 JSON mode、无 retry**;要稳定产出可校验 JSON 必须先建 `structuredCompletion` 封装。见新增 §三·缺口 -1。
> 4. **skill/tool 接入治理规则(新增 §二·补一):** 回答"未来更多 skill/tool 合并进来要遵守什么规则"。
> 5. **知识库双模式架构(新增 §二·补二):** 回答"知识库既服务内部 chat/skill/tool、又直连外部已建 wiki/知识库"。
> 6. **计划编排机制详解(新增 §二·补三):** 回答"计划如何生成、决策节点如何对应 skill/tool、不同需求如何生成针对性编排"。附可评审 schema 文件。
> 7. **事实订正:** 工具数 **15 非 14**;`executeToolRun` 在 **`toolRegistry.ts:1579` 非 :1567**;`project_retrospective` candidate **不在** migrations 012/019/021 内。已在正文对应处更正。
>
> **配套 schema 文件(前序版本产出,本版继承,可独立评审):**
> - `schemas/knowledge-source.schema.json` — 知识源接入契约(三档)
> - `schemas/execution-plan.schema.json` — 计划结构(planSchema)
> - `orchestrator/knowledge-source-registry.yaml` — 知识源注册表样例(A/B/C 三档各一条)
> - `orchestrator/decision-graph.yaml` — 决策节点池样例(D1–D7,演示 task_type 子集激活)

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
| tool-registry | `services/toolRegistry.ts`(**15 个工具**,`ToolDefinition` 即 manifest 雏形,含 `inputSchema`(zod,执行前真实校验)/`scope`/`confirmationRequired`/`memoryPolicy`) | 已就绪 · 复用,补 owner/risk_level/when_to_use。**注意 `confirmationRequired` 当前是死字段(仅序列化不消费),见下**;新增 tool 须改 TS 编译 |
| tool-adapter / o2 adapter | `services/researchToolAdapter.ts`:外部 `users-research-all`(`config.researchTools.baseUrl`)+ 本地 fallback 双层抽象,`runResearchTool(kind,ctx,input)` 单一出口 | 已就绪 · 边界干净,直接复用 |
| execution_log | `tool_runs`(migration 017,`status` 含 `requires_confirmation`)+ `GET /design-projects/:id/agent-activity`(UNION tool_runs/memory_events/project_sources) | 需补 · 复用异步骨架,但 `research_execution_steps` 是 MVP 必需 |
| orchestrator-runtime | `executeToolRun`(INSERT→setImmediate→write-back,`toolRegistry.ts:1579/1642`)+ `aiJobService`(migration 029) | 已就绪 · 异步执行器现成,只需加薄编排层 |
| research_tasks 真相源 | `design_projects`(顶层容器)+ `research_runs`(一次用研运行) | 需补 · 项目是容器,run 才是状态机真相源 |
| 人工确认闭环 | 4 张 candidate 表(`tool_memory_candidates`/`meeting_memory_update_candidates`/`team_memory_candidates`/`project_retrospective_candidates`)+ `reviewInboxService`(read-only UNION)+ `memory_events`/`memory_usage_logs` 审计 | 已就绪 · 覆盖"记忆写回确认",零改动。**注意:这是"产出物→记忆"的确认,不是"执行前计划确认闸门",两者不可混用** |
| 溯源 source_refs | `sources`+`artifact_sources`(migration 030),`citation_status(cited/no_source/pending)`,禁伪造引用 | 已就绪 · 完全覆盖,质量高 |
| 知识库 + 检索 | `document_knowledge`(migration 025:collections/sources/chunks/index_jobs)+ `npm run docs:index` | 已就绪 · 复用,检索是 keyword ILIKE(非 BM25,MVP 可接受) |
| conversations / messages | `chat_sessions`/`chat_messages`(init.sql:158/170) | 已就绪 · 复用,`message.metadata` 承载 plan/execution_update 类型 |
| user_feedback | candidate confirm/reject + `memory_events` | 已就绪 · 已覆盖,或轻量加 `research_feedback` |
| 审批闭环(need_approval) | `tool_runs.requires_confirmation` + `confirmed_by/confirmed_at` + `confirmToolRun` | ⚠️ **需新增,非复用**。核验证明 `requires_confirmation` 语义是"产出记忆写回前确认"(由 `memoryPolicy.enabled` 触发,`toolRegistry.ts:1598`),**不是"计划执行前审批"**。`confirmationRequired` 字段更是仅序列化不消费。step 级 `need_approval` 是编排层新增逻辑,只是可借用 `confirmToolRun` 的确认动作形态 |

**小结(codex-v2 修订):源方案大部分底座能力已有等价物,registry / adapter / 溯源 / 记忆确认 / 知识库可复用;但四类东西必须新增或补强——① run 状态机(`research_runs`)、② per-step 复盘(`research_execution_steps`)、③ 计划确认硬闸门 + step 级审批(不能靠 `requires_confirmation`)、④ 结构化输出地基(`structuredCompletion`,现有 LLM 无 JSON mode/retry)。前端确认卡片是零基础独立工作量。**

---

## 二·补一 · Skill / Tool 接入治理规则(codex-v2 继承)

回答:**未来更多 skill/tool 合并进来时,要遵守什么规则。** 现状经核验是不对称的,规则也必须分两类——不要强行统一。

### 现状(核验结论)

| 维度 | Skill | Tool |
|---|---|---|
| 接入方式 | **改文件即接入**(`designos-skills/`,`markdownSkillRegistry.ts:224`),无需编译、无 DB | **必须改 TS 代码并重新编译**(硬编码数组 `toolRegistry.ts:1244`,`run` 是内联函数) |
| 入参校验 | 仅 frontmatter 宽松解析 + 100KB 体积限制 | **有真实 zod 校验**(执行前 `inputSchema.parse`,`:1668`) |
| 治理字段 | `owner/status/risk_level/when_to_use` **全缺**(`parseFrontmatter` 不识别) | 同样无 `risk_level/approver`,`confirmationRequired` 是死字段(仅序列化) |
| 启停状态 | 存 frontmatter `enabled`,回写文件 | 无 |

### 接入规则

**Skill(改文件即接入):**
- frontmatter 必填治理字段:`name / description / when_to_use / owner / status / risk_level`。需扩 `parseFrontmatter` 解析这几个新字段。
- `status: draft` 不参与命中/路由;`active` 才可被编排选中;`deprecated` 只留复盘。
- 治理字段进 frontmatter(Git 可 diff/回滚),**不进运行时 DB**——对齐主原则与 CLAUDE.md。
- 渐进加载已就绪(列表不含正文、详情才注入 `content`),直接复用。

**Tool(编译期注册):**
- 保持编译期注册,**不改成 YAML 动态加载**(YAGNI——15 个 tool、内联 `run`,无第三方大量投稿场景)。
- `ToolDefinition` 补 `owner / riskLevel / whenToUse` 三字段,与 skill 对齐。
- **必须修一个 bug:让 `confirmationRequired`(或新的 `riskLevel: high`)真正生效**——当前执行路径不消费它,用研专项"高风险 tool 审批"依赖此。
- `inputSchema` 已有真实 zod 校验,保留;补 `outputSchema` 供报告 linter 用。

### 统一门槛 = registry linter(CI + 加载时各跑一次)

| 规则 | 拦截动作 |
|---|---|
| 缺 `owner / status / when_to_use` | 不进 `active` |
| `risk_level: high` 且无 `approver_rule` | 只能 `draft` |
| 输出无来源标注能力 | 不进 `active` |
| schema 不可解析 / 路径不存在 | 合并前 fail |
| `deprecated` 能力 | 不被新任务命中,只留复盘 |

**一句话:skill 提交合规文件夹即接入,tool 提交 PR 改代码 + 补治理字段,两者都过同一个 registry linter 门。**

---

## 二·补二 · 知识库双模式架构(codex-v2 继承)

回答:**知识库既要 (a) 服务项目内部 chat/skill/tool 检索,又要 (b) 直连外部已建好的 wiki/知识库。**

### 现状(核验结论)

- 知识库当前**只有一条路**:先摄入本地 `document_*` 表(仅支持 Markdown)→ ILIKE 关键词检索。**无任何"外部 wiki 当检索源"的机制**。
- 检索能力 `searchDocumentChunks` 已实现,但 **chat/skill/tool 都没接线**(`chat.ts:245` 只声明空数组从未调用)——**能力建好了没用起来**。
- 外部只读桥现成可复用:`oxygenConnector.ts`(execFile 调 CLI + `redactSensitiveText` 脱敏)、`researchToolAdapter.ts:210`(HTTP + 超时 + fallback)。

### 核心设计:抽象 KnowledgeSource 接口,检索不再假设"数据一定在本地表"

```text
interface KnowledgeSource {
  id: string
  kind: 'local_document' | 'external_wiki' | 'external_http_kb'
  sensitivity: 'public' | 'internal' | 'confidential'
  search(query, opts): Promise<RetrievedChunk[]>   // chunk 必带 source_ref(uri 或 sourceId)
}
```

**三层结构:**

| 层 | 内容 | 复用现成? |
|---|---|---|
| Source Registry(YAML 配置) | 声明有哪些源、类型、连接方式、sensitivity | 新增(配置,非 DB)→ `orchestrator/knowledge-source-registry.yaml` |
| `knowledgeRetrievalService.search()` | 按注册源并发查 → 合并 → rerank → 标来源 | 新增薄壳 |
| Providers(适配器) | `local_document` / `external_wiki` / `external_http_kb` | **全部复用现成桥** |

**接入形式不由"是不是 md/是不是数据库"决定,而由"系统如何使用它"决定**——系统消费的是 `RetrievedDocumentChunk` 契约,不是文件本身。三档:

- **模式 a(内部)→ `local_document` provider** = 现成 `searchDocumentChunks` + `document_*` 表。**关键补课:真正接进 chat/skill/tool**(现在没接)。此档必须 Markdown(`document_sources.source_format` CHECK 死锁 `'md'`,切块 pipeline 只认 `.md`)。
- **模式 b(外部直连)→ `external_wiki` provider** = 包 `oxygenConnector.ts`(execFile 调 `o2-kb`/`oxygen-metasearch`,已含脱敏)。
- **模式 b(外部直连)→ `external_http_kb` provider** = 抄 `researchToolAdapter.ts` 的 HTTP+超时+fallback。

### 两个关键决策

1. **外部知识不强制摄入本地表**——查询时实时拉取(可带 TTL 缓存),只把命中 chunk 的 `uri/hash/title` 落 `sources` 表做溯源,**不落 `document_chunks`**。否则违背"直连"语义,且外部 wiki 更新后本地副本会过期。
2. `document_sources` 补 `external_source / external_id / uri` 字段(现 `source_format` CHECK 死锁 `'md'`),让"可选摄入"场景也能标外部出处。

### 接入契约(见 `schemas/knowledge-source.schema.json`)

三条不可谈判的规则,少一条不准接:
1. **每条命中必须能反查来源**(uri 或 sourceId)→ 喂 `sourceService.linkArtifactSource`。无来源不进报告(承接 `cited` 无 `source_id` 直接 400 的铁律)。
2. **必须带 `sensitivity`**——`confidential` 出外部模型通道前被 context linter 拦截(MVP 可先只标记)。
3. **只读**——接入的外部源一律不回写。

**B/C 档的核心是 `result_mapping`:** 只要外部能返回 `{title, snippet, uri}` 三元组,**任何存储格式(PDF/Confluence/自建 ES)都能接入**——这就是"外部知识不要求你搬成 md 或数据库"的落点。

**MVP 收窄:** 先做 `local_document` 接线(补课)+ 1 个外部 provider(Oxygen 或 HTTP 二选一)。不上 pgvector,ILIKE + 外部原生检索够用。

---

## 二·补三 · 计划编排机制详解(codex-v2 继承)

回答三个具体问题:**计划如何生成、决策节点如何对应 skill/tool、不同需求如何生成针对性编排。** 这是三块里唯一"从零建"的,现状:LLM 无 JSON mode/retry、编排是状态机+顺序函数无 plan/step、中断-恢复完全不存在。

### 地基:结构化输出封装(必须先建)

抄 `modules/meetings/application/llmSemanticExtractor.ts:216` 已有的 zod 范式(`JSON.parse(extractJsonObject()) → zodSchema.parse() → 兜底`),封成通用函数放 `ai.ts`:

```text
structuredCompletion<T>(prompt, zodSchema, { retries: 1 }): Promise<T>
// 失败重试 1 次,再失败降级 need_clarify —— 段1/2/4 全靠它
```

### 3.1 计划如何生成 —— 一次"受约束的 LLM 结构化调用"

计划**不是代码 if-else 拼出来的**,是 LLM 在"喂给它的能力清单 + 决策节点结论"约束下,产出一份通过 zod 校验的 JSON。三步输入 → 一次调用 → 一个校验输出:

- **输入①:能力候选清单(机读摘要,非全文)。** 正是现成 `serializeTool`(`toolRegistry.ts:183`)和 `MarkdownSkill` 列表项(不含 `content`)产出的东西 —— `{ command, title, description, when_to_use, risk_level, inputSchema }`。
- **输入②:段2 已激活的决策节点及状态**(见 3.3)。
- **输入③:段1 的 ResearchTask**(task_type / research_goal / assumptions)。
- **一次调用:** `structuredCompletion<Plan>(prompt, planSchema)` —— "为每个 `need_execute` 节点挑最合适的 1 个能力,输出步骤数组"。
- **输出校验(planSchema,见 `schemas/execution-plan.schema.json`):** `actor_id` 必须真实存在于 registry 且 `status=active`(拿不到的能力名判非法 → 重试 1 次 → 仍失败降级 `need_clarify`);`risk=high` 强制 `approval_required=true`。**校验通过才写 `research_runs.plan_snapshot`,绝不在确认前 `createToolRun`** —— 这就是硬闸门。

一句话:**计划 = LLM 在"真实能力清单"这个封闭候选集里做选择填空,再用 zod 卡掉幻觉,不是自由发挥。**

### 3.2 决策节点如何对应 skill/tool —— 两级映射,不硬编码

节点→能力**故意不写死一对一**(写死就回到"引擎化杀死动态"的老路)。粗筛 + 精选两级:

- **粗筛(YAML,给 LLM 缩小范围,非强制路由):** `decision-graph.yaml` 每节点声明 `related_tags`,能力治理字段也带 `tags`。`related_tags` 只是"提示 LLM 这个节点大概率对应带这些 tag 的能力",**不是 `if node==D5 then call X` 的硬绑定**。
- **精选(LLM,真正的对应):** planBuilder 把"该节点 + tag 沾边的能力摘要"一起给 LLM,由 LLM 语义判断选哪个 `actor_id`,选中的名字回校验器验真。

**所以对应关系是运行时算出来的,不是配置表锁死的。** 粗筛缺失也不致命(多喂几个候选给 LLM);精选幻觉被 schema 兜住。

### 3.3 不同需求如何生成针对性编排 —— 靠"节点子集激活"

针对性**不来自** N 套预设模板,来自 `applies_to` 对决策节点池的**按需裁剪**(见 `orchestrator/decision-graph.yaml`):

```text
一句话 → 段1 定出 task_type
  → decisionGraph.ts 遍历节点池,只激活 applies_to 含该 task_type 的节点
  → 对激活节点,LLM 逐个判 6 态
  → 只有 need_execute 的节点进入 planBuilder 选能力
  → 生成的计划天然"只含这个任务真正需要的步骤"
```

同一个池子,不同任务激活不同子集:

| 用户需求 | task_type | 激活节点子集 | 生成的计划 |
|---|---|---|---|
| "给直播竞品做体验对标" | competitive_research | D1目标 / D5竞品 / D7产出(**不激活** D2/D3/D4/D6) | 竞品 skill + experience tool |
| "为新人群做画像研究" | user_research_planning | D1 / D3人群 / D6方法 / D7 + …… | persona tool + 方法 skill |
| "诊断某功能用户之声" | voc_diagnosis | D1 / D2访谈 / D3 / D6 / D7(**不激活** D4/D5) | voc skill + 方法 skill |

**针对性 = 同一池子,不同任务激活不同子集,LLM 在子集上填不同能力。** 加一种新任务 = 给相关节点加一个 `applies_to` 值 + 可能加一两个新节点,**不改任何编排代码**。

### 三者的连接点

知识源接入(补二)声明的 `tags/domain` 正是 planBuilder 做知识召回、辅助节点判态的检索键;`sensitivity` 横跨补二与本节——知识源标它、决策节点 `need_approval` 靠它触发审批。**同一套 metadata 喂三个用途:检索、路由提示、安全闸门。** 而补一的治理 linter 决定本节段2 **能选哪些 skill/tool**。三者共用一条铁律:**配置进 Git/YAML,运行时数据进 DB,结论必带来源。**

---

## 三、五处真正的缺口(唯一需要新写的部分)

### 缺口 -1:结构化输出地基 `structuredCompletion`(codex-v2 继承)

- **现状(核验)**:`ai.ts` 主调用 `chatCompletion` 返回 `string`,**无 JSON mode / response_format、无 retry**;现有结构化输出靠 prompt 写"只输出JSON" + 正则抠 `{...}`。
- **要新增**:`structuredCompletion<T>(prompt, zodSchema, {retries:1})`,抄 `llmSemanticExtractor.ts:216` 的 zod 范式。段1(ResearchTask)、段2(decision_state / plan)、段4(report)全依赖它。
- **为什么是缺口而非复用**:codex-v1 把它默认成"复用 `services/ai.ts` 即可",但 `ai.ts` 只给了裸文本调用,可校验 JSON 这套要自己封。属地基,排在所有编排任务之前。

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
frontend: 扩展 AIChat.tsx(对话工作台)+ Skills.tsx(能力库)+ ProjectAgentActivity.tsx(复盘)
          ⚠️ 前端零基础独立工作量,非"补个卡片":Message 类型仅 id/role/content/created_at、
             不消费 metadata、渲染仅 ReactMarkdown、传输是 3s 轮询。需扩 Message 类型 +
             按 metadata.type 分支渲染(plan 确认卡 / execution_update 进度 / report)+ 确认 mutation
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

- **T0 · 结构化输出地基(codex-v2 继承,排在最前)**:在 `services/ai.ts` 封装 `structuredCompletion<T>(prompt, zodSchema, {retries:1})`,抄 `modules/meetings/application/llmSemanticExtractor.ts:216` 的 zod 范式。
  验收:给定 prompt + zodSchema 稳定返回校验通过的对象;LLM 输出不合规自动重试 1 次;再失败抛可捕获错误(供上层降级 `need_clarify`)。**T4/T5/T6/T9 全依赖它,必须先完成。**
- **T1 · schema 文件协议**:建 `schemas/research-task.schema.json` / `decision-state.schema.json` /
  `research-report.schema.json` / `research-run.schema.json` + 一个校验脚本。
  **说明:`schemas/execution-plan.schema.json`(planSchema)、`schemas/knowledge-source.schema.json`、`orchestrator/decision-graph.yaml`、`orchestrator/knowledge-source-registry.yaml` 已在前序版本随文档产出,T1 只需补齐其余四个 + 校验脚本。**
  验收:样例文件全部通过校验;缺 owner/status/schema 的 skill 无法进 active;ResearchRun 状态枚举不可越权跳转。
- **T2 · 决策图**:`orchestrator/decision-graph.yaml` 已产出(D1–D7,声明 `applies_to`/`tier`/`related_tags`)。本任务改为:写 `domain/decisionGraph.ts` 加载器 + 单测覆盖"按 task_type 激活子集"。
  验收:节点含 `key/applies_to/tier`;竞品任务不激活用户访谈/眼动节点。
- **T3 · 模块骨架**:建 `backend/src/modules/research/`(domain/application/transport 三层)+
  `researchRoutes.ts` 挂到 `app.ts`,新增 `research_runs` migration。参照 `modules/meetings/` 结构。
  验收:`/api/research/*` 路由可访问;能创建 draft run;`npm run build` 通过。
- **T4 · 段1 任务理解 + run 状态机**:`researchOrchestrator` 一句话 → ResearchTask,**用 T0 的 `structuredCompletion`**(不是裸 `chatCompletion`),写入 `research_runs.structured_task`。
  验收:普通竞品需求识别为 `competitive_research`;缺研究目标进 `confirmations`;schema 不合规重试一次;状态只能从 `draft` 进入 `plan_pending_confirmation`。

### S1 单链路 · 竞品研究(P1)

- **T5 · 决策节点激活**:`domain/decisionGraph.ts` 按 `applies_to/tier` 激活子集,LLM 判 6 态;
  新增 `task_decision_states` 表写入,外键指向 `research_runs.id`。
  验收:每个激活节点有 reason + confidence;状态写 DB 可复盘;同一 run 下同一节点唯一。
- **T6 · 计划生成**:`planBuilder` 读 markdownSkill + toolRegistry 轻量摘要,LLM 选候选,生成 `plan_snapshot`。
  验收:计划每步绑定要调用的 skill/tool;高风险步骤标 `need_approval`;只更新 `research_runs.plan_snapshot`,不创建 `tool_runs`。
- **T7a · 计划确认硬闸门(后端)**:`POST /research/runs/:id/confirm` 等接口;确认前不 `createToolRun`;改假设 → 受影响 step 刷新 + run 回 `plan_pending_confirmation`(Q4 轻量重算)。
  验收:确认前 `tool_runs` 无执行记录;确认后 `research_runs.status=confirmed`。
- **T7b · 前端富消息改造(codex-v2 继承,零基础独立工作量)**:扩 `AIChat.tsx` 的 `Message` 类型消费 `metadata`;按 `metadata.type` 分支渲染 plan 确认卡 / execution_update 进度 / report;新增确认 mutation;沿用现有 3s 轮询看 run 推进(不上 WS)。
  验收:计划以确认卡呈现,假设可就地编辑,点确认才触发执行;执行进度可见。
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

### S1.5 多能力接入 + 知识库双模式(P1/P2)

- **T12 · skill 治理字段**:`markdownSkillRegistry` frontmatter 补 `owner/status/risk_level/when_to_use`;
  加 registry linter(缺字段不进 active)。见 §二·补一。
- **T13 · 迁移模板**:写 `migration-checklist.md` + skill 模板;用 1 个存量 skill(如 competitor-analysis)
  完成迁移演示 + 2-3 条 eval。
- **T14k · 知识库接线(codex-v2 继承,补课)**:抽 `knowledgeRetrievalService.search()` + `local_document` provider,**真正把现成 `searchDocumentChunks` 接进 chat/skill/编排**(现在没接线)。命中带 `source_ref` → `linkArtifactSource`。见 §二·补二。
  验收:段1/段2 能召回本地知识并在报告标来源;`chat.ts` 不再是空数组占位。
- **T15k · 外部知识源直连(codex-v2 继承)**:实现 1 个外部 provider(`external_wiki` 包 `oxygenConnector`,或 `external_http_kb` 抄 `researchToolAdapter` HTTP 模式)+ registry 加载 `knowledge-source-registry.yaml`。
  验收:draft 源不被检索;外部命中结果带 `uri` 可反查;`confidential` 源结果按策略处理。

### V2 延后(P2)

- **T14 · 数据分级**:`research_runs`/artifact 加 sensitivity/pii + context linter 拦截。
- **T15 · 飞书看板同步**:飞书为真相源,PG 存 `feishu_record_id`。

**推荐开发顺序(codex-v2)**:**T0(地基)** → T1+T2+T3 → T4 → T5+T6 → T7a+T7b → T8+T9 → T10+T11 → T12+T13 → T14k+T15k → (V2)。
T0 是所有 LLM 结构化调用的地基,必须最先做;T4 后做一次技术评审确认 run 状态机和薄编排层成立;
T9 后做 MVP 验收,跑通"一句话 → 确认计划 → 执行 skill/tool → 报告 → 历史复盘"再进多团队迁移。
知识库接线(T14k/T15k)可与多能力接入并行,不阻塞主链路 MVP。

---

## 八、与源方案的偏离(评审需说明)

1. **不引入 OpenAI Agents SDK**(源方案 P0 / Q5 强推)。理由:`CLAUDE.md` 硬约束 + 现有异步骨架
   (`executeToolRun`/`aiJobService`)已满足源方案要的三接口能力,引入 SDK 会与现有骨架重复、
   增加维护债与数据外发合规风险。源方案自己也留了"业务代码只依赖三接口"的抽象口子,本方案用
   现有实现填充这三个接口。
2. **不新建 8 张表,但新增 3 张必要表**。源方案多张表已有等价物,但 MVP 必须新增
   `research_runs` / `task_decision_states` / `research_execution_steps`。少于这三张,状态机和复盘会失真;
   多于这三张,容易与现有 `chat_sessions`/`tool_runs`/`sources` 重复造库。
3. **不把 `design_projects` 当 run 状态机**。`DesignProject` 是顶层容器,不是一次用研任务运行。run 状态单独建模,才能支持同一项目多次用研、失败重试、计划变更和历史复盘。
4. **(codex-v2 继承)计划确认闸门是纯新增,不复用 `requires_confirmation`**。核验证明该字段语义是"记忆写回前确认",与"计划执行前审批"是两回事。codex-v1 复用映射表在此处误判,本版已更正为"新增"。
5. **(codex-v2 继承)前端富消息渲染是独立工作量 + 结构化输出需先建地基**。`AIChat.tsx` 现为纯文本流不消费 `metadata`,做确认卡是零基础改造(T7b);`ai.ts` 无 JSON mode/retry,`structuredCompletion` 是所有段的地基(T0)。codex-v1 把这两块默认成"复用即可",本版单列为任务。
6. **(codex-v2 新增)版本管理不再自称 single source of truth**。版本文件只表示历史快照;当前执行入口由 `doc/用研AI专项与DesignOS结合落地方案-current.md` 固定声明,避免多个版本文件同时自称唯一事实源。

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
- 结构化输出范式(T0 抄它):`backend/src/modules/meetings/application/llmSemanticExtractor.ts:216`
- LLM 主调用:`backend/src/services/ai.ts`(`chatCompletion` 裸文本,无 JSON mode/retry)
- skill 渐进加载:`backend/src/services/markdownSkillRegistry.ts`(`designos-skills/`,`MarkdownSkill:12`)
- tool 注册 + 异步执行:`backend/src/services/toolRegistry.ts`(`ToolDefinition:58` / `serializeTool:183` / `createToolRun:1650` / `executeToolRun:1579` / `confirmToolRun:1834`)
- tool-adapter:`backend/src/services/researchToolAdapter.ts`(`runResearchTool:444`,kind 仅 persona/aesthetic/vision/experience)
- 知识检索(T14k 接线):`backend/src/services/documentKnowledgeService.ts`(`searchDocumentChunks:582`,`RetrievedDocumentChunk:26`)
- 外部只读桥(T15k 参考):`backend/src/services/oxygenConnector.ts`(execFile + `redactSensitiveText`)
- run 状态机新增:`backend/src/modules/research/domain/researchRun.ts` + `database/migrations/0xx_research_runs.sql`
- step 复盘新增:`database/migrations/0xx_research_execution_steps.sql`
- 溯源:`backend/src/services/sourceService.ts`(`linkArtifactSource:149`) + `database/migrations/030_sources_citations.sql`
- 确认收件箱:`backend/src/services/reviewInboxService.ts` + `routes/reviewItems.ts`
- 顶层容器:`database/migrations/015_design_project_workspace.sql` + `routes/designProjects.ts`
- **codex-v2 继承 schema/配置**:`schemas/knowledge-source.schema.json` / `schemas/execution-plan.schema.json` / `orchestrator/knowledge-source-registry.yaml` / `orchestrator/decision-graph.yaml`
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
