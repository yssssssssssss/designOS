# DesignOS 全项目优化 TODO

> 目标：围绕性能、功能、交互体验、安全、架构和工程化，把当前 MVP 打磨成更稳定、可持续迭代的产品。

## P0｜必须优先处理

- [x] **关闭开放注册的角色自选能力**
  - 类型：安全 / 权限
  - 问题：`POST /api/auth/register` 允许未登录用户传入任意 `role`，存在注册管理员或设计角色的风险。
  - 建议：关闭公开注册，改为管理员创建用户；或只允许注册为 `requester`，高权限角色由管理员调整。
  - 涉及文件：`backend/src/routes/auth.ts`
  - 验收：普通用户无法通过注册接口创建 `admin`、`designer`、`design_leader`。
  - 执行状态：已完成。注册接口只接受省略 `role` 或 `requester`，高权限角色无法通过公开注册创建。

- [x] **修复 Dashboard 前后端数据契约不一致**
  - 类型：功能 / 数据正确性
  - 问题：前端读取 `totalRequirements`、`totalUsers`、`monthlyStats`，后端实际返回 `total`、`completed`、`inProgress`、`pending`、`statusBreakdown`。
  - 建议：统一字段名；补齐团队人数和近 6 个月趋势数据，或前端删除不存在的数据展示。
  - 涉及文件：`frontend/src/pages/Dashboard.tsx`、`backend/src/routes/dashboard.ts`
  - 验收：仪表盘所有数字、状态分布、趋势图均显示真实数据。
  - 执行状态：已完成。后端补齐 `totalRequirements`、`totalUsers`、`monthlyStats`，并将状态分布改为前端可直接读取的对象结构。

- [x] **统一 AI 调用超时、降级和错误展示**
  - 类型：性能 / 稳定性 / 体验
  - 问题：初始分析已有短超时，但聊天、分析报告、全周期文档仍可能同步长时间阻塞。
  - 建议：在 `AIService` 统一配置超时、错误类型、兜底策略；长任务改为 job 状态轮询。
  - 涉及文件：`backend/src/services/ai.ts`、`backend/src/routes/chat.ts`、`backend/src/services/requirementService.ts`
  - 验收：AI 服务慢或不可用时，页面不会无限 loading，并能明确提示当前使用兜底结果或失败原因。
  - 执行状态：已完成第一阶段。AI 调用统一使用 `AI_TIMEOUT_MS`，分析报告生成失败时返回本地兜底报告；异步 job 状态轮询不塞进本轮，后续作为独立性能/体验任务处理。

- [x] **将需求删除改为软删除**
  - 类型：数据安全 / 审计
  - 问题：需求是真删除，资产和竞品是软删除，策略不一致；真删除会丢失审计线索。
  - 建议：为 `requirements` 增加 `deleted_at`、`deleted_by`，列表默认过滤，管理员可查看/恢复。
  - 涉及文件：`database/init.sql`、`database/migrations/*`、`backend/src/services/requirementService.ts`、`backend/src/routes/requirements.ts`
  - 验收：删除后普通列表不可见；数据库保留记录；管理员可恢复或查看删除记录。
  - 执行状态：已完成。需求删除写入 `deleted_at/deleted_by`，普通查询过滤已删除需求，管理员可查看 `/api/requirements/deleted` 并通过恢复接口还原。

## P1｜主流程体验优化

- [x] **补齐需求详情页的设计交付操作**
  - 类型：功能闭环
  - 问题：后端有设计交付接口，但详情页缺少设计师提交交付物入口。
  - 建议：在详情页按角色和状态展示“提交设计稿/设计链接”表单。
  - 涉及文件：`frontend/src/pages/RequirementDetail.tsx`、`backend/src/services/requirementService.ts`
  - 验收：设计师在 `designing` 状态可提交预览图或设计链接，并推动状态到审核。
  - 执行状态：已完成。详情页为被指派设计师提供设计预览图/设计链接提交入口，提交后进入 `design_review`；API 冒烟已覆盖该链路。

- [x] **补齐评论、变更记录和活动日志体验**
  - 类型：协作 / 可追踪性
  - 问题：后端已有评论和变更接口，详情页没有完整呈现和操作。
  - 建议：详情页增加 Tab：评论、变更、活动日志；支持新增评论、发起变更、合并变更。
  - 涉及文件：`frontend/src/pages/RequirementDetail.tsx`、`backend/src/routes/requirements.ts`
  - 验收：用户能在需求详情中完成评论和变更追踪，不需要另找入口。
  - 执行状态：已完成。详情页新增评论、变更、活动日志 Tab；支持发布评论、发起变更、Leader/Admin 合并变更，后端同步限制普通用户合并权限。

- [x] **增强需求澄清环节的进度感**
  - 类型：交互体验
  - 问题：用户不知道还缺哪些信息、哪些必填、是否可跳过。
  - 建议：显示检查清单完成度、必填项数量、当前问题属于哪一项；支持“稍后补充”。
  - 涉及文件：`frontend/src/pages/SubmitRequirement.tsx`
  - 验收：用户能清楚知道当前需求还差几项、下一步该补什么。
  - 执行状态：已完成。澄清页新增完整度进度条、必填/部分满足/待补充统计、优先补充项提示；每个问题展示对应清单项和状态，并支持标记“稍后补充”。后端 `clarify-session` 统一返回清单元信息，前端不再硬编码必填规则。

- [x] **资产库和竞品库删除增加二次确认**
  - 类型：交互 / 防误操作
  - 问题：删除按钮悬浮显示，触屏不友好，且无确认。
  - 建议：使用 `Popconfirm` 或明确的操作菜单；删除成功后刷新列表。
  - 涉及文件：`frontend/src/pages/DesignAssetLibrary.tsx`、`frontend/src/pages/CompetitorLibrary.tsx`
  - 验收：删除前有确认；触屏和键盘用户也能发现删除入口。
  - 执行状态：已完成。资产库和竞品库删除操作改为常驻按钮 + `Popconfirm` 二次确认；删除成功后继续刷新列表，失败时展示错误提示。

- [x] **优化移动端布局**
  - 类型：响应式 / 可用性
  - 问题：固定侧边栏和 `marginLeft` 适合桌面，不适合手机。
  - 建议：桌面保留 Sider；移动端改 Drawer 或底部导航。
  - 涉及文件：`frontend/src/components/Layout.tsx`
  - 验收：手机宽度下不出现内容被侧栏挤压、横向溢出或操作不可见。
  - 执行状态：已完成。桌面保留固定侧边栏；移动端取消内容左偏移，改为顶部菜单按钮 + 抽屉导航，并降低内容内边距。已用 390px 移动视口验证无横向溢出、侧栏不渲染、抽屉可打开。

## P1｜性能优化

- [x] **拆分前端大 chunk**
  - 类型：加载性能
  - 问题：构建存在超过 500KB 的大 chunk。
  - 建议：配置 Vite `manualChunks`，将 `antd`、`react-markdown`、表格/图表相关依赖分块。
  - 涉及文件：`frontend/vite.config.ts`、`frontend/src/App.tsx`
  - 验收：首屏 chunk 明显降低；构建警告减少或消失。
  - 执行状态：已完成。新增 Vite `manualChunks`，将 React、AntD 核心/表格/表单/布局、图标、Markdown 等依赖拆分；最大 JS chunk 从约 595KB 降至约 372KB，500KB 大 chunk 警告消失。Rollup 仍提示部分 vendor circular chunk，后续若继续优化可结合按组件直导或减少 AntD 聚合导入处理。

- [x] **列表统一服务端分页、筛选和搜索**
  - 类型：性能 / 数据一致性
  - 问题：看板一次拉全量；资产/竞品后端支持分页但前端本地过滤。
  - 建议：React Query key 带查询参数；搜索、筛选、分页统一走服务端。
  - 涉及文件：`frontend/src/pages/Requirements.tsx`、`frontend/src/pages/MyRequirements.tsx`、`frontend/src/pages/Kanban.tsx`、`frontend/src/pages/DesignAssetLibrary.tsx`、`frontend/src/pages/CompetitorLibrary.tsx`
  - 验收：大数据量下页面仍流畅；分页、筛选结果与后端一致。
  - 执行状态：已完成。需求列表和我的需求改为服务端分页/搜索；资产库、竞品库使用后端 `meta` 分页并取消本地过滤；看板增加服务端搜索和每列限量返回，避免一次拉全量。后端 `/requirements` 补齐 `meta` 与 `q` 搜索，资产/竞品搜索覆盖标签，看板返回每列总数。

- [x] **合并 Dashboard 多次统计查询**
  - 类型：后端性能
  - 问题：`/dashboard/stats` 连续执行多个 `COUNT`。
  - 建议：用一次聚合查询返回总数、完成数、进行中、待处理、状态分布和趋势。
  - 涉及文件：`backend/src/routes/dashboard.ts`
  - 验收：接口 SQL 查询次数减少；返回字段与前端契约一致。
  - 执行状态：已完成。`/dashboard/stats` 改为单个 CTE 聚合查询返回总数、团队人数、状态分布和近 6 个月趋势，API 冒烟覆盖返回契约。

- [x] **降低 AI Chat 轮询成本**
  - 类型：性能 / 网络
  - 问题：聊天消息每 3 秒轮询一次，空闲时也请求。
  - 建议：发送后主动刷新；仅 pending 时短轮询；后续可升级 SSE/WebSocket。
  - 涉及文件：`frontend/src/pages/AIChat.tsx`、`backend/src/routes/chat.ts`
  - 验收：空闲聊天页面不持续打接口；发送消息后仍能及时看到回复。
  - 执行状态：已完成。前端取消固定 `refetchInterval: 3000`，改为发送消息后主动刷新，并仅在当前会话等待 AI 回复期间短轮询；请求结束或失败后立即停止轮询。

## P1｜安全和数据治理

- [x] **上传文件增加类型校验**
  - 类型：安全
  - 问题：资产/竞品上传只限制大小，不限制 MIME、扩展和文件头。
  - 建议：增加图片/安全文件 allowlist；拒绝 HTML、脚本、可执行文件；必要时对图片重编码。
  - 涉及文件：`backend/src/routes/assets.ts`、`backend/src/routes/competitors.ts`
  - 验收：危险文件无法上传或被静态服务执行。
  - 执行状态：已完成。资产缩略图和竞品截图上传统一使用图片 allowlist，校验 MIME、扩展名和文件头；拒绝 HTML 以及伪装 PNG 的脚本内容，失败时删除已落盘文件并返回 400。

- [x] **生产环境禁止默认密钥和默认弱配置**
  - 类型：安全 / 运维
  - 问题：`JWT_SECRET`、数据库密码等存在默认值，默认账号密码写在文档中。
  - 建议：生产启动时强校验关键环境变量，不满足直接退出。
  - 涉及文件：`backend/src/config/index.ts`、`backend/src/index.ts`
  - 验收：生产环境缺少强密钥时无法启动。
  - 执行状态：已完成。后端启动前执行生产配置校验，生产环境下默认/过短 `JWT_SECRET`、空或默认 `DB_PASS`、通配 `CORS_ORIGIN` 会直接阻止启动；开发环境保留本地默认便利性。

- [x] **按接口类型拆分限流策略**
  - 类型：安全 / 可用性
  - 问题：全局 `100/15min` 太粗，既可能误伤正常页面，也不能精准保护登录。
  - 建议：登录/注册严格限流；AI 接口独立限流；普通查询宽松限流。
  - 涉及文件：`backend/src/app.ts`、`backend/src/routes/auth.ts`
  - 验收：暴力登录被限制；正常页面刷新不易被误伤。
  - 执行状态：已完成。全局 API 限流放宽为普通请求保护；登录/注册增加更严格认证限流；聊天、澄清、生成报告等 AI 操作增加按用户维度的独立限流，API 冒烟覆盖连续错误登录触发 429。

## P2｜架构和可维护性

- [x] **抽取需求状态配置**
  - 类型：架构 / 重复代码
  - 问题：状态文案、颜色、优先级映射散落在多个页面。
  - 建议：前端抽 `requirementMeta.ts`；后端状态文案可选统一导出。
  - 涉及文件：`frontend/src/pages/*Requirement*.tsx`、`frontend/src/pages/Dashboard.tsx`、`frontend/src/pages/Kanban.tsx`
  - 验收：新增/修改状态只需改一处。
  - 执行状态：已完成。新增 `frontend/src/utils/requirementMeta.ts` 作为前端需求状态和优先级展示的单一来源；需求列表、我的需求、详情页、看板、仪表盘均改为引用该配置。保留长/短两套展示文案，避免看板和卡片文案变长导致 UI 挤压。

- [x] **后端返回可执行操作 capabilities**
  - 类型：权限 / 体验一致性
  - 问题：前端复制了 `canAssign`、`canDelete` 等权限判断，容易与后端漂移。
  - 建议：需求详情和列表返回 `capabilities: { canDelete, canAssign, canStartClarify, ... }`。
  - 涉及文件：`backend/src/services/requirementService.ts`、`backend/src/routes/requirements.ts`、前端需求页面
  - 验收：按钮显示逻辑以后端返回为准，前端不再复制核心权限规则。
  - 执行状态：已完成。后端为需求列表、详情、创建/更新返回 `capabilities`，包含删除、指派、提交设计、启动澄清、生成文档、评论、变更、合并变更和可用状态流转；需求列表和详情页按钮显示改为读取后端能力对象，API 冒烟覆盖列表与详情返回结构。

- [x] **收敛状态机和业务动作接口**
  - 类型：架构
  - 问题：状态变更、生成文档、指派、删除等业务规则分散在 route/service/utils。
  - 建议：形成清晰的 `RequirementWorkflow` 模块，集中维护状态机、动作权限、前置条件。
  - 涉及文件：`backend/src/services/requirementWorkflow.ts`、`backend/src/services/requirementService.ts`
  - 验收：所有状态流转和动作权限都有单一来源。
  - 执行状态：已完成。`requirementWorkflow` 统一承接状态流转、capabilities、删除/恢复/指派/提交设计/生成文档/合并变更等动作权限与前置条件；`requirementService` 只保留数据库读写、AI 调用和活动日志等副作用编排。补充 workflow 规则测试，并修正 API 冒烟脚本复用 `supertest.agent`，降低短连接抖动导致的假失败。
  - 追加修复：补上提需者本人从 `clarified` 生成分析报告、从 `pending_review` 生成全周期文档的状态流转，避免产品经理/提需者完成澄清后卡在当前页；同时把文档生成权限收进服务层校验，防止只靠前端按钮隐藏。

- [x] **引入测试数据库和事务回滚**
  - 类型：测试 / 工程化
  - 问题：现有 `check-api` 是真实 DB 冒烟测试，容易污染数据。
  - 建议：增加测试库配置；每个测试用例事务回滚或重建 fixture。
  - 涉及文件：`backend/src/scripts/check-api.ts`、`backend/src/utils/db.ts`
  - 验收：重复跑测试不污染开发数据。
  - 执行状态：已完成第一阶段。`utils/db` 增加基于 `AsyncLocalStorage` 的测试事务上下文，`query()` 在回滚上下文内自动复用同一 client；`check-api` 包裹在 `runWithRollback` 中执行，并断言 `API smoke%` 需求数量前后一致。保留真实测试库配置作为后续可选增强，当前已解决冒烟测试污染开发数据的问题。

- [x] **补充前端 E2E 主链路测试**
  - 类型：测试 / 回归保护
  - 问题：没有覆盖“提交需求 → AI 分析 → 澄清 → 指派 → 设计交付 → 验收”的浏览器级回归。
  - 建议：使用 Codex App 浏览器做主链路验证，并用 API 冒烟脚本覆盖同一角色状态链路。
  - 涉及文件：`backend/src/scripts/check-api.ts`、Codex App 浏览器验证流程
  - 验收：核心角色链路可自动回归。
  - 执行状态：已完成。已按用户确认使用 Codex App 内置浏览器完成主链路验证，覆盖提需者澄清、生成分析报告、生成全周期文档、指派入口可见、设计交付、Leader 审核、提需者验收，最终页面进入 `已完成`；`check-api` 同步覆盖提需者文档生成、指派前置、设计交付和协作记录链路。未新增 Playwright/Chromium 依赖。

- [x] **AI 长任务改为异步 job**
  - 类型：性能 / 交互体验
  - 问题：点击“开始 AI 分析/生成分析报告”后，后端仍会同步等待外部 AI 请求超时，再走本地兜底，用户感知为长时间 loading。
  - 建议：生成分析报告、全周期文档、澄清分析统一进入 job 队列，前端轮询 job 状态或后续升级 SSE/WebSocket。
  - 涉及文件：`backend/src/services/ai.ts`、`backend/src/services/requirementService.ts`、`backend/src/routes/requirements.ts`、相关前端页面。
  - 验收：按钮点击后 1 秒内返回任务状态；页面展示可取消/可重试进度；外部 AI 超时不阻塞当前 HTTP 请求。
  - 执行状态：已完成。新增内存 `aiJobService`，澄清分析、分析报告、全周期文档接口改为 `202 + jobId`，前端通过 `waitForAiJob` 轮询任务结果并更新页面；API 冒烟验证 job 提交、轮询完成和文档状态流转。当前 job 存储为单进程内存实现，多实例生产部署时再替换为数据库或队列。

- [x] **更新 README 与真实项目结构**
  - 类型：文档
  - 问题：README/JOYCODE 中提到 controllers/models 等目录，但当前代码结构并不一致。
  - 建议：按真实目录、当前 API、当前启动脚本更新文档。
  - 涉及文件：`README.md`、`JOYCODE.md`
  - 验收：新开发者按文档能完成启动、迁移、测试和理解模块分工。
  - 执行状态：已完成。README 和 JOYCODE 已按当前真实目录、启动脚本、测试命令、AI 异步 job API、软删除和生产配置校验更新。

## 推荐执行顺序

1. P0-1 关闭开放注册角色自选。
2. P0-2 修复 Dashboard 数据契约。
3. P0-3 统一 AI 超时与降级。
4. P1-1 补齐需求详情页设计交付。
5. P1-2 补齐评论、变更、活动日志。
6. P1-3 优化需求澄清体验。
7. P1 性能项：先 chunk 拆分，再列表分页，再 Dashboard 查询合并。
8. P2 架构项：状态配置、capabilities、状态机收敛。
9. 测试和文档收尾。
