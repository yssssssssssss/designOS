# DesignOS - 设计需求管理平台

基于AI的设计需求全流程管理平台，支持需求澄清、文档生成、设计流程管理和变更追踪。

## 技术栈

- **前端**: React 18 + TypeScript + Vite + Ant Design + TailwindCSS
- **后端**: Node.js + Express + TypeScript + PostgreSQL
- **AI**: OpenAI API (支持多模型扩展)

## 功能特性

### 角色与权限
- 管理员: 全量CRUD
- 需求方: 发起需求、验收
- 设计Leader: 点评、审核、分配
- 设计师: 承接设计任务

### 核心流程
1. 需求方创建需求
2. AI智能问答澄清需求（复用clarify-design-req skill）
3. 自动生成需求分析报告
4. 设计师初审 → 生成全周期文档（含竞品、历史项目、设计资产）
5. 设计师设计 → 提交leader审核 → 需求方验收
6. 全流程变更追踪

### AI功能
- 智能问答澄清需求
- 自动生成设计分析报告
- AI辅助设计审核

### 看板
- Kanban看板视图
- 按需求维度追踪进度
- 实时状态更新

## 快速开始

### 环境要求
- Node.js >= 18
- PostgreSQL >= 14

### 安装依赖

```bash
# 安装后端依赖
cd backend
npm install

# 安装前端依赖
cd ../frontend
npm install
```

### 配置环境变量

```bash
cp .env.example .env
# 编辑 .env 文件，配置数据库和AI密钥
```

### 初始化数据库

```bash
cd backend
# 使用psql执行初始化脚本
psql -U postgres -d designos -f ../database/init.sql

# 或创建数据库后执行
npm run db:seed
```

### 启动服务

```bash
# 启动后端（端口8080）
cd backend
npm run dev

# 启动前端（端口3000）
cd frontend
npm run dev
```

### 访问应用

- 前端: http://localhost:3000
- 后端API: http://localhost:8080
- API文档: http://localhost:8080/health

## 项目结构

```
designOS/
├── backend/           # Node.js后端
│   ├── src/
│   │   ├── config/    # 配置
│   │   ├── controllers/# 控制器
│   │   ├── middleware/# 中间件
│   │   ├── models/    # 数据模型
│   │   ├── routes/    # 路由
│   │   ├── services/  # 服务（AI等）
│   │   ├── types/     # TypeScript类型
│   │   └── utils/     # 工具函数
│   └── package.json
├── frontend/          # React前端
│   ├── src/
│   │   ├── components/# 组件
│   │   ├── pages/     # 页面
│   │   ├── store/     # 状态管理
│   │   └── utils/     # 工具函数
│   └── package.json
├── database/          # 数据库脚本
│   └── init.sql
└── README.md
```

## 默认账号

| 角色 | 用户名 | 密码 |
|------|--------|------|
| 管理员 | admin | 123456 |
| 需求方 | requester1 | 123456 |
| 设计Leader | leader1 | 123456 |
| 设计师 | designer1 | 123456 |

## API接口

### 认证
- POST /api/auth/register - 注册
- POST /api/auth/login - 登录

### 需求
- GET /api/requirements - 需求列表
- POST /api/requirements - 创建需求
- GET /api/requirements/:id - 需求详情
- PATCH /api/requirements/:id/status - 更新状态
- POST /api/requirements/:id/generate-analysis - 生成分析报告
- POST /api/requirements/:id/generate-full-cycle - 生成全周期文档

### AI聊天
- GET /api/chat/sessions - 会话列表
- POST /api/chat/sessions - 创建会话
- GET /api/chat/sessions/:id/messages - 消息列表
- POST /api/chat/sessions/:id/messages - 发送消息

### 用户
- GET /api/users - 用户列表（admin）
- GET /api/users/me - 当前用户

### 仪表板
- GET /api/dashboard/stats - 统计数据
- GET /api/dashboard/activity - 最近动态
- GET /api/dashboard/kanban - 看板数据

## License

MIT
