# DesignOS 项目架构图

> DesignOS 的核心架构可以概括为：以“项目”为中心，把需求、会议、群聊、竞品、资产、关系图谱、工具结果和团队经验统一进入项目上下文，再通过 AI 编排层和多层记忆系统形成持续增长的设计智能。

```mermaid
flowchart TB
  %% ===== 用户入口层 =====
  subgraph L1["用户入口层"]
    Home["首页 / AI 工作台"]
    ProjectEntry["项目入口"]
    ProjectRoom["项目 AI 作战室"]
    ToolEntry["工具入口\n独立 Web 工具 / Skill"]
  end

  %% ===== 设计业务层 =====
  subgraph L2["设计业务层"]
    Requirements["需求管理 / 需求定义"]
    Meetings["会议系统\n语音转写 / 总结 / AI 推荐"]
    GroupChat["群聊记录\n上传 / 总结 / 沉淀"]
    Competitor["竞品库 / 用研 / 历史案例"]
    Assets["资产库 / 图像生成 / 设计素材"]
    Kanban["任务看板 / 阶段进度"]
    Graph["关系图谱\n需求方 / 设计师画像"]
    Dashboard["仪表盘 / 项目复盘"]
  end

  %% ===== 项目上下文层 =====
  subgraph L3["项目上下文层"]
    ProjectContext["项目上下文中心"]
    Timeline["项目过程时间线"]
    Sources["关键来源\n需求 / 会议 / 群聊 / 工具结果"]
    Decisions["决策 / 行动 / 风险 / 争议点"]
  end

  %% ===== AI 编排层 =====
  subgraph L4["AI 编排层"]
    Chat["项目对话服务"]
    SkillRouter["显式 Skill 调用\n$memory / $brief / $research"]
    ToolOrchestrator["工具编排器\n外部工具弹窗 / 结果回流"]
    Semantic["语义分析器\n提取决策、行动、风险、变化"]
    Summary["总结与结构化生成"]
  end

  %% ===== 记忆系统层 =====
  subgraph L5["多层记忆系统"]
    Candidate["候选记忆\nAI 生成，等待确认"]
    PersonalMemory["个人记忆\n短期 / 中期 / 长期"]
    ProjectMemory["项目记忆\n项目成员共享"]
    TeamMemory["团队记忆\n跨项目复用"]
    Governance["记忆治理\n用户确认 / 可追溯 / 可撤回"]
  end

  %% ===== 数据层 =====
  subgraph L6["数据与存储层"]
    DB[("PostgreSQL")]
    Files["上传文件 / 语音 / 文档"]
    Embedding["向量索引 / 检索索引\n规划中"]
    Audit["审计记录 / 操作日志"]
  end

  %% ===== 外部能力层 =====
  subgraph L7["外部能力与模型层"]
    LLM["LLM Provider\n结构化分析 / 对话 / 总结"]
    ASR["Realtime ASR\n语音转文本"]
    ExternalTools["外部 Web 工具\n竞品、用研、图像、写作等"]
    Search["外部资料 / 搜索 / 知识源"]
  end

  %% ===== 连接关系 =====
  Home --> ProjectEntry --> ProjectRoom
  ProjectRoom --> ToolEntry

  ProjectEntry --> Requirements
  ProjectEntry --> Meetings
  ProjectEntry --> GroupChat
  ProjectEntry --> Competitor
  ProjectEntry --> Assets
  ProjectEntry --> Kanban
  ProjectEntry --> Graph
  ProjectEntry --> Dashboard

  Requirements --> ProjectContext
  Meetings --> ProjectContext
  GroupChat --> ProjectContext
  Competitor --> ProjectContext
  Assets --> ProjectContext
  Kanban --> ProjectContext
  Graph --> ProjectContext
  Dashboard --> ProjectContext

  ProjectContext --> Timeline
  ProjectContext --> Sources
  ProjectContext --> Decisions

  ProjectRoom --> Chat
  Chat --> SkillRouter
  ToolEntry --> ToolOrchestrator
  Meetings --> Semantic
  GroupChat --> Semantic
  Requirements --> Semantic
  Semantic --> Summary
  Semantic --> Decisions

  Chat --> ProjectContext
  SkillRouter --> ProjectContext
  ToolOrchestrator --> ProjectContext
  Summary --> Candidate
  Decisions --> Candidate

  Candidate --> Governance
  Governance --> PersonalMemory
  Governance --> ProjectMemory
  Governance --> TeamMemory

  PersonalMemory --> ProjectContext
  ProjectMemory --> ProjectContext
  TeamMemory --> ProjectContext

  ProjectContext --> DB
  Timeline --> DB
  Sources --> DB
  Decisions --> DB
  Candidate --> DB
  Files --> DB
  Audit --> DB
  DB --> Embedding

  Chat --> LLM
  Semantic --> LLM
  Summary --> LLM
  Meetings --> ASR
  ToolOrchestrator --> ExternalTools
  Competitor --> Search
  ExternalTools --> ToolOrchestrator
  ASR --> Meetings
  LLM --> Chat

  %% ===== 样式 =====
  classDef entry fill:#eef2ff,stroke:#5e5ce6,color:#1d1d1f,stroke-width:1px;
  classDef biz fill:#ecfdf5,stroke:#0f766e,color:#1d1d1f,stroke-width:1px;
  classDef context fill:#fff7ed,stroke:#b45309,color:#1d1d1f,stroke-width:1px;
  classDef ai fill:#eff6ff,stroke:#2563eb,color:#1d1d1f,stroke-width:1px;
  classDef memory fill:#f5f3ff,stroke:#7c3aed,color:#1d1d1f,stroke-width:1px;
  classDef data fill:#f8fafc,stroke:#475467,color:#1d1d1f,stroke-width:1px;
  classDef external fill:#fef2f2,stroke:#d92d20,color:#1d1d1f,stroke-width:1px;

  class Home,ProjectEntry,ProjectRoom,ToolEntry entry;
  class Requirements,Meetings,GroupChat,Competitor,Assets,Kanban,Graph,Dashboard biz;
  class ProjectContext,Timeline,Sources,Decisions context;
  class Chat,SkillRouter,ToolOrchestrator,Semantic,Summary ai;
  class Candidate,PersonalMemory,ProjectMemory,TeamMemory,Governance memory;
  class DB,Files,Embedding,Audit data;
  class LLM,ASR,ExternalTools,Search external;
```

## 架构讲解口径

### 1. 用户入口层

用户不是从单个功能进入系统，而是从首页或项目入口进入一个“项目上下文”。  
项目 AI 作战室是统一操作入口，用户可以在这里对话、查询记忆、调用工具、追问工具结果。

### 2. 设计业务层

业务层覆盖设计全周期：

- 设计前：需求定义、竞品、用研、历史案例、策略推荐
- 设计中：会议、群聊、任务看板、阶段目标、方案验证
- 设计后：资产沉淀、仪表盘、复盘、关系图谱、团队经验

这些模块不是孤立页面，它们产生的信息都会回流到项目上下文。

### 3. 项目上下文层

这是系统的核心中枢。  
所有需求、会议、群聊、工具结果、设计资产和角色画像，都会被组织成项目过程、关键来源和结构化结论。

项目上下文让 AI 不再是泛泛回答，而是基于当前项目的真实历史、资料和决策过程进行辅助。

### 4. AI 编排层

AI 编排层负责三类事情：

- 对话：回答项目相关问题，查询个人/项目/团队记忆
- 工具：通过显式 Skill 或外部 Web 工具完成任务
- 结构化：从会议、群聊、需求文档中提取决策、行动、风险、争议点和需求变化

这里的重点不是“自动猜测用户要用什么工具”，而是用户主动调用工具，AI 负责理解上下文和组织结果。

### 5. 多层记忆系统

记忆系统分为：

- 个人记忆：用户个人经验、偏好和工作习惯
- 项目记忆：项目成员共享的需求、决策、会议和资料结论
- 团队记忆：跨项目复用的方法论、风险模式和设计经验

AI 生成的内容不会直接进入组织记忆，而是先成为候选记忆，经过用户确认后才会沉淀。

### 6. 数据与存储层

当前核心数据存储在 PostgreSQL 中，包括项目、需求、会议、聊天、记忆候选、关系图谱、工具结果等。  
后续可以补充向量索引和检索层，用于更强的历史经验召回和跨项目知识复用。

### 7. 外部能力与模型层

系统可以接入：

- LLM：对话、总结、结构化分析、策略推荐
- Realtime ASR：会议语音转写
- 外部 Web 工具：竞品、用研、图像、写作等成熟工具
- 外部资料源：搜索、历史案例、知识库

外部工具的结果最终会回流到项目上下文和候选记忆中。

## 一句话总结

DesignOS 的架构不是“页面集合”，而是一个以项目上下文为核心的 AI Native 设计工作台。  
它通过设计业务模块采集过程数据，通过 AI 编排层理解和结构化信息，通过多层记忆系统沉淀个人、项目和团队经验，最终形成可持续增长的设计组织智能。
