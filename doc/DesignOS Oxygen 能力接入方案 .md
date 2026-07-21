# DesignOS Oxygen 能力接入方案

## 1. 目标

将 Oxygen-CLI 生态中的公司内部数据能力接入 DesignOS，使 DesignOS 能够读取内部商品、竞品、知识库、JoySpace、评论反馈、BI 等数据，并将这些数据纳入项目分析、工具运行、项目资料和记忆沉淀流程。

核心目标不是在 DesignOS 中新增一个独立的 Oxygen 页面，而是把 Oxygen 作为底层数据连接器，嵌入到 DesignOS 已有工作流中。

```text
用户目标
  -> DesignOS 工具 / 项目资料 / 对话 / 复盘
    -> Oxygen Connector
      -> oxygen-metasearch / o2-kb / webcli / comments / BI
    -> 归一化为 Source / ToolRun / MemoryCandidate
```

## 2. 当前状态

### 2.1 DesignOS 当前状态

DesignOS 已有能力：

- 项目工作台
- 项目对话
- 工具运行中心
- 竞品库
- 资料库
- 记忆管理
- 个人记忆 / 项目记忆 / 团队记忆
- 工具结果页
- 会议 Copilot
- Leader / 用户管理

这些模块已经具备承载 Oxygen 数据的产品位置。

### 2.2 本机 Oxygen 状态

当前电脑上没有可用的完整 `o2` 主入口：

```bash
o2
oxygen-cli
```

当前不可用。

但已安装可用的 Oxygen 子能力：

```bash
oxygen-metasearch
```

已验证：

- `oxygen-metasearch` 已安装
- token 文件存在
- doctor 通过
- smoke 通过
- 能力定位为京东商品搜索 / SKU 检索 / 商品推荐

因此第一阶段应优先接入 `oxygen-metasearch`，而不是完整接入 `o2` 能力市场。

## 3. 产品原则

### 3.1 不新增一级 Oxygen 入口

不建议在左侧导航新增 `Oxygen`。

原因：

- Oxygen 是能力来源，不是用户目标。
- 用户真正想做的是查竞品、查资料、查评论、生成报告、沉淀记忆。
- 如果把 Oxygen 做成独立入口，DesignOS 会变成工具集合，而不是项目 AI 工作台。

### 3.2 嵌入现有流程

Oxygen 能力应该嵌入：

| Oxygen 能力 | DesignOS 位置 | 用户感知 |
| --- | --- | --- |
| 商品搜索 / SKU 检索 | 竞品库、项目工具栏、项目资料 | 查竞品 / 查商品 |
| 内部知识库检索 | 项目对话、项目资料、AI 引用来源 | 查内部资料 |
| JoySpace 文档读取 | 项目资料 | 导入文档 |
| 评论 / 反馈查询 | 用户研究、舆情工具、项目复盘 | 查用户反馈 |
| BI / 指标查询 | 项目复盘、Leader 视图 | 查业务数据 |
| 报告上传 JoySpace | 工具结果页、复盘页 | 发布报告 |
| o2 工具发现 | 系统 > 数据连接器 | 管理内部工具 |

### 3.3 先只读，后写入

第一阶段只做只读能力。

允许：

- 查询商品
- 检索资料
- 导入文档
- 查询评论
- 查询指标口径
- 保存结果为项目资料
- 生成记忆候选

禁止：

- 自动上传 JoySpace
- 自动编辑内部文档
- 自动写入长期记忆
- 自动执行高风险 CLI

写操作必须进入确认流程。

## 4. 总体架构

```text
Frontend
  - 项目工具栏
  - 竞品库
  - 项目资料
  - 记忆管理
  - 系统连接器状态

Backend API
  - /api/connectors/oxygen/status
  - /api/connectors/oxygen/metasearch/search
  - /api/connectors/oxygen/sources/:sourceId

Oxygen Connector Service
  - 检测 CLI 是否存在
  - 执行 CLI
  - 超时控制
  - JSON 解析
  - 错误归一化
  - 脱敏

Oxygen CLI
  - oxygen-metasearch
  - later: o2 / webcli / o2-kb / comments / bdp-copilot

DesignOS Data Layer
  - tool_runs
  - project_sources 或 design_project_sources
  - competitor_references
  - tool_memory_candidates
  - memory_events
```

## 5. 数据流

### 5.1 商品/竞品搜索

```text
用户在项目工具栏点击“商品/竞品搜索”
  -> 输入关键词
  -> 后端创建 tool_run
  -> 后端调用 oxygen-metasearch
  -> 获取商品结果
  -> 归一化为 records
  -> 保存 tool_run.result
  -> 可选保存为项目资料 Source
  -> 可选生成记忆候选
  -> 前端展示结果页
```

### 5.2 项目资料沉淀

Oxygen 查询结果不应只停留在一次性工具结果中。

建议归一化为：

```ts
type ExternalSource = {
  id: string;
  projectId: string;
  sourceType: 'oxygen_metasearch' | 'oxygen_kb' | 'joyspace' | 'oxygen_comment' | 'oxygen_bi';
  title: string;
  query: string;
  records: Array<Record<string, unknown>>;
  summary?: string;
  raw?: unknown;
  createdBy: string;
  createdAt: string;
};
```

第一阶段如果不新增表，可以先放在 `tool_runs.result`，后续再抽象为统一 `project_sources`。

### 5.3 记忆候选生成

当 Oxygen 查询产生有价值结论时，只能生成候选记忆：

```text
oxygen result
  -> summary
  -> memory candidate
  -> 用户确认
  -> personal/project memory
  -> 可提升 team candidate
```

候选示例：

```json
{
  "target": "project",
  "type": "insight",
  "title": "折叠屏商品卖点集中在轻薄和影像",
  "content": "本次商品搜索结果显示，头部 SKU 的主要卖点集中在轻薄机身、影像能力和大屏办公场景，可作为项目视觉策略参考。",
  "source": "oxygen_metasearch"
}
```

## 6. 后端设计

### 6.1 新增 Connector Service

建议新增：

```text
backend/src/services/oxygenConnector.ts
```

职责：

- 检测 `oxygen-metasearch` 是否可用
- 执行 `doctor`
- 执行 `smoke`
- 执行 `search`
- 控制 timeout
- 解析 JSON
- 处理 stderr
- 将错误归一化为业务错误

核心接口：

```ts
type OxygenStatus = {
  o2Available: boolean;
  oxygenCliAvailable: boolean;
  metasearchAvailable: boolean;
  metasearchReady: boolean;
  tokenAvailable: boolean;
  installedConnectors: string[];
  errors: Array<{ connector: string; message: string }>;
};

type MetasearchRecord = {
  skuId?: string;
  name: string;
  price?: string | number;
  image?: string;
  itemUrl?: string;
  shopName?: string;
  isSelf?: boolean;
};

async function getOxygenStatus(): Promise<OxygenStatus>;

async function searchMetasearch(input: {
  query: string;
  limit?: number;
  timeoutMs?: number;
}): Promise<{
  records: MetasearchRecord[];
  raw: unknown;
}>;
```

### 6.2 执行命令方式

第一阶段直接调用：

```bash
oxygen-metasearch --json search "<query>"
```

注意事项：

- 不拼接 shell 字符串，使用 `spawn/execFile`
- 参数数组传递，避免注入
- 设置 timeout，例如 30s
- 限制返回体大小
- 捕获 stderr
- JSON parse 失败时返回明确错误

### 6.3 新增 API

建议新增：

```text
GET /api/connectors/oxygen/status
POST /api/connectors/oxygen/metasearch/search
```

#### `GET /api/connectors/oxygen/status`

用于系统页、工具页展示状态。

返回：

```json
{
  "success": true,
  "data": {
    "o2Available": false,
    "metasearchAvailable": true,
    "metasearchReady": true,
    "tokenAvailable": true,
    "installedConnectors": ["oxygen-metasearch"]
  }
}
```

#### `POST /api/connectors/oxygen/metasearch/search`

输入：

```json
{
  "projectId": "uuid",
  "query": "华为折叠屏手机",
  "limit": 20,
  "saveAsProjectSource": true,
  "generateMemoryCandidate": true
}
```

输出：

```json
{
  "success": true,
  "data": {
    "toolRunId": "uuid",
    "sourceId": "uuid",
    "records": [],
    "summary": "本次搜索发现...",
    "memoryCandidates": []
  }
}
```

### 6.4 权限

第一阶段允许角色：

- `admin`
- `design_leader`
- `designer`

不建议开放给：

- `requester`

后续可加入 Tool Grant：

```text
ai_tool_grants
  tool_id
  role
  user_id
  enabled
```

## 7. 前端设计

### 7.1 项目工具栏

在项目对话框下方工具栏新增：

```text
商品/竞品搜索
```

与现有工具并列：

- 模拟用户
- 美学量化
- 视觉评审
- 体验模型
- 商品/竞品搜索

打开后是弹窗，不跳转。

输入项：

- 搜索关键词
- 关联需求，可选
- 是否保存到项目资料
- 是否生成记忆候选

### 7.2 竞品库

在竞品库中新增数据来源筛选：

```text
来源：手动 / 外部同步 / Oxygen 商品搜索
```

支持从 Oxygen 搜索结果保存为竞品条目。

### 7.3 项目资料页

项目资料中新增来源类型：

```text
Oxygen 商品搜索
Oxygen 知识库
JoySpace 文档
评论反馈
BI 指标
```

第一阶段只实现：

```text
Oxygen 商品搜索
```

### 7.4 工具运行中心

工具运行中心显示：

- 工具名：商品/竞品搜索
- 状态：运行中 / 已完成 / 失败
- 数据来源：Oxygen
- 结果数量
- 记忆候选状态

不要显示内部命令，例如：

```text
oxygen-metasearch
```

内部命令只放到详情页元信息。

### 7.5 系统 > 数据连接器

第二阶段新增，不是第一阶段必须。

内容：

- Oxygen 状态
- 已安装 connector
- token 状态
- doctor 状态
- 最近调用记录
- 错误诊断

## 8. 数据库建议

### 8.1 第一阶段最小实现

不新增表，复用：

- `tool_runs`
- `tool_memory_candidates`
- `memory_events`

优点：

- 改动小
- 能快速验证真实数据链路

缺点：

- 项目资料沉淀能力弱
- 后续 JoySpace / KB / BI 接入会重复

### 8.2 第二阶段标准实现

新增统一外部来源表：

```sql
CREATE TABLE project_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES design_projects(id) ON DELETE CASCADE,
  source_type VARCHAR(80) NOT NULL,
  title VARCHAR(255) NOT NULL,
  query TEXT,
  summary TEXT,
  records JSONB NOT NULL DEFAULT '[]',
  raw JSONB,
  tool_run_id UUID REFERENCES tool_runs(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_project_sources_project
  ON project_sources(project_id, source_type, created_at DESC);
```

新增 connector 调用表：

```sql
CREATE TABLE connector_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connector VARCHAR(80) NOT NULL,
  command VARCHAR(120) NOT NULL,
  project_id UUID REFERENCES design_projects(id) ON DELETE SET NULL,
  input JSONB NOT NULL DEFAULT '{}',
  output JSONB,
  status VARCHAR(30) NOT NULL,
  error TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  started_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP WITH TIME ZONE
);
```

## 9. 安全边界

### 9.1 只读优先

第一阶段只允许：

- status
- doctor
- smoke
- search

禁止：

- login
- install
- update
- upload
- edit
- register
- action run

### 9.2 凭证处理

原则：

- token 不进入前端
- token 不写入数据库明文
- token 不进入日志
- stderr/stdout 需要做敏感字段过滤

敏感字段：

- token
- cookie
- app_key
- access_token
- sso
- authorization

### 9.3 命令执行

必须：

- 使用 `execFile` / `spawn`
- 禁止 shell 拼接
- 参数白名单
- timeout
- 输出大小限制
- 日志脱敏

### 9.4 写操作

后续支持 JoySpace upload/edit 时：

```text
preview
  -> 用户确认
  -> execute
  -> 写 connector_run
  -> 写 project_source
```

## 10. 实施阶段

### Phase 0：状态探测

目标：DesignOS 能知道本机是否具备 Oxygen 能力。

任务：

- 新增 oxygenConnector service
- 新增 status API
- 检测 `oxygen-metasearch`
- 执行 `doctor`
- 返回 token 和 ready 状态

验收：

- API 能返回 `metasearchAvailable: true`
- token 可用时返回 `tokenAvailable: true`
- 不存在 `o2` 时明确返回 `o2Available: false`

### Phase 1：商品/竞品搜索

目标：DesignOS 能通过 Oxygen 查询真实商品数据。

任务：

- 新增 metasearch search API
- 复用 `tool_runs`
- 标准化商品 records
- 前端新增“商品/竞品搜索”工具入口
- 结果页展示商品列表

验收：

- 在项目内输入关键词能返回商品结果
- 工具运行中心能看到任务
- 失败时展示明确错误
- 不暴露 token

### Phase 2：项目资料沉淀

目标：Oxygen 查询结果可以进入项目资料。

任务：

- 新增 `project_sources`
- 工具结果可保存为项目资料
- 项目资料页支持 Oxygen 来源
- AI 对话可引用这些来源

验收：

- 搜索结果能保存到项目资料
- 项目资料中可看到来源、记录和摘要
- AI 回答能引用该 Source

### Phase 3：记忆候选

目标：从 Oxygen 结果中提炼项目记忆候选。

任务：

- 基于搜索结果生成摘要
- 生成 `tool_memory_candidates`
- 在记忆管理页处理
- 记录 `memory_events`

验收：

- 用户可以确认写入项目记忆
- 可以忽略候选
- 结果页能看到候选状态

### Phase 4：完整 o2 接入

目标：接入完整 Oxygen 能力市场。

前置：

- 本机或服务端安装 `o2`
- 能执行 `o2 list --agent-json`
- 能执行 `o2 info`
- 能执行 `o2 skill`

任务：

- 系统 > 数据连接器
- Oxygen 工具发现
- 只读工具注册
- Tool Grant
- CLI 安全等级

验收：

- 能看到 o2 工具列表
- 能选择只读工具作为 DesignOS 工具
- 高风险工具不可直接执行

## 11. 推荐先接能力

### 第一优先级

```text
oxygen-metasearch
```

用途：

- 商品搜索
- 竞品分析
- SKU 数据
- 用户购买决策参考

原因：

- 当前本机已安装
- token 可用
- 只读
- 与 DesignOS 竞品库天然匹配

### 第二优先级

```text
webcli joyspace view/export/search
```

用途：

- 导入 JoySpace 文档
- 项目资料沉淀
- 复盘报告导入导出

原因：

- 与项目资料和文档沉淀强相关
- 价值高
- 但依赖浏览器和登录态，需要稍后接

### 第三优先级

```text
o2-kb / metasearch / internal knowledge search
```

用途：

- 内部资料检索
- 项目背景补全
- 设计策略生成

原因：

- 只读价值高
- 但需要完整 `o2` 或具体 CLI 可用

### 第四优先级

```text
oxygen-comment / feedback CLI
```

用途：

- 用户评论
- 舆情
- 产品反馈
- 体验问题归纳

原因：

- 与用户研究高度相关
- 但权限和数据敏感度更高

### 第五优先级

```text
bdp-copilot / BI
```

用途：

- 指标口径
- 数据复盘
- Leader 视图

原因：

- 商业价值高
- 但权限和安全要求最高

## 12. 不做什么

第一阶段不做：

- 不新增左侧 `Oxygen` 一级入口
- 不开放 `o2 install/update`
- 不开放 JoySpace 上传/编辑
- 不做自动写入长期记忆
- 不做自动工作流 Action
- 不让前端直接执行 CLI

## 13. 最终推荐

最推荐路径：

```text
Phase 0：Oxygen 状态探测
Phase 1：接入 oxygen-metasearch 商品/竞品搜索
Phase 2：搜索结果保存为项目资料
Phase 3：从搜索结果生成记忆候选
Phase 4：补齐 o2 能力市场和更多内部只读 connector
```

产品位置：

```text
项目工具栏：商品/竞品搜索
竞品库：Oxygen 数据来源
项目资料：Oxygen 查询结果
记忆管理：Oxygen 结果生成的候选记忆
系统设置：数据连接器状态
```

核心原则：

```text
Oxygen 是底层能力层；
DesignOS 保持项目工作流；
只读先行；
写操作确认；
所有结果可审计、可沉淀、可引用。
```

