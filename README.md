# DesignOS - 设计需求管理平台

DesignOS 是一个面向设计需求全生命周期的管理平台，覆盖需求提交、需求澄清、分析报告、全周期文档、设计交付、审核验收、评论和变更追踪。

## 技术栈

- 前端：React 18、TypeScript、Vite、Ant Design、TailwindCSS、React Query、Zustand
- 后端：Node.js、Express、TypeScript、PostgreSQL
- AI：OpenAI 兼容接口，支持 OpenAI / 京东云等 provider 配置

## 核心流程

1. 需求方创建需求。
2. AI 对照设计需求检查清单做完整度分析。
3. 需求方补充澄清信息。
4. 需求方或负责人生成分析报告和全周期文档。
5. 需求方、Design Leader 或管理员指派设计师。
6. 设计师提交设计预览图或设计链接。
7. Design Leader 审核，需求方验收。
8. 全流程保留活动日志、评论和变更记录。

## 快速开始

### 环境要求

- Node.js >= 18
- PostgreSQL >= 14

### 安装依赖

```bash
npm install
cd backend && npm install
cd ../frontend && npm install
```

### 数据库初始化

```bash
createdb designos
psql -U postgres -d designos -f database/init.sql
cd backend && npm run db:seed
```

如已有旧库，请按顺序执行 `database/migrations/*.sql`。

### 后端环境变量

在 `backend/.env` 配置：

```bash
PORT=8090
DB_HOST=localhost
DB_PORT=5432
DB_NAME=designos
DB_USER=postgres
DB_PASS=postgres
JWT_SECRET=designos-secret-key
CORS_ORIGIN=http://localhost:3000

AI_DEFAULT_PROVIDER=jdcloud
AI_TIMEOUT_MS=30000
AI_ANALYZE_TIMEOUT_MS=15000
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o
OPENAI_BASE_URL=
JDCLOUD_OPENAI_API_KEY=
JDCLOUD_OPENAI_AUDIT_MODEL=GPT-5.5
JDCLOUD_OPENAI_BASE_URL=

TAOBAO_DATABASE_URL=postgresql://your-local-user@localhost:5432/competitor_db
TAOBAO_SYNC_LIMIT=200
JD_COMPONENT_REFERENCES_DIR=/Users/heyunshen/work/PROJECT/jdc/jm-checktool/web/jm-ai-design-app_jd/references
JD_COMPONENT_ASSET_BASE_URL=http://127.0.0.1:8011
```

生产环境会拒绝默认弱 `JWT_SECRET`、默认数据库密码和通配 CORS。

### 外部知识源同步

`designOS` 只作为消费端和缓存层，不写回来源系统：

```bash
cd backend
npm run db:migrate
npm run sync:external
```

- `ai-taobao-app` 通过 `TAOBAO_DATABASE_URL` 只读同步已分析截图到 `competitor_references`。
- `jm-ai-design-app_jd` 通过 `JD_COMPONENT_REFERENCES_DIR` 读取 `spec-assets*.json`，同步规范组件到 `design_assets`。
- 同步使用 `external_source + external_id` 幂等 upsert，可重复运行。
- 只同步其中一个来源时可使用 `npm run sync:external -- --taobao-only` 或 `npm run sync:external -- --jd-only`。

### 启动服务

```bash
npm start
npm run status
npm run stop
```

也可以分别启动：

```bash
cd backend && npm run dev
cd frontend && npm run dev
```

访问：

- 前端：http://localhost:3000
- 后端健康检查：http://localhost:8090/health

## 项目结构

```text
designOS/
├── backend/
│   ├── src/
│   │   ├── config/       # 环境配置和生产配置校验
│   │   ├── middleware/   # 认证、角色校验、限流
│   │   ├── routes/       # Express API 路由
│   │   ├── scripts/      # 迁移、种子、冒烟检查
│   │   ├── services/     # AI、需求工作流、聊天、异步 job 等业务逻辑
│   │   ├── types/        # TypeScript 类型
│   │   └── utils/        # DB、访问控制、上传、校验、HTTP 错误
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/   # 布局等复用组件
│   │   ├── hooks/        # 前端 hooks
│   │   ├── pages/        # 页面级组件
│   │   ├── store/        # Zustand 状态
│   │   └── utils/        # API client、AI job 轮询、展示配置
│   └── package.json
├── database/
│   ├── init.sql
│   └── migrations/
├── doc/
└── scripts/              # 本地启动、停止、状态脚本
```

## 常用命令

```bash
cd backend && npm run test:workflow
cd backend && npm run test:api
cd backend && npm run build
cd frontend && npm run build
```

`test:api` 使用事务回滚上下文，避免 API 冒烟数据污染开发库。

## 主要 API

### 认证

- `POST /api/auth/login`
- `POST /api/auth/register`，公开注册只允许创建普通需求方。

### 需求

- `GET /api/requirements`
- `POST /api/requirements`
- `GET /api/requirements/:id`
- `DELETE /api/requirements/:id`，软删除。
- `GET /api/requirements/deleted`，管理员查看已删除需求。
- `PATCH /api/requirements/:id/restore`，管理员恢复。
- `PATCH /api/requirements/:id/status`
- `PATCH /api/requirements/:id/clarification`
- `PATCH /api/requirements/:id/assign`
- `PATCH /api/requirements/:id/design`
- `POST /api/requirements/:id/comments`
- `POST /api/requirements/:id/changes`
- `PATCH /api/requirements/:id/changes/:changeId/merge`

### AI 异步任务

以下接口返回 `202` 和 `data.job.id`，前端通过 job 轮询结果：

- `POST /api/requirements/clarify-session`
- `POST /api/requirements/clarify-session/generate-report`
- `POST /api/requirements/:id/generate-analysis`
- `POST /api/requirements/:id/generate-full-cycle`
- `GET /api/requirements/ai-jobs/:jobId`

当前 job 存储为单进程内存实现，适合本地和 MVP。多实例部署时应替换为数据库或队列存储。

### 聊天、用户、看板、资料库

- 需求澄清会话是提需和需求详情流程中的内部能力，不作为独立一级功能入口。
- `GET /api/chat/sessions`，支持按 `requirementId` 和 `type=clarification` 过滤。
- `POST /api/chat/sessions`，创建 `clarification` 会话时必须绑定具体需求。
- `GET /api/chat/sessions/:sessionId/messages`
- `POST /api/chat/sessions/:sessionId/messages`
- `GET /api/users`
- `GET /api/users/me`
- `GET /api/users/by-role/:role`
- `GET /api/dashboard/stats`
- `GET /api/dashboard/activity`
- `GET /api/dashboard/kanban`
- `GET|POST|PATCH|DELETE /api/assets`
- `GET|POST|PATCH|DELETE /api/competitors`
- `POST /api/external-sync/taobao`，仅 `admin` / `design_leader` 可触发。

## 默认账号

| 角色 | 用户名 | 密码 |
| --- | --- | --- |
| 管理员 | admin | 1111 |
| 需求方 | requester1 | 1111 |
| 设计 Leader | leader1 | 1111 |
| 设计师 | designer1 | 1111 |

默认账号仅用于本地开发和演示。
