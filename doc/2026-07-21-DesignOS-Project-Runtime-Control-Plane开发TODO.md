# DesignOS Project Runtime Control Plane 开发 TODO

日期：2026-07-21

配套方案：`doc/2026-07-21-DesignOS-Project-Runtime-Control-Plane优化开发方案.md`

## 执行原则

- 每个 Phase 必须可独立合并、独立回滚。
- 不新建统一 task 事实表，优先做只读聚合。
- 不绕过 memory candidate 和 review inbox。
- 不让 automation 自动执行外部 connector 或写正式 memory。
- 不引入 LangGraph / CrewAI / PI 等重型 agent framework。
- 新长任务优先复用 `tool_runs` / `ai_jobs` / `research_execution_steps`。
- 每个 Phase 都必须更新对应 `check-*.ts` 验证脚本。

## Phase 1：Project Work Runs 只读聚合

### 后端

- [x] 梳理现有 run 来源字段：`tool_runs`、`ai_jobs`、`research_runs`、`research_execution_steps`、meeting memory candidates。
- [x] 定义 `ProjectWorkRun` TypeScript 类型。
- [x] 新增 `projectWorkRunService`，只读聚合各 run 来源。
- [x] 实现 run kind 映射：`tool_run`、`research_run`、`meeting_candidate`。
- [x] 实现统一 status 映射：queued、running、completed、failed、waiting_confirmation、waiting_approval、cancelled、superseded。
- [ ] 聚合 source links：`project_sources`、`sources`、`artifact_sources`。Phase 1 最小收口暂缓，避免扩大范围。
- [x] 聚合 memory candidate summary，不复制候选状态。
- [x] 聚合 actions，但 action URL 必须指回原 endpoint。
- [x] 在 `designProjects` route 下新增 `GET /api/design-projects/:id/work-runs`。
- [x] 在 `designProjects` route 下新增 `GET /api/design-projects/:id/work-runs/:workRunId`。
- [x] 复用项目访问控制，不新增旁路权限。

### 前端

- [x] 新增 Project Work Runs API client，内嵌在项目工作台页面。
- [x] 项目详情页新增执行记录区块。
- [x] 实现 Work Runs 列表：类型、标题、状态、运行能力、时间和原始详情动作。
- [ ] 实现 Work Run 详情抽屉：summary、input、timeline 占位、output、sources、memory candidates、actions。Phase 1 最小收口暂缓，当前点击跳转原始详情。
- [x] 从执行记录卡片跳转到 Tools / Research / Meetings 原始详情入口。
- [x] 空项目显示空态，不报错。

### 验证

- [x] 新增 `backend/src/scripts/check-project-work-runs.ts`。
- [x] 新增 `backend/src/scripts/check-project-work-runs-api.ts`。
- [x] 在 `backend/package.json` 增加 `test:project-work-runs`。
- [x] 覆盖 tool run 映射。
- [x] 覆盖 research run 映射。
- [x] 明确 ai job 暂不纳入，原因是没有 project/requirement 持久化归属。
- [x] 覆盖 meeting candidate 映射。
- [x] 覆盖非法 workRunId 返回 400。
- [x] 运行 `cd backend && npm run build`。
- [x] 运行 `cd backend && npm run test:project-work-runs`。
- [x] 运行 `cd frontend && npm run build`。

### 验收标准

- [x] 一个 project 下能看到 tool run、research run、meeting candidate 的统一列表。
- [x] 点击 run 能跳到原始事实源详情。
- [x] 不创建第二套确认入口。
- [x] `GET /api/review-items` 行为不变。

## Phase 2：Run Events 与 Error Taxonomy

### 数据库

- [ ] 新增 migration：`work_run_events`。
- [ ] 字段包含 `project_id`、`run_kind`、`run_id`、`event_type`、`severity`、`message`、`payload`、`created_by`、`created_at`。
- [ ] 增加 event type 约束或应用层白名单。
- [ ] 增加 payload 大小限制策略。
- [ ] 增加索引：`project_id, created_at`；`run_kind, run_id, created_at`。

### 后端

- [ ] 新增 `workRunEventService`。
- [ ] 定义 event type 白名单。
- [ ] 定义 error category 枚举：validation_error、auth_error、permission_error、config_missing、external_unavailable、timeout、model_error、parse_error、database_error、unknown。
- [ ] 在 tool run start 写入 `started` event。
- [ ] 在 tool run success 写入 `completed` event。
- [ ] 在 tool run failure 写入 `failed` event 和 `error_category`。
- [ ] 在 source linking 时写入 `source_linked` event。
- [ ] 在 memory candidate 创建时写入 `memory_candidate_created` event。
- [ ] Project Work Run detail 聚合 events。
- [ ] 不把原始 stderr、token、cookie 全量写入 message。

### 前端

- [ ] Work Run 详情抽屉新增 Timeline。
- [ ] 展示 error category 和最近失败原因。
- [ ] 对可重试错误和不可重试错误做视觉区分。

### 验证

- [ ] 新增 `backend/src/scripts/check-work-run-events.ts`。
- [ ] 在 `backend/package.json` 增加 `test:work-run-events`。
- [ ] 覆盖 started / completed / failed event 写入。
- [ ] 覆盖 payload 大小限制。
- [ ] 覆盖 error_category 枚举。
- [ ] 覆盖 project access guard。
- [ ] 运行 `cd backend && npm run build`。
- [ ] 运行 `cd backend && npm run test:work-run-events`。
- [ ] 运行 `cd backend && npm run test:project-work-runs`。
- [ ] 运行 `cd frontend && npm run build`。

### 验收标准

- [ ] 每个 tool run 能看到开始、完成或失败事件。
- [ ] 失败能被归类。
- [ ] Work Run detail 能展示事件时间线。
- [ ] 现有 tool run 查询不受影响。

## Phase 3：Runtime Registry

### 数据库

- [ ] 新增 migration：`execution_runtimes`。
- [ ] 新增 migration：`runtime_capabilities`。
- [ ] `execution_runtimes` 支持 kind：in_process、local_daemon、external_service。
- [ ] `execution_runtimes` 支持 status：online、degraded、offline、disabled。
- [ ] `runtime_capabilities` 支持 read_only、supports_async、supports_cancel、sensitivity_level、status。
- [ ] 增加 capability key 唯一性约束，避免同一 runtime 下重复注册。

### 后端

- [ ] 新增 `runtimeRegistryService`。
- [ ] 启动时注册 in-process runtime。
- [ ] 注册现有 backend executor capability。
- [ ] 注册 research external service capability。
- [ ] 注册 Oxygen connector capability，并检查 CLI/config 可用性。
- [ ] 注册 JoySpace connector capability，并检查 CLI/config 可用性。
- [ ] 注册 Qwen ASR adapter status。
- [ ] 新增 routes：`GET /api/runtimes`。
- [ ] 新增 routes：`GET /api/runtimes/status`。
- [ ] 新增 routes：`GET /api/runtimes/capabilities`。
- [ ] 新增 routes：`POST /api/runtimes/:id/health-check`，限制 admin / design_leader。
- [ ] Project Work Runs 中展示 runtime/capability 信息。

### 前端

- [ ] 新增 Runtime API client。
- [ ] 在 Project Tools 或 Settings 中展示 Runtime 列表。
- [ ] 展示 online / degraded / offline / disabled。
- [ ] 展示 capability read-only 和 sensitivity level。
- [ ] 工具不可用时在入口显示原因，而不是执行后才报错。

### 验证

- [ ] 新增 `backend/src/scripts/check-runtimes.ts`。
- [ ] 在 `backend/package.json` 增加 `test:runtimes`。
- [ ] 覆盖 in-process runtime 注册。
- [ ] 覆盖 capability status。
- [ ] 覆盖 offline / config_missing 场景。
- [ ] 覆盖 health check 权限。
- [ ] 运行 `cd backend && npm run build`。
- [ ] 运行 `cd backend && npm run test:runtimes`。
- [ ] 运行 `cd backend && npm run test:tool-runs`。
- [ ] 运行 `cd frontend && npm run build`。

### 验收标准

- [ ] 不改现有 tool 执行也能看到 runtime / capability 状态。
- [ ] Oxygen / JoySpace 未配置时显示 offline 或 config_missing。
- [ ] Research service 未配置时显示 fallback path。
- [ ] runtime registry 不拥有 tool result。

## Phase 4：Connector Daemon 可选执行路径

### 数据库

- [ ] 新增 migration：`runtime_tasks`。
- [ ] 字段包含 runtime、project、tool_run、capability、status、input、result、error、claim / completion timestamps。
- [ ] 支持 status：queued、claimed、running、completed、failed、cancelled、expired。
- [ ] 增加 claim 幂等约束。
- [ ] 增加 expired task 回收查询索引。

### 后端

- [ ] 新增 `runtimeTaskService`。
- [ ] 新增 daemon 注册或绑定 token 机制。
- [ ] 新增 `POST /api/runtimes/:id/heartbeat`。
- [ ] 新增 `POST /api/runtimes/:id/tasks/claim`。
- [ ] 新增 `POST /api/runtimes/:id/tasks/:taskId/result`。
- [ ] 实现 task claim 幂等。
- [ ] 实现 task timeout / expired 释放。
- [ ] 实现 daemon result 回写 `tool_runs`。
- [ ] Oxygen connector 支持 optional daemon path。
- [ ] JoySpace connector 支持 optional daemon path。
- [ ] daemon offline 时 fallback 到 in-process path 或返回明确 unavailable。
- [ ] 所有 daemon 执行保持 read-only。

### Daemon

- [ ] 新增最小 `designos-connector-daemon` 入口。
- [ ] 支持配置 backend URL 和 token。
- [ ] 启动时探测 oxygen CLI path / version。
- [ ] 启动时探测 joyspace CLI path / version。
- [ ] 定期 heartbeat。
- [ ] polling claim task。
- [ ] 使用 `execFile` 执行只读命令。
- [ ] 返回结构化 JSON。
- [ ] 日志脱敏。
- [ ] 支持 SIGINT / SIGTERM 优雅退出。

### 前端

- [ ] Runtime 页面显示 daemon online / offline。
- [ ] Runtime 页面显示 daemon device/version。
- [ ] Work Run detail 显示 runtime task status。

### 验证

- [ ] 新增 `backend/src/scripts/check-runtime-tasks.ts`。
- [ ] 在 `backend/package.json` 增加 `test:runtime-tasks`。
- [ ] 新增 daemon smoke script。
- [ ] 覆盖 task claim 幂等。
- [ ] 覆盖 heartbeat 更新。
- [ ] 覆盖 expired task 释放。
- [ ] 覆盖 daemon result 回写 tool_run。
- [ ] 覆盖 daemon offline fallback。
- [ ] 运行 `cd backend && npm run build`。
- [ ] 运行 `cd backend && npm run test:runtime-tasks`。
- [ ] 运行 `cd backend && npm run test:runtimes`。
- [ ] 运行 `cd backend && npm run test:tool-runs`。
- [ ] 运行 daemon 本地 smoke。
- [ ] 运行 `cd frontend && npm run build`。

### 验收标准

- [ ] 不启动 daemon 时，现有 in-process connector 仍可工作。
- [ ] 启动 daemon 后，Oxygen / JoySpace 能通过 daemon 执行只读请求。
- [ ] backend 可以显示 daemon offline / degraded。
- [ ] daemon 执行失败不会污染正式 memory。
- [ ] token、cookie、路径敏感信息不进事件明文。

## Phase 5：Skill Asset Registry

### 数据库

- [ ] 新增 migration：`skill_assets`。
- [ ] 新增 migration：`skill_asset_versions`。
- [ ] 给 `tool_runs` 增加 nullable `skill_asset_id`。
- [ ] 给 `tool_runs` 增加 nullable `skill_asset_version_id`。
- [ ] 增加 skill key / version 唯一性约束。

### 后端

- [ ] 新增 `skillAssetService`。
- [ ] 从现有 Markdown skill registry 导入 asset metadata。
- [ ] 计算 content hash。
- [ ] 支持 status：draft、active、deprecated、archived。
- [ ] 执行 skill 时写入 `tool_runs.skill_asset_id` 和 version。
- [ ] deprecated skill 不进入默认推荐。
- [ ] historical run 可追溯旧 version。
- [ ] 新增 `GET /api/skill-assets`。
- [ ] 新增 `GET /api/skill-assets/:id`。
- [ ] 新增 `PATCH /api/skill-assets/:id/status`。

### 前端

- [ ] Skills 页面展示版本、状态、归属、适用阶段。
- [ ] Skill detail 展示历史版本和最近 runs。
- [ ] deprecated skill 增加明显标识。
- [ ] Work Run detail 展示关联 skill version。

### 验证

- [ ] 新增 `backend/src/scripts/check-skill-assets.ts`。
- [ ] 在 `backend/package.json` 增加 `test:skill-assets`。
- [ ] 覆盖 markdown skill 导入 asset。
- [ ] 覆盖 version hash。
- [ ] 覆盖 deprecated skill 不默认推荐。
- [ ] 覆盖 historical run 引用旧 version。
- [ ] 运行 `cd backend && npm run build`。
- [ ] 运行 `cd backend && npm run test:skill-assets`。
- [ ] 运行 `cd backend && npm run test:tool-runs`。
- [ ] 运行 `cd frontend && npm run build`。

### 验收标准

- [ ] Skills 页面能看到版本、状态、归属、适用阶段。
- [ ] 执行 skill 时写入 skill asset/version。
- [ ] skill 输出进入 memory 时仍走 candidate。
- [ ] deprecated skill 不再默认推荐，历史 run 不断链。

## Phase 6：Autopilot Suggestions

### 数据库

- [ ] 新增 migration：`project_automation_rules`。
- [ ] 新增 migration：`project_automation_suggestions`。
- [ ] rule 支持 status：active、paused、archived。
- [ ] rule 支持 trigger_type：cron、event、manual。
- [ ] suggestion 支持 status：pending、accepted、dismissed、expired。
- [ ] 增加 project / status / created_at 索引。

### 后端

- [ ] 新增 `projectAutomationService`。
- [ ] 新增 manual trigger 创建 suggestion。
- [ ] 新增最小 cron trigger runner，默认只在 backend 单实例内运行。
- [ ] cron 到点只创建 suggestion，不直接执行 tool。
- [ ] accept suggestion 后才调用现有 tool / research draft API。
- [ ] dismiss suggestion 后保留审计。
- [ ] accept / dismiss 写入 activity log。
- [ ] 未配置 runtime 时 suggestion 显示 unavailable，不执行。
- [ ] 新增 `GET /api/design-projects/:id/automation-rules`。
- [ ] 新增 `POST /api/design-projects/:id/automation-rules`。
- [ ] 新增 `PATCH /api/design-projects/:id/automation-rules/:ruleId`。
- [ ] 新增 `GET /api/design-projects/:id/automation-suggestions`。
- [ ] 新增 `POST /api/design-projects/:id/automation-suggestions/:suggestionId/accept`。
- [ ] 新增 `POST /api/design-projects/:id/automation-suggestions/:suggestionId/dismiss`。

### 初始规则

- [ ] 每周项目记忆体检建议。
- [ ] 会议 action item 逾期提醒。
- [ ] project sources 过期提醒。
- [ ] 长时间未确认 memory candidate 提醒。

### 前端

- [ ] Project Settings 新增 Automation Tab。
- [ ] 展示 automation rules。
- [ ] 支持 pause / resume / archive rule。
- [ ] 展示 pending suggestions。
- [ ] 支持 accept / dismiss suggestion。
- [ ] suggestion 明确展示不会自动执行。

### 验证

- [ ] 新增 `backend/src/scripts/check-automation-suggestions.ts`。
- [ ] 在 `backend/package.json` 增加 `test:automation-suggestions`。
- [ ] 覆盖 manual trigger 创建 suggestion。
- [ ] 覆盖 cron trigger 创建 suggestion。
- [ ] 覆盖 accept 才创建 run / draft。
- [ ] 覆盖 dismiss 保留审计。
- [ ] 覆盖无 runtime 时不执行，只提示 unavailable。
- [ ] 覆盖权限校验。
- [ ] 运行 `cd backend && npm run build`。
- [ ] 运行 `cd backend && npm run test:automation-suggestions`。
- [ ] 运行 `cd backend && npm run test:runtimes`。
- [ ] 运行 `cd backend && npm run test:project-work-runs`。
- [ ] 运行 `cd frontend && npm run build`。

### 验收标准

- [ ] 可以创建每周项目体检建议规则。
- [ ] 到期后生成 pending suggestion。
- [ ] 用户 accept 后才进入 research draft 或 tool run。
- [ ] dismiss 后保留审计记录。
- [ ] 未配置 runtime 时 suggestion 能提示 capability unavailable。

## 最小可行版本检查清单

如果先做 MVP，只完成以下项：

- [ ] Phase 1 全部完成。
- [ ] Phase 2 完成 tool run event 和 error category。
- [ ] Phase 3 完成 in-process runtime + connector health。
- [ ] 暂缓 Phase 4 daemon。
- [ ] 暂缓 Phase 5 skill asset。
- [ ] 暂缓 Phase 6 automation。

MVP 完成标准：

- [ ] 项目页能解释一次工具或研究执行的完整链路。
- [ ] 失败能定位到 error category。
- [ ] 外部 connector 可用性可提前看到。
- [ ] 不改变现有工具执行路径。
- [ ] 不改变 memory confirmation 路径。

## 全局回归命令

每个 Phase 合并前至少运行：

```bash
cd backend && npm run build
cd backend && npm test
cd frontend && npm run build
```

涉及具体子系统时额外运行：

```bash
cd backend && npm run test:tool-runs
cd backend && npm run test:research-execution
cd backend && npm run test:meeting-api
cd backend && npm run test:review-items
cd backend && npm run test:sources
```

## 最终验收

- [ ] DesignProject 是唯一顶层容器，方案没有退回 requirement tracker。
- [ ] 没有新建 `review_items` 表。
- [ ] 没有绕过 candidate confirmation。
- [ ] 没有让 AI 输出直接成为正式 memory。
- [ ] 没有让 connector 写回外部系统。
- [ ] 没有引入重型 agent framework。
- [ ] 每个新增表都有明确 owner 和回滚策略。
- [ ] 每个新增 API 都有权限校验。
- [ ] 每个新增长任务都有状态、事件、失败分类和恢复动作。
- [ ] 前端能从项目视角解释 run、source、artifact、candidate、memory 的关系。
