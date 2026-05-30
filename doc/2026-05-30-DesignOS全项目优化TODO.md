# DesignOS 全项目优化 TODO

> 目标：围绕性能、功能、交互体验、安全、架构和工程化，把当前 MVP 打磨成更稳定、可持续迭代的产品。

## P0｜必须优先处理

- [ ] **关闭开放注册的角色自选能力**
  - 类型：安全 / 权限
  - 问题：`POST /api/auth/register` 允许未登录用户传入任意 `role`，存在注册管理员或设计角色的风险。
  - 建议：关闭公开注册，改为管理员创建用户；或只允许注册为 `requester`，高权限角色由管理员调整。
  - 涉及文件：`backend/src/routes/auth.ts`
  - 验收：普通用户无法通过注册接口创建 `admin`、`designer`、`design_leader`。

- [ ] **修复 Dashboard 前后端数据契约不一致**
  - 类型：功能 / 数据正确性
  - 问题：前端读取 `totalRequirements`、`totalUsers`、`monthlyStats`，后端实际返回 `total`、`completed`、`inProgress`、`pending`、`statusBreakdown`。
  - 建议：统一字段名；补齐团队人数和近 6 个月趋势数据，或前端删除不存在的数据展示。
  - 涉及文件：`frontend/src/pages/Dashboard.tsx`、`backend/src/routes/dashboard.ts`
  - 验收：仪表盘所有数字、状态分布、趋势图均显示真实数据。

- [ ] **统一 AI 调用超时、降级和错误展示**
  - 类型：性能 / 稳定性 / 体验
  - 问题：初始分析已有短超时，但聊天、分析报告、全周期文档仍可能同步长时间阻塞。
  - 建议：在 `AIService` 统一配置超时、错误类型、兜底策略；长任务改为 job 状态轮询。
  - 涉及文件：`backend/src/services/ai.ts`、`backend/src/routes/chat.ts`、`backend/src/services/requirementService.ts`
  - 验收：AI 服务慢或不可用时，页面不会无限 loading，并能明确提示当前使用兜底结果或失败原因。

- [ ] **将需求删除改为软删除**
  - 类型：数据安全 / 审计
  - 问题：需求是真删除，资产和竞品是软删除，策略不一致；真删除会丢失审计线索。
  - 建议：为 `requirements` 增加 `deleted_at`、`deleted_by`，列表默认过滤，管理员可查看/恢复。
  - 涉及文件：`database/init.sql`、`database/migrations/*`、`backend/src/services/requirementService.ts`、`backend/src/routes/requirements.ts`
  - 验收：删除后普通列表不可见；数据库保留记录；管理员可恢复或查看删除记录。

## P1｜主流程体验优化

- [ ] **补齐需求详情页的设计交付操作**
  - 类型：功能闭环
  - 问题：后端有设计交付接口，但详情页缺少设计师提交交付物入口。
  - 建议：在详情页按角色和状态展示“提交设计稿/设计链接”表单。
  - 涉及文件：`frontend/src/pages/RequirementDetail.tsx`、`backend/src/services/requirementService.ts`
  - 验收：设计师在 `designing` 状态可提交预览图或设计链接，并推动状态到审核。

- [ ] **补齐评论、变更记录和活动日志体验**
  - 类型：协作 / 可追踪性
  - 问题：后端已有评论和变更接口，详情页没有完整呈现和操作。
  - 建议：详情页增加 Tab：评论、变更、活动日志；支持新增评论、发起变更、合并变更。
  - 涉及文件：`frontend/src/pages/RequirementDetail.tsx`、`backend/src/routes/requirements.ts`
  - 验收：用户能在需求详情中完成评论和变更追踪，不需要另找入口。

- [ ] **增强 AI 澄清环节的进度感**
  - 类型：交互体验
  - 问题：用户不知道还缺哪些信息、哪些必填、是否可跳过。
  - 建议：显示检查清单完成度、必填项数量、当前问题属于哪一项；支持“稍后补充”。
  - 涉及文件：`frontend/src/pages/SubmitRequirement.tsx`
  - 验收：用户能清楚知道当前需求还差几项、下一步该补什么。

- [ ] **资产库和竞品库删除增加二次确认**
  - 类型：交互 / 防误操作
  - 问题：删除按钮悬浮显示，触屏不友好，且无确认。
  - 建议：使用 `Popconfirm` 或明确的操作菜单；删除成功后刷新列表。
  - 涉及文件：`frontend/src/pages/DesignAssetLibrary.tsx`、`frontend/src/pages/CompetitorLibrary.tsx`
  - 验收：删除前有确认；触屏和键盘用户也能发现删除入口。

- [ ] **优化移动端布局**
  - 类型：响应式 / 可用性
  - 问题：固定侧边栏和 `marginLeft` 适合桌面，不适合手机。
  - 建议：桌面保留 Sider；移动端改 Drawer 或底部导航。
  - 涉及文件：`frontend/src/components/Layout.tsx`
  - 验收：手机宽度下不出现内容被侧栏挤压、横向溢出或操作不可见。

## P1｜性能优化

- [ ] **拆分前端大 chunk**
  - 类型：加载性能
  - 问题：构建存在超过 500KB 的大 chunk。
  - 建议：配置 Vite `manualChunks`，将 `antd`、`react-markdown`、表格/图表相关依赖分块。
  - 涉及文件：`frontend/vite.config.ts`、`frontend/src/App.tsx`
  - 验收：首屏 chunk 明显降低；构建警告减少或消失。

- [ ] **列表统一服务端分页、筛选和搜索**
  - 类型：性能 / 数据一致性
  - 问题：看板一次拉全量；资产/竞品后端支持分页但前端本地过滤。
  - 建议：React Query key 带查询参数；搜索、筛选、分页统一走服务端。
  - 涉及文件：`frontend/src/pages/Requirements.tsx`、`frontend/src/pages/MyRequirements.tsx`、`frontend/src/pages/Kanban.tsx`、`frontend/src/pages/DesignAssetLibrary.tsx`、`frontend/src/pages/CompetitorLibrary.tsx`
  - 验收：大数据量下页面仍流畅；分页、筛选结果与后端一致。

- [ ] **合并 Dashboard 多次统计查询**
  - 类型：后端性能
  - 问题：`/dashboard/stats` 连续执行多个 `COUNT`。
  - 建议：用一次聚合查询返回总数、完成数、进行中、待处理、状态分布和趋势。
  - 涉及文件：`backend/src/routes/dashboard.ts`
  - 验收：接口 SQL 查询次数减少；返回字段与前端契约一致。

- [ ] **降低 AI Chat 轮询成本**
  - 类型：性能 / 网络
  - 问题：聊天消息每 3 秒轮询一次，空闲时也请求。
  - 建议：发送后主动刷新；仅 pending 时短轮询；后续可升级 SSE/WebSocket。
  - 涉及文件：`frontend/src/pages/AIChat.tsx`、`backend/src/routes/chat.ts`
  - 验收：空闲聊天页面不持续打接口；发送消息后仍能及时看到回复。

## P1｜安全和数据治理

- [ ] **上传文件增加类型校验**
  - 类型：安全
  - 问题：资产/竞品上传只限制大小，不限制 MIME、扩展和文件头。
  - 建议：增加图片/安全文件 allowlist；拒绝 HTML、脚本、可执行文件；必要时对图片重编码。
  - 涉及文件：`backend/src/routes/assets.ts`、`backend/src/routes/competitors.ts`
  - 验收：危险文件无法上传或被静态服务执行。

- [ ] **生产环境禁止默认密钥和默认弱配置**
  - 类型：安全 / 运维
  - 问题：`JWT_SECRET`、数据库密码等存在默认值，默认账号密码写在文档中。
  - 建议：生产启动时强校验关键环境变量，不满足直接退出。
  - 涉及文件：`backend/src/config/index.ts`、`backend/src/index.ts`
  - 验收：生产环境缺少强密钥时无法启动。

- [ ] **按接口类型拆分限流策略**
  - 类型：安全 / 可用性
  - 问题：全局 `100/15min` 太粗，既可能误伤正常页面，也不能精准保护登录。
  - 建议：登录/注册严格限流；AI 接口独立限流；普通查询宽松限流。
  - 涉及文件：`backend/src/app.ts`、`backend/src/routes/auth.ts`
  - 验收：暴力登录被限制；正常页面刷新不易被误伤。

## P2｜架构和可维护性

- [ ] **抽取需求状态配置**
  - 类型：架构 / 重复代码
  - 问题：状态文案、颜色、优先级映射散落在多个页面。
  - 建议：前端抽 `requirementMeta.ts`；后端状态文案可选统一导出。
  - 涉及文件：`frontend/src/pages/*Requirement*.tsx`、`frontend/src/pages/Dashboard.tsx`、`frontend/src/pages/Kanban.tsx`
  - 验收：新增/修改状态只需改一处。

- [ ] **后端返回可执行操作 capabilities**
  - 类型：权限 / 体验一致性
  - 问题：前端复制了 `canAssign`、`canDelete` 等权限判断，容易与后端漂移。
  - 建议：需求详情和列表返回 `capabilities: { canDelete, canAssign, canStartClarify, ... }`。
  - 涉及文件：`backend/src/services/requirementService.ts`、`backend/src/routes/requirements.ts`、前端需求页面
  - 验收：按钮显示逻辑以后端返回为准，前端不再复制核心权限规则。

- [ ] **收敛状态机和业务动作接口**
  - 类型：架构
  - 问题：状态变更、生成文档、指派、删除等业务规则分散在 route/service/utils。
  - 建议：形成清晰的 `RequirementWorkflow` 模块，集中维护状态机、动作权限、前置条件。
  - 涉及文件：`backend/src/services/requirementWorkflow.ts`、`backend/src/services/requirementService.ts`
  - 验收：所有状态流转和动作权限都有单一来源。

- [ ] **引入测试数据库和事务回滚**
  - 类型：测试 / 工程化
  - 问题：现有 `check-api` 是真实 DB 冒烟测试，容易污染数据。
  - 建议：增加测试库配置；每个测试用例事务回滚或重建 fixture。
  - 涉及文件：`backend/src/scripts/check-api.ts`、`backend/src/utils/db.ts`
  - 验收：重复跑测试不污染开发数据。

- [ ] **补充前端 E2E 主链路测试**
  - 类型：测试 / 回归保护
  - 问题：没有覆盖“提交需求 → AI 分析 → 澄清 → 指派 → 设计交付 → 验收”的浏览器级回归。
  - 建议：使用 Playwright 增加核心流程测试。
  - 涉及文件：新增 `frontend/e2e/*` 或根目录 `tests/e2e/*`
  - 验收：核心角色链路可自动回归。

- [ ] **更新 README 与真实项目结构**
  - 类型：文档
  - 问题：README/JOYCODE 中提到 controllers/models 等目录，但当前代码结构并不一致。
  - 建议：按真实目录、当前 API、当前启动脚本更新文档。
  - 涉及文件：`README.md`、`JOYCODE.md`
  - 验收：新开发者按文档能完成启动、迁移、测试和理解模块分工。

## 推荐执行顺序

1. P0-1 关闭开放注册角色自选。
2. P0-2 修复 Dashboard 数据契约。
3. P0-3 统一 AI 超时与降级。
4. P1-1 补齐需求详情页设计交付。
5. P1-2 补齐评论、变更、活动日志。
6. P1-3 优化 AI 澄清体验。
7. P1 性能项：先 chunk 拆分，再列表分页，再 Dashboard 查询合并。
8. P2 架构项：状态配置、capabilities、状态机收敛。
9. 测试和文档收尾。
