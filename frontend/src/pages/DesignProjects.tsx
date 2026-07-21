import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Form, Input, Modal, Select, Spin, Tag, message } from 'antd';
import {
  AppstoreOutlined,
  CheckCircleOutlined,
  CloseCircleFilled,
  CodeOutlined,
  EditOutlined,
  FileTextOutlined,
  GlobalOutlined,
  PaperClipOutlined,
  PictureOutlined,
  ProjectOutlined,
  SendOutlined,
  ThunderboltOutlined,
  SoundOutlined,
  TranslationOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  archiveProjectMemory,
  confirmProjectToolRun,
  createDesignProject,
  createProjectChatSession,
  createProjectToolRun,
  getDesignProject,
  getDesignProjects,
  getMarkdownSkills,
  getProjectChatMessages,
  getProjectChatSessions,
  getProjectSourcePreview,
  getProjectToolRuns,
  getProjectTools,
  getProjectToolStatus,
  sendProjectChatMessage,
  uploadMarkdownSkill,
} from '../features/projects/api';
import { getToolDisplayName } from '../utils/toolDisplay';
import {
  ProjectAestheticToolEntry,
  ProjectExperienceToolEntry,
  ProjectPersonaToolEntry,
  ProjectVisionToolEntry,
  ResearchToolKey,
  researchToolSummaries,
} from './projectResearchTools';

type ProjectStage = 'before_design' | 'designing' | 'after_design';

type DesignProject = {
  id: string;
  name: string;
  description?: string | null;
  status: 'active' | 'paused' | 'archived';
  stage: ProjectStage;
  owner_name?: string | null;
  team_name?: string | null;
  requirement_count: number;
  meeting_count: number;
  stakeholder_count: number;
  updated_at: string;
};

type ProjectDetail = DesignProject & {
  requirements?: Array<{
    id: string;
    title: string;
    status: string;
    updated_at: string;
  }>;
  stakeholders?: Array<{
    id: string;
    name: string;
    department?: string | null;
    relation_type: string;
  }>;
  timeline?: Array<{
    type: string;
    title: string;
    description: string;
    occurred_at: string;
    source_id: string;
    source_type: string;
    action_url?: string | null;
  }>;
  memorySummary?: {
    personal: { confirmed: number; pending: number };
    project: { confirmed: number; pending: number };
    team: { confirmed: number; pending: number };
  };
};

type ProjectTimelineEvent = NonNullable<ProjectDetail['timeline']>[number];

type CreateProjectValues = {
  name: string;
  description?: string;
  stage?: ProjectStage;
};

type ChatSession = {
  id: string;
  title?: string | null;
  session_type: 'clarification' | 'design_review' | 'general';
  metadata?: {
    designProjectId?: string;
  };
};

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sessionId?: string;
  metadata?: {
    memoryNotice?: boolean;
    written?: unknown[];
    documentReferences?: DocumentReference[];
    projectContextSources?: ProjectContextSource[];
    [key: string]: unknown;
  };
  created_at: string;
};

type ProjectContextSource = {
  id: string;
  kind: string;
  title: string;
  summary?: string | null;
  url?: string | null;
};

type DocumentReference = {
  id: string;
  collectionName: string;
  relativePath: string;
  sourceTitle?: string | null;
  chunkTitle?: string | null;
  headingPath?: string[];
  score?: number;
};

function isDuplicateOptimisticUserMessage(message: ChatMessage, persistedMessages: ChatMessage[]) {
  if (!message.id.startsWith('local-user-') || message.role !== 'user') return false;

  return persistedMessages.some((persisted) =>
    persisted.role === 'user' &&
    persisted.content === message.content
  );
}

function isDuplicateOptimisticToolMessage(message: ChatMessage, persistedMessages: ChatMessage[]) {
  if (!message.id.startsWith('local-tool-') || message.role !== 'assistant') return false;
  const toolRunId = typeof message.metadata?.toolRunId === 'string' ? message.metadata.toolRunId : null;
  if (!toolRunId) return false;

  return persistedMessages.some((persisted) =>
    persisted.role === 'assistant' &&
    persisted.metadata?.toolRunId === toolRunId
  );
}

type ProjectChatSkill = {
  command: string;
  title: string;
  description: string;
  usage: string;
  placeholder: string;
  aliases?: string[];
  requiresInput?: boolean;
  confirmationRequired?: boolean;
  scope?: 'private' | 'project';
  kind?: 'tool' | 'markdown_skill';
  name?: string;
  content?: string;
};

type ToolRun = {
  id: string;
  command: string;
  title: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'requires_confirmation' | 'cancelled';
  input: {
    text?: string;
  };
  result: {
    summary?: string;
    query?: string;
    overview?: OxygenProductOverview;
    records?: Array<OxygenProductRecord | JoyspaceSearchRecord>;
    memories?: Array<{
      id: string;
      type: string;
      title: string;
      content: string;
      created_at: string;
    }>;
    candidate?: {
      type: string;
      title: string;
      content: string;
    };
    memoryCandidate?: {
      target: 'personal' | 'project';
      type: string;
      title: string;
      content: string;
    };
    memory?: {
      id: string;
      title: string;
      content: string;
    };
    model?: Record<string, unknown>;
    tools?: Array<{
      command: string;
      title: string;
      status: string;
    }>;
  };
  error?: string | null;
  created_at: string;
  chat_session_id?: string | null;
};

type ToolRuntimeStatus = {
  command: string;
  title: string;
  status: 'ready' | 'degraded' | 'unavailable';
  message: string;
  dependencies: string[];
};

type ProjectSourceSummary = {
  id: string;
  source_kind: string;
  source_title: string;
  summary?: string | null;
  created_at: string;
};

type OxygenProductRecord = {
  id?: string;
  title?: string;
  url?: string | null;
  imageUrl?: string | null;
  price?: string | number | null;
  shopName?: string | null;
  brand?: string | null;
  isSelf?: boolean | null;
};

type JoyspaceSearchRecord = {
  id?: string;
  title?: string;
  author?: string | null;
  erp?: string | null;
  url?: string | null;
  scope?: string | null;
  preview?: string | null;
  updatedAt?: string | null;
};

type OxygenProductOverview = {
  total?: number;
  priceMin?: number | null;
  priceMax?: number | null;
  primaryPrice?: number | null;
  selfCount?: number;
  shopDistribution?: Record<string, number>;
  topRecords?: OxygenProductRecord[];
};

function isToolRunPending(status: ToolRun['status']) {
  return status === 'running' || status === 'queued';
}

type NativeResearchToolEntry = {
  key: ResearchToolKey;
  label: string;
  description: string;
  icon: React.ReactNode;
};

type ExternalToolEntry = {
  key: string;
  label: string;
  description: string;
  url?: string;
  icon: React.ReactNode;
};

const fallbackProjectSkills: ProjectChatSkill[] = [
  {
    command: '$memory.search',
    title: '查询记忆/经验',
    description: '检索当前项目已确认的共享记忆。',
    usage: '$memory.search 搜索链路体验优化的历史经验',
    placeholder: '输入要查询的项目、经验或关键词',
    aliases: ['$memory', '$search.memory'],
    requiresInput: true,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$memory.propose',
    title: '创建候选项目记忆',
    description: '把可复用结论提炼为候选记忆，等待确认。',
    usage: '$memory.propose 首屏效率优先适用于转化目标项目',
    placeholder: '输入要沉淀的经验或方法论',
    aliases: ['$memory.save', '$knowledge.propose'],
    requiresInput: true,
    confirmationRequired: true,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$system.info',
    title: '查询系统/模型配置',
    description: '查看当前项目助手使用的模型和工具状态。',
    usage: '$system.info',
    placeholder: '无需额外输入',
    aliases: ['$model', '$system'],
    requiresInput: false,
    confirmationRequired: false,
    scope: 'private',
    kind: 'tool',
  },
  {
    command: '$project.context',
    title: '读取项目上下文',
    description: '显式读取项目概况、需求、资料、记忆和工具运行。',
    usage: '$project.context',
    placeholder: '可留空，或输入关注点',
    aliases: ['$project', '$项目上下文'],
    requiresInput: false,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$project.sources',
    title: '汇总项目资料',
    description: '显式汇总当前 active 项目资料，不读取归档资料。',
    usage: '$project.sources',
    placeholder: '可留空，或输入要关注的资料方向',
    aliases: ['$sources', '$项目资料'],
    requiresInput: false,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$project.gaps',
    title: '分析证据缺口',
    description: '检查需求、资料、会议和记忆是否足够支撑后续设计。',
    usage: '$project.gaps',
    placeholder: '可留空，或输入要检查的证据方向',
    aliases: ['$gaps', '$证据缺口'],
    requiresInput: false,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$project.next',
    title: '推荐下一步',
    description: '基于当前证据状态给出下一步项目推进动作。',
    usage: '$project.next',
    placeholder: '可留空，或输入当前卡点',
    aliases: ['$next', '$下一步'],
    requiresInput: false,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$oxygen.search',
    title: 'Oxygen 商品/竞品搜索',
    description: '通过 oxygen-metasearch 查询真实商品、SKU 和竞品线索。',
    usage: '$oxygen.search 搜索要分析的商品、品类或竞品关键词',
    placeholder: '输入商品、品类、SKU 或竞品关键词',
    aliases: ['$oxygen', '$product.search', '$competitor.search', '$商品搜索', '$竞品搜索'],
    requiresInput: true,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$oxygen.kb',
    title: 'Oxygen 知识库检索',
    description: '通过 o2-kb 查询内部知识库、历史资料和规范。',
    usage: '$oxygen.kb 搜索内部知识库关键词',
    placeholder: '输入要检索的内部资料、规范或历史案例关键词',
    aliases: ['$kb.search', '$knowledge.search', '$知识库'],
    requiresInput: true,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$oxygen.comments',
    title: 'Oxygen 评论/反馈查询',
    description: '通过 oxygen-comment 查询商品评论和用户反馈。',
    usage: '$oxygen.comments 输入商品名或 SKU',
    placeholder: '输入商品名、SKU 或反馈关键词',
    aliases: ['$comments.search', '$feedback.search', '$评论查询', '$用户反馈'],
    requiresInput: true,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$joyspace.search',
    title: 'JoySpace 文档搜索',
    description: '通过 Oxygen WebCLI 查询 JoySpace 文档、历史方案和内部资料。',
    usage: '$joyspace.search 搜索文档关键词 --limit 10 --scope auto',
    placeholder: '输入要检索的 JoySpace 文档关键词',
    aliases: ['$joyspace', '$doc.search', '$docs.search', '$文档搜索', '$资料搜索'],
    requiresInput: true,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$research.persona',
    title: '模拟用户',
    description: '模拟目标用户对当前项目或方案的反馈。',
    usage: '$research.persona 描述要评估的设计方案、目标用户或问题',
    placeholder: '描述要让模拟用户评审的方案、页面或问题',
    aliases: ['$persona', '$模拟用户'],
    requiresInput: true,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$research.aesthetic',
    title: '美学量化',
    description: '从视觉层级、注意力、对比和信息密度角度评估设计风险。',
    usage: '$research.aesthetic 描述要量化评估的设计稿或视觉问题',
    placeholder: '描述要量化分析的设计稿、首屏、ROI 或视觉问题',
    aliases: ['$aesthetic', '$美学量化'],
    requiresInput: true,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$research.vision',
    title: '视觉评审',
    description: '从视觉专家视角评估层级、可读性和行动点。',
    usage: '$research.vision 描述要评审的视觉方案或页面',
    placeholder: '描述要视觉评审的页面、方案、风险或目标',
    aliases: ['$vision', '$视觉评审'],
    requiresInput: true,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
  {
    command: '$research.experience',
    title: '体验模型评估',
    description: '用体验模型框架评估认知负担、任务路径和决策摩擦。',
    usage: '$research.experience 描述要评估的体验链路或方案',
    placeholder: '描述要用体验模型评估的链路、场景或方案',
    aliases: ['$experience', '$体验模型'],
    requiresInput: true,
    confirmationRequired: false,
    scope: 'project',
    kind: 'tool',
  },
];

const stageMeta: Record<ProjectStage, { label: string; detail: string; color: string; tools: string[] }> = {
  before_design: {
    label: '设计前',
    detail: '分析 / 策略',
    color: '#5e5ce6',
    tools: ['用研分析', '竞品分析', '历史案例', '设计策略', '原型生成'],
  },
  designing: {
    label: '设计中',
    detail: '协作 / 验证',
    color: '#0f766e',
    tools: ['会议', '群聊总结', '目标校准', '方案验证', '风险提取'],
  },
  after_design: {
    label: '设计后',
    detail: '审核 / 回收',
    color: '#b45309',
    tools: ['规范审核', '模拟 AB', '舆情监控', '数据回收', '上线复盘'],
  },
};

const processTypeMeta: Record<string, { label: string; tone: string }> = {
  project: { label: '项目', tone: '#5e5ce6' },
  requirement: { label: '需求', tone: '#0f766e' },
  meeting: { label: '会议', tone: '#b45309' },
  tool: { label: '工具', tone: '#2563eb' },
  memory: { label: '记忆', tone: '#7c3aed' },
};

const projectQuickActions = [
  {
    title: '读取项目上下文',
    description: '显式汇总项目现状',
    prompt: '$project.context',
  },
  {
    title: '证据缺口',
    description: '检查资料是否足够',
    prompt: '$project.gaps',
  },
  {
    title: '项目资料',
    description: '汇总 active 资料来源',
    prompt: '$project.sources',
  },
  {
    title: '下一步',
    description: '推荐推进动作',
    prompt: '$project.next',
  },
  {
    title: 'Oxygen 商品搜索',
    description: '查询真实商品和竞品线索',
    prompt: '$oxygen.search ',
  },
  {
    title: 'JoySpace 文档',
    description: '查询内部文档和历史方案',
    prompt: '$joyspace.search ',
  },
];

const getToolUrl = (envKey: string, fallbackUrl: string) => {
  const value = import.meta.env[envKey];
  return typeof value === 'string' && value.trim() ? value.trim() : fallbackUrl;
};

const externalToolTabs: ExternalToolEntry[] = [
  {
    key: 'opinion-radar',
    label: '舆情雷达',
    description: '打开 ai-opinion-radar 舆情搜集与分析。',
    url: getToolUrl('VITE_TOOL_OPINION_RADAR_URL', 'http://127.0.0.1:5173'),
    icon: <GlobalOutlined />,
  },
  {
    key: 'competitor-analysis',
    label: '竞品分析',
    description: '打开 ai-spider-app 竞品分析平台。',
    url: getToolUrl('VITE_TOOL_COMPETITOR_URL', 'http://localhost:6173'),
    icon: <GlobalOutlined />,
  },
  {
    key: 'quick',
    label: '快速',
    description: '常用项目处理工具集合，适合快速生成和改写。',
    icon: <ThunderboltOutlined />,
  },
  {
    key: 'translate',
    label: '翻译',
    description: '打开翻译、术语和跨语言整理工具。',
    icon: <TranslationOutlined />,
  },
  {
    key: 'research',
    label: '深入研究',
    description: '打开竞品、案例、外部资料研究工具。',
    url: '/competitors',
    icon: <GlobalOutlined />,
  },
  {
    key: 'code',
    label: '编程',
    description: '打开原型、代码和技术验证工具。',
    icon: <CodeOutlined />,
  },
  {
    key: 'image',
    label: '图像生成',
    description: '打开图像生成或视觉素材工具。',
    url: '/assets',
    icon: <PictureOutlined />,
  },
  {
    key: 'writing',
    label: '帮我写作',
    description: '打开文档、Brief、总结写作工具。',
    url: '/requirement-definitions',
    icon: <EditOutlined />,
  },
  {
    key: 'more',
    label: '更多',
    description: '更多独立 Web 工具入口后续会接入这里。',
    icon: <AppstoreOutlined />,
  },
];

const nativeResearchToolTabs = researchToolSummaries as NativeResearchToolEntry[];

function formatTime(value?: string) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatTimelineDay(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function formatTimelineWeekday(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    weekday: 'short',
  }).format(new Date(value));
}

function getTimelineDayKey(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function getMemoryText(project?: ProjectDetail) {
  const memory = project?.memorySummary?.project || { confirmed: 0, pending: 0 };
  return `${memory.confirmed} 已确认 · ${memory.pending} 待确认`;
}

function getToolRunText(runs: ToolRun[]) {
  const runningCount = runs.filter((run) => isToolRunPending(run.status)).length;
  if (runningCount > 0) return `${runningCount} 运行中 · ${runs.length} 总计`;
  return runs.length > 0 ? `${runs.length} 条记录` : '暂无记录';
}

function getProcessIcon(sourceType: string) {
  if (sourceType === 'meeting') return <SoundOutlined />;
  if (sourceType === 'requirement') return <FileTextOutlined />;
  if (sourceType === 'tool') return <ThunderboltOutlined />;
  if (sourceType === 'memory') return <CheckCircleOutlined />;
  return <ProjectOutlined />;
}

function formatToolRunMessage(run: ToolRun) {
  const isRunning = isToolRunPending(run.status);
  const statusText = run.status === 'failed'
    ? '工具运行失败。'
    : run.result?.summary || '工具已完成。';
  const lines = [
    `**${run.title}**`,
    '',
    isRunning
      ? '正在运行工具，请稍候。结果返回后会自动更新在这里。'
      : statusText,
  ];

  if (Array.isArray(run.result?.memories) && run.result.memories.length > 0) {
    lines.push('', ...run.result.memories.map((item, index) => (
      `${index + 1}. ${item.title}：${item.content}`
    )));
  }

  if (run.result?.candidate) {
    lines.push(
      '',
      `候选内容：${run.result.candidate.content}`,
      '',
      run.status === 'requires_confirmation'
        ? '这条内容尚未写入共享项目记忆，请在右侧 Agent 活动中确认。'
        : '这条内容已写入共享项目记忆。'
    );
  }

  if (run.result?.memoryCandidate) {
    lines.push(
      '',
      `候选记忆：${run.result.memoryCandidate.content}`,
      '',
      run.status === 'requires_confirmation'
        ? `这条内容尚未写入${run.result.memoryCandidate.target === 'personal' ? '个人' : '项目'}记忆，请在右侧 Agent 活动中确认。`
        : `这条内容已写入${run.result.memoryCandidate.target === 'personal' ? '个人' : '项目'}记忆。`
    );
  }

  if (run.result?.model) {
    lines.push('', '模型配置：');
    Object.entries(run.result.model).forEach(([key, value]) => {
      lines.push(`- ${key}: ${String(value || '-')}`);
    });
  }

  if (Array.isArray(run.result?.tools)) {
    lines.push('', '工具状态：');
    run.result.tools.forEach((tool) => {
      lines.push(`- ${getToolDisplayName(tool.command)}: ${tool.status}`);
    });
  }

  if (run.error) {
    lines.push('', `运行失败：${run.error}`);
  }

  return lines.join('\n');
}

function formatPrice(value?: string | number | null) {
  if (value === null || value === undefined || value === '') return '-';
  const number = Number(String(value).replace(/[^\d.]/g, ''));
  return Number.isFinite(number) ? `¥${number.toFixed(0)}` : String(value);
}

function getSourceKindLabel(kind: string) {
  if (kind === 'joyspace') return 'JoySpace';
  if (kind === 'oxygen_metasearch') return 'Oxygen 商品';
  if (kind === 'oxygen_kb') return 'Oxygen 知识库';
  if (kind === 'oxygen_comment') return 'Oxygen 评论';
  if (kind === 'document') return '文档';
  if (kind === 'tool') return '工具';
  if (kind === 'manual') return '手动';
  return kind;
}

const DesignProjects: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<CreateProjectValues>();
  const [isCreateOpen, setIsCreateOpen] = React.useState(false);
  const [chatInput, setChatInput] = React.useState('');
  const [selectedSkillCommand, setSelectedSkillCommand] = React.useState<string | null>(null);
  const [activeSkillIndex, setActiveSkillIndex] = React.useState(0);
  const [isSkillMenuDismissed, setIsSkillMenuDismissed] = React.useState(false);
  const [awaitingSessionId, setAwaitingSessionId] = React.useState<string | null>(null);
  const [optimisticMessages, setOptimisticMessages] = React.useState<ChatMessage[]>([]);
  const syncedToolRunStatusRef = React.useRef<Record<string, ToolRun['status']>>({});
  const [activeNativeTool, setActiveNativeTool] = React.useState<NativeResearchToolEntry | null>(null);
  const [activeExternalTool, setActiveExternalTool] = React.useState<ExternalToolEntry | null>(null);
  const chatScrollRef = React.useRef<HTMLDivElement>(null);
  const messagesEndRef = React.useRef<HTMLDivElement>(null);
  const hasInitializedChatScrollRef = React.useRef(false);
  const chatInputRef = React.useRef<any>(null);
  const skillFileInputRef = React.useRef<HTMLInputElement>(null);
  const selectedProjectId = searchParams.get('projectId');

  const { data: projectsResponse } = useQuery({
    queryKey: ['design-projects', { page: 1, limit: 50 }],
    queryFn: getDesignProjects,
  });

  const projects: DesignProject[] = projectsResponse?.data || [];

  const effectiveProjectId = selectedProjectId || projects[0]?.id || null;

  const { data: toolsResponse, isError: isToolsQueryError } = useQuery({
    queryKey: ['project-tools'],
    queryFn: getProjectTools,
  });

  const { data: toolStatusResponse } = useQuery({
    queryKey: ['project-tool-status'],
    queryFn: getProjectToolStatus,
    refetchInterval: 60000,
  });

  const { data: markdownSkillsResponse } = useQuery({
    queryKey: ['markdown-skills'],
    queryFn: getMarkdownSkills,
  });

  const projectSkills: ProjectChatSkill[] = React.useMemo(() => {
    const backendTools = Array.isArray(toolsResponse?.data) ? toolsResponse.data : null;
    const realTools = (backendTools || [])
      .map((tool: ProjectChatSkill) => ({ ...tool, kind: 'tool' as const }));
    const markdownSkills = (markdownSkillsResponse?.data || [])
      .map((skill: ProjectChatSkill) => ({ ...skill, kind: 'markdown_skill' as const }));

    const byCommand = new Map<string, ProjectChatSkill>();
    if (!backendTools || isToolsQueryError) {
      fallbackProjectSkills.forEach((skill) => byCommand.set(skill.command, skill));
    }
    realTools.forEach((skill: ProjectChatSkill) => byCommand.set(skill.command, skill));

    return [...byCommand.values(), ...markdownSkills];
  }, [isToolsQueryError, toolsResponse?.data, markdownSkillsResponse?.data]);

  const { data: toolRunsResponse } = useQuery({
    queryKey: ['project-tool-runs', effectiveProjectId],
    queryFn: () => getProjectToolRuns(effectiveProjectId!),
    enabled: Boolean(effectiveProjectId),
    refetchInterval: (query) => {
      const runs: ToolRun[] = query.state.data?.data || [];
      return runs.some((run) => isToolRunPending(run.status)) ? 2000 : false;
    },
  });

  const { data: projectSourcesResponse } = useQuery({
    queryKey: ['project-sources-preview', effectiveProjectId],
    queryFn: () => getProjectSourcePreview(effectiveProjectId!),
    enabled: Boolean(effectiveProjectId),
  });

  const toolRuns: ToolRun[] = toolRunsResponse?.data || [];
  const projectSourcePreview: ProjectSourceSummary[] = projectSourcesResponse?.data || [];
  const toolStatuses: ToolRuntimeStatus[] = toolStatusResponse?.data?.tools || [];
  const readyToolCount = toolStatuses.filter((tool) => tool.status === 'ready').length;
  const degradedToolCount = toolStatuses.filter((tool) => tool.status === 'degraded').length;
  const unavailableToolCount = toolStatuses.filter((tool) => tool.status === 'unavailable').length;
  const problematicTools = toolStatuses.filter((tool) => tool.status !== 'ready').slice(0, 3);

  React.useEffect(() => {
    if (toolRuns.length === 0) return;

    setOptimisticMessages((items) => {
      let changed = false;
      const nextItems = items.map((item) => {
        const toolRunId = typeof item.metadata?.toolRunId === 'string' ? item.metadata.toolRunId : null;
        if (!toolRunId) return item;

        const latestRun = toolRuns.find((run) => run.id === toolRunId);
        if (!latestRun) return item;

        const nextContent = formatToolRunMessage(latestRun);
        const previousStatus = syncedToolRunStatusRef.current[toolRunId];
        if (previousStatus === latestRun.status && item.content === nextContent) return item;

        syncedToolRunStatusRef.current[toolRunId] = latestRun.status;
        changed = true;
        return {
          ...item,
          content: nextContent,
          created_at: latestRun.created_at || item.created_at,
        };
      });

      return changed ? nextItems : items;
    });
  }, [toolRuns]);

  React.useEffect(() => {
    if (searchParams.get('createProject') === '1') {
      setIsCreateOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('createProject');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: selectedProjectResponse, isLoading: loadingProject } = useQuery({
    queryKey: ['design-project', effectiveProjectId],
    queryFn: () => getDesignProject(effectiveProjectId!),
    enabled: Boolean(effectiveProjectId),
  });

  const selectedProject: ProjectDetail | undefined = selectedProjectResponse?.data;
  const fallbackProject = projects.find((project) => project.id === effectiveProjectId);
  const activeProject = selectedProject || fallbackProject;
  const activeStage = activeProject ? stageMeta[activeProject.stage] : stageMeta.before_design;
  const timeline = selectedProject?.timeline || [];
  const timelineGroups = React.useMemo(() => {
    const groups = new Map<string, { key: string; label: string; weekday: string; events: ProjectTimelineEvent[] }>();

    timeline.forEach((event) => {
      const key = getTimelineDayKey(event.occurred_at);
      const group = groups.get(key);
      if (group) {
        group.events.push(event);
        return;
      }

      groups.set(key, {
        key,
        label: formatTimelineDay(event.occurred_at),
        weekday: formatTimelineWeekday(event.occurred_at),
        events: [event],
      });
    });

    return Array.from(groups.values());
  }, [timeline]);
  const assistantIntro = activeProject
    ? `已进入「${activeProject.name}」的轻上下文对话。普通问题只围绕当前输入回答；需要读取项目资料、记忆和过程时，请用 $project.* 主动调用。`
    : '请选择或新建项目后，可以进行轻上下文对话；需要读取完整项目资料时用 $project.* 主动调用。';

  const { data: chatSessionsResponse } = useQuery({
    queryKey: ['project-chat-sessions', effectiveProjectId],
    queryFn: () => getProjectChatSessions(effectiveProjectId!),
    enabled: Boolean(effectiveProjectId),
  });

  const chatSessions: ChatSession[] = chatSessionsResponse?.data || [];
  const projectChatSession = chatSessions[0];
  const isAwaitingCurrentReply = Boolean(awaitingSessionId) && (!projectChatSession?.id || awaitingSessionId === projectChatSession.id);

  const createChatSessionMutation = useMutation({
    mutationFn: async () => {
      return createProjectChatSession({
        projectId: effectiveProjectId!,
        title: activeProject ? `${activeProject.name} 项目对话` : '项目对话',
      }) as Promise<ChatSession>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-chat-sessions', effectiveProjectId] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '创建项目对话失败');
    },
  });

  const { data: chatMessagesResponse, isLoading: loadingMessages } = useQuery({
    queryKey: ['project-chat-messages', projectChatSession?.id],
    queryFn: () => getProjectChatMessages(projectChatSession!.id),
    enabled: Boolean(projectChatSession?.id),
    refetchInterval: isAwaitingCurrentReply ? 2500 : false,
  });

  const chatMessages: ChatMessage[] = chatMessagesResponse?.data || [];
  const hydrateToolMessage = React.useCallback((message: ChatMessage): ChatMessage => {
    if (message.role !== 'assistant') return message;
    const toolRunId = typeof message.metadata?.toolRunId === 'string' ? message.metadata.toolRunId : null;
    if (!toolRunId) return message;

    const latestRun = toolRuns.find((run) => run.id === toolRunId);
    if (!latestRun) return message;

    return {
      ...message,
      content: formatToolRunMessage(latestRun),
    };
  }, [toolRuns]);

  const visibleChatMessages = React.useMemo(
    () => [
      ...chatMessages.map(hydrateToolMessage),
      ...optimisticMessages
        .filter((message) =>
          (!message.sessionId || message.sessionId === projectChatSession?.id) &&
          !isDuplicateOptimisticUserMessage(message, chatMessages) &&
          !isDuplicateOptimisticToolMessage(message, chatMessages)
        )
        .map(hydrateToolMessage),
    ],
    [chatMessages, hydrateToolMessage, optimisticMessages, projectChatSession?.id],
  );

  const findProjectSkill = React.useCallback((command: string) => {
    return projectSkills.find((skill) => skill.command === command || skill.aliases?.includes(command));
  }, [projectSkills]);

  const skillMenuQuery = React.useMemo(() => {
    const value = chatInput.trimStart();
    if (!value.startsWith('$')) return null;
    return value.slice(1).split(/\s+/)[0].toLowerCase();
  }, [chatInput]);

  const matchingSkills = React.useMemo(() => {
    if (skillMenuQuery === null) return [];
    if (!skillMenuQuery) return projectSkills;
    return projectSkills.filter((skill) => {
      const haystack = [skill.command, skill.title, skill.description, ...(skill.aliases || [])].join(' ').toLowerCase();
      return haystack.includes(skillMenuQuery);
    });
  }, [projectSkills, skillMenuQuery]);

  const selectedSkill = React.useMemo(
    () => findProjectSkill(selectedSkillCommand || ''),
    [findProjectSkill, selectedSkillCommand],
  );

  const skillMenuOpen = skillMenuQuery !== null && !isSkillMenuDismissed;

  const scrollChatToBottom = React.useCallback((behavior: ScrollBehavior = 'smooth') => {
    window.requestAnimationFrame(() => {
      const scroller = chatScrollRef.current;
      if (scroller) {
        scroller.scrollTo({ top: scroller.scrollHeight, behavior });
        return;
      }
      messagesEndRef.current?.scrollIntoView({ behavior, block: 'end' });
    });
  }, []);

  React.useEffect(() => {
    hasInitializedChatScrollRef.current = false;
  }, [projectChatSession?.id]);

  React.useEffect(() => {
    if (loadingMessages) return;
    const isInitialScroll = !hasInitializedChatScrollRef.current;
    hasInitializedChatScrollRef.current = true;
    scrollChatToBottom(isInitialScroll ? 'auto' : 'smooth');
  }, [visibleChatMessages.length, isAwaitingCurrentReply, loadingMessages, scrollChatToBottom]);

  React.useEffect(() => {
    setActiveSkillIndex(0);
  }, [skillMenuQuery]);

  React.useEffect(() => {
    const input = chatInputRef.current?.resizableTextArea?.textArea;
    if (!input) return;
    input.scrollTop = input.scrollHeight;
  }, [chatInput]);

  const sendChatMutation = useMutation({
    mutationFn: async ({
      sessionId,
      content,
      skillName,
    }: {
      sessionId: string;
      content: string;
      tempId: string;
      skillName?: string;
    }) => {
      return sendProjectChatMessage({ sessionId, content, skillName });
    },
    onMutate: ({ sessionId }) => {
      setAwaitingSessionId(sessionId);
    },
    onSuccess: async (data, { sessionId, tempId }) => {
      await queryClient.invalidateQueries({ queryKey: ['project-chat-messages', sessionId] });
      await queryClient.invalidateQueries({ queryKey: ['project-chat-sessions', effectiveProjectId] });
      await queryClient.invalidateQueries({ queryKey: ['design-project', effectiveProjectId] });
      setOptimisticMessages((items) => items.filter((item) => item.id !== tempId));
      const memory = data?.data?.memory;
      if (memory?.writtenCount > 0) {
        setOptimisticMessages((items) => [
          ...items,
          {
            id: `local-memory-${Date.now()}`,
            role: 'assistant',
            content: `已自动沉淀 ${memory.writtenCount} 条记忆。你可以在「记忆管理」中查看、归档或提升为团队记忆。`,
            sessionId,
            metadata: { memoryNotice: true, written: memory.written || [] },
            created_at: new Date().toISOString(),
          },
        ]);
      }
    },
    onSettled: (_data, _error, variables) => {
      if (!variables) return;
      setAwaitingSessionId((current) => current === variables.sessionId ? null : current);
    },
    onError: (err: any, variables) => {
      message.error(err.response?.data?.error || '发送失败，请重试');
      setOptimisticMessages((items) => [
        ...items.filter((item) => item.id !== variables?.tempId),
        {
          id: `local-error-${Date.now()}`,
          role: 'assistant',
          content: '这条消息没有发送成功，请稍后重试。',
          sessionId: variables?.sessionId,
          created_at: new Date().toISOString(),
        },
      ]);
    },
  });

  const runToolMutation = useMutation({
    mutationFn: async ({ content, tempId, sessionId }: { content: string; tempId: string; sessionId: string }) => {
      const command = content.trimStart().split(/\s+/)[0];
      const text = content.trimStart().slice(command.length).trim();
      const skill = findProjectSkill(command);
      const run = await createProjectToolRun({
        command: skill?.command || command,
        text,
        projectId: effectiveProjectId!,
        chatSessionId: sessionId,
      });
      return { run: run as ToolRun, tempId, sessionId };
    },
    onSuccess: async ({ run, tempId, sessionId }) => {
      await queryClient.invalidateQueries({ queryKey: ['project-tool-runs', effectiveProjectId] });
      await queryClient.invalidateQueries({ queryKey: ['project-chat-messages', sessionId] });
      await queryClient.invalidateQueries({ queryKey: ['project-chat-sessions', effectiveProjectId] });
      await queryClient.invalidateQueries({ queryKey: ['design-project', effectiveProjectId] });
      setOptimisticMessages((items) => [
        ...items.filter((item) => item.id !== tempId),
        {
          id: `local-tool-${run.id}`,
          role: 'assistant',
          content: formatToolRunMessage(run),
          sessionId,
          metadata: { toolRunId: run.id },
          created_at: new Date().toISOString(),
        },
      ]);
    },
    onError: (err: any, variables) => {
      message.error(err.response?.data?.error || '工具运行失败');
      setOptimisticMessages((items) => [
        ...items,
        {
          id: `local-error-${Date.now()}`,
          role: 'assistant',
          content: '工具运行失败，请稍后重试。',
          sessionId: variables?.sessionId,
          created_at: new Date().toISOString(),
        },
      ]);
    },
  });

  const sendMarkdownSkillChat = async (sessionId: string, skill: ProjectChatSkill, content: string, tempId: string) => {
    sendChatMutation.mutate({
      sessionId,
      content,
      skillName: skill.name || skill.command.replace(/^\$/, ''),
      tempId,
    });
  };

  const confirmToolRunMutation = useMutation({
    mutationFn: async (runId: string) => {
      return confirmProjectToolRun(runId) as Promise<ToolRun>;
    },
    onSuccess: async (run) => {
      message.success('记忆已确认');
      await queryClient.invalidateQueries({ queryKey: ['project-tool-runs', effectiveProjectId] });
      await queryClient.invalidateQueries({ queryKey: ['design-project', effectiveProjectId] });
      setOptimisticMessages((items) => [
        ...items,
        {
          id: `local-tool-confirm-${run.id}`,
          role: 'assistant',
          content: formatToolRunMessage(run),
          sessionId: projectChatSession?.id,
          metadata: { toolRunId: run.id },
          created_at: new Date().toISOString(),
        },
      ]);
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '确认工具结果失败');
    },
  });

  const uploadSkillMutation = useMutation({
    mutationFn: async (file: File) => {
      return uploadMarkdownSkill(file) as Promise<ProjectChatSkill>;
    },
    onSuccess: async (skill) => {
      message.success(`Skill「${skill.title}」已安装`);
      await queryClient.invalidateQueries({ queryKey: ['markdown-skills'] });
      setChatInput(`${skill.command} `);
      setSelectedSkillCommand(skill.command);
      setIsSkillMenuDismissed(true);
      focusComposer();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || 'Skill 上传失败');
    },
  });

  const ensureProjectChatSession = async () => {
    if (projectChatSession?.id) return projectChatSession;
    if (!effectiveProjectId) return null;

    const createdSession = await createChatSessionMutation.mutateAsync();
    await queryClient.invalidateQueries({ queryKey: ['project-chat-sessions', effectiveProjectId] });
    return createdSession;
  };

  const handleSendChat = async () => {
    const rawContent = chatInput.trim();
    const content = selectedSkill && !rawContent.startsWith('$')
      ? `${selectedSkill.command}${rawContent ? ` ${rawContent}` : ''}`.trim()
      : rawContent;
    if (!content) return;
    if (!effectiveProjectId) {
      message.warning('请先选择或新建项目');
      return;
    }

    const tempId = `local-user-${Date.now()}`;
    const originSessionId = projectChatSession?.id;
    setOptimisticMessages((items) => [
      ...items,
      {
        id: tempId,
        role: 'user',
        content,
        sessionId: originSessionId,
        created_at: new Date().toISOString(),
      },
    ]);
    setChatInput('');
    setSelectedSkillCommand(null);
    scrollChatToBottom();

    try {
      const command = content.trimStart().split(/\s+/)[0];
      const commandSkill = findProjectSkill(command);
      if (content.trimStart().startsWith('$') && commandSkill?.kind === 'tool') {
        const session = await ensureProjectChatSession();
        if (!session?.id) {
          throw new Error('Project chat session is unavailable');
        }
        runToolMutation.mutate({ content, tempId, sessionId: session.id });
        return;
      }

      const session = await ensureProjectChatSession();
      if (!session?.id) {
        throw new Error('Project chat session is unavailable');
      }
      if (content.trimStart().startsWith('$') && commandSkill?.kind === 'markdown_skill') {
        await sendMarkdownSkillChat(session.id, commandSkill, content, tempId);
        return;
      }

      sendChatMutation.mutate({ sessionId: session.id, content, tempId });
    } catch (err: any) {
      message.error(err.response?.data?.error || '创建项目对话失败，请重试');
      setOptimisticMessages((items) => [
        ...items.filter((item) => item.id !== tempId),
        {
          id: `local-error-${Date.now()}`,
          role: 'assistant',
          content: '项目对话创建失败，这条消息没有发送出去。',
          sessionId: originSessionId,
          created_at: new Date().toISOString(),
        },
      ]);
    }
  };

  const focusComposer = () => {
    window.setTimeout(() => {
      chatInputRef.current?.focus?.();
    }, 0);
  };

  const handleSelectSkill = (skill: ProjectChatSkill) => {
    const suffix = skill.requiresInput === false ? '' : ' ';
    setSelectedSkillCommand(skill.command);
    setChatInput(`${skill.command}${suffix}`);
    setIsSkillMenuDismissed(true);
    focusComposer();
  };

  const handleQuickAction = (prompt: string) => {
    const command = prompt.trimStart().split(/\s+/)[0];
    const skill = findProjectSkill(command);
    setSelectedSkillCommand(skill?.command || null);
    setChatInput(prompt);
    setIsSkillMenuDismissed(true);
    focusComposer();
  };

  const handleOpenResearchTool = (tool: NativeResearchToolEntry) => {
    if (!effectiveProjectId) {
      message.warning('请先选择或新建项目');
      return;
    }
    setActiveNativeTool(tool);
  };

  const handleOpenExternalTool = (tool: ExternalToolEntry) => {
    if (!tool.url) {
      message.info(`${tool.label} 后续会接入独立工具页`);
      return;
    }
    setActiveExternalTool(tool);
  };

  const handleNativeToolCompleted = (runId: string) => {
    setActiveNativeTool(null);
    queryClient.invalidateQueries({ queryKey: ['project-tool-runs', effectiveProjectId] });
    queryClient.invalidateQueries({ queryKey: ['design-project', effectiveProjectId] });
    navigate(`/projects/${effectiveProjectId}/tools/runs/${runId}`);
  };

  const handleSkillFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    uploadSkillMutation.mutate(file);
  };

  const handleClearSelectedSkill = () => {
    if (!selectedSkill) {
      setSelectedSkillCommand(null);
      return;
    }
    const value = chatInput.trimStart();
    const commands = [selectedSkill.command, ...(selectedSkill.aliases || [])];
    const matchedCommand = commands.find((command) => value === command || value.startsWith(`${command} `));
    setChatInput(matchedCommand ? value.slice(matchedCommand.length).trimStart() : chatInput);
    setSelectedSkillCommand(null);
    focusComposer();
  };

  const handleChatInputChange = (value: string) => {
    setChatInput(value);
    if (!selectedSkillCommand || !selectedSkill) {
      setIsSkillMenuDismissed(false);
      return;
    }
    const text = value.trimStart();
    if (!text.startsWith('$')) return;
    const command = text.split(/\s+/)[0];
    const commands = [selectedSkill.command, ...(selectedSkill.aliases || [])];
    if (commands.includes(command)) {
      setIsSkillMenuDismissed(true);
      return;
    }
    setSelectedSkillCommand(null);
    setIsSkillMenuDismissed(false);
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      if (skillMenuOpen) {
        event.preventDefault();
        setIsSkillMenuDismissed(true);
      }
      return;
    }

    if (skillMenuOpen && event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveSkillIndex((current) => (matchingSkills.length ? (current + 1) % matchingSkills.length : 0));
      return;
    }

    if (skillMenuOpen && event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveSkillIndex((current) => (matchingSkills.length ? (current - 1 + matchingSkills.length) % matchingSkills.length : 0));
      return;
    }

    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    if (skillMenuOpen && matchingSkills[activeSkillIndex]) {
      handleSelectSkill(matchingSkills[activeSkillIndex]);
      return;
    }
    handleSendChat();
  };

  const handleUndoAutoMemory = async (msg: ChatMessage) => {
    const written = Array.isArray(msg.metadata?.written) ? msg.metadata?.written : [];
    if (!effectiveProjectId || written.length === 0) return;
    try {
      await Promise.all(written.map((item: any) => {
        const kind = item.memoryType === 'personal' ? 'personal' : 'project';
        return archiveProjectMemory(effectiveProjectId, {
          kind,
          memoryId: item.id,
        });
      }));
      message.success('已撤销本次自动记忆写入');
      setOptimisticMessages((items) => items.filter((item) => item.id !== msg.id));
      await queryClient.invalidateQueries({ queryKey: ['design-project', effectiveProjectId] });
    } catch (err: any) {
      message.error(err.response?.data?.error || '撤销自动记忆失败');
    }
  };

  const handleStatusAction = (key: 'project' | 'memory' | 'tools' | 'review') => {
    if (key === 'project') {
      if (activeProject) {
        navigate(`/projects/${activeProject.id}`);
        return;
      }
      setIsCreateOpen(true);
      return;
    }
    if (key === 'memory') {
      if (effectiveProjectId) {
        navigate(`/projects/${effectiveProjectId}/memories`);
        return;
      }
      message.info('请先选择一个项目');
      return;
    }
    if (key === 'tools') {
      if (effectiveProjectId) {
        navigate(`/projects/${effectiveProjectId}/tools/runs`);
        return;
      }
      message.info('请先选择一个项目');
      return;
    }
    message.info('待确认事项会展示候选记忆、风险和工具结果');
  };

  const renderNativeToolEntry = () => {
    const commonProps = {
      projectId: effectiveProjectId || undefined,
      embedded: true,
      onCancel: () => setActiveNativeTool(null),
      onCompleted: handleNativeToolCompleted,
    };

    if (activeNativeTool?.key === 'persona') return <ProjectPersonaToolEntry {...commonProps} />;
    if (activeNativeTool?.key === 'aesthetic') return <ProjectAestheticToolEntry {...commonProps} />;
    if (activeNativeTool?.key === 'vision') return <ProjectVisionToolEntry {...commonProps} />;
    if (activeNativeTool?.key === 'experience') return <ProjectExperienceToolEntry {...commonProps} />;
    return null;
  };

  const renderOxygenProductPreview = (run: ToolRun) => {
    if (run.command !== '$oxygen.search' || !Array.isArray(run.result?.records) || run.result.records.length === 0) {
      return null;
    }

    const overview = run.result.overview || {};
    const records = (overview.topRecords?.length ? overview.topRecords : run.result.records).slice(0, 3) as OxygenProductRecord[];
    const priceRange = overview.priceMin && overview.priceMax
      ? `${formatPrice(overview.priceMin)} - ${formatPrice(overview.priceMax)}`
      : '-';
    const shops = Object.entries(overview.shopDistribution || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([shop, count]) => `${shop} ${count}`)
      .join(' / ');

    return (
      <div className="mt-3 space-y-3 rounded-2xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-muted)] p-3">
        <div className="grid gap-2 text-[12px] sm:grid-cols-3">
          <div className="rounded-xl bg-[var(--color-surface)] px-3 py-2">
            <div className="text-[11px] text-[var(--color-text-tertiary)]">价格区间</div>
            <div className="mt-0.5 font-semibold text-[var(--color-text)]">{priceRange}</div>
          </div>
          <div className="rounded-xl bg-[var(--color-surface)] px-3 py-2">
            <div className="text-[11px] text-[var(--color-text-tertiary)]">主流价格</div>
            <div className="mt-0.5 font-semibold text-[var(--color-text)]">{formatPrice(overview.primaryPrice)}</div>
          </div>
          <div className="rounded-xl bg-[var(--color-surface)] px-3 py-2">
            <div className="text-[11px] text-[var(--color-text-tertiary)]">自营结果</div>
            <div className="mt-0.5 font-semibold text-[var(--color-text)]">{overview.selfCount || 0} / {overview.total || run.result.records.length}</div>
          </div>
        </div>
        {shops ? <div className="text-[12px] leading-5 text-[var(--color-text-secondary)]">主要店铺：{shops}</div> : null}
        <div className="space-y-2">
          {records.map((record, index) => (
            <a
              key={record.id || `${record.title}-${index}`}
              href={record.url || undefined}
              target="_blank"
              rel="noreferrer"
              className="grid grid-cols-[44px_minmax(0,1fr)_72px] items-center gap-3 rounded-xl bg-[var(--color-surface)] px-2.5 py-2 no-underline transition hover:shadow-[var(--shadow-card-hover-color)]"
            >
              {record.imageUrl ? (
                <img src={record.imageUrl} alt="" className="h-11 w-11 rounded-lg object-cover" />
              ) : (
                <div className="h-11 w-11 rounded-lg bg-[var(--color-surface-muted)]" />
              )}
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold text-[var(--color-text)]">{record.title || '未命名商品'}</div>
                <div className="mt-0.5 truncate text-[11px] text-[var(--color-text-secondary)]">
                  {record.shopName || '未知店铺'}{record.isSelf ? ' · 自营' : ''}
                </div>
              </div>
              <div className="text-right text-[13px] font-semibold text-[var(--color-action)]">{formatPrice(record.price)}</div>
            </a>
          ))}
        </div>
        <div className="flex justify-end">
          <Button size="small" className="btn-ghost !h-7" onClick={() => navigate(`/projects/${effectiveProjectId}/tools/runs/${run.id}`)}>
            查看全部结果
          </Button>
        </div>
      </div>
    );
  };

  const renderJoyspaceSearchPreview = (run: ToolRun) => {
    if (run.command !== '$joyspace.search' || !Array.isArray(run.result?.records) || run.result.records.length === 0) {
      return null;
    }

    const records = run.result.records.slice(0, 3) as JoyspaceSearchRecord[];
    return (
      <div className="mt-3 space-y-2 rounded-2xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-muted)] p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="text-[12px] font-semibold text-[var(--color-text)]">JoySpace 文档结果</div>
          <Tag className="!m-0" color="purple">{run.result.records.length} 条</Tag>
        </div>
        <div className="space-y-2">
          {records.map((record, index) => (
            <a
              key={record.id || record.url || `${record.title}-${index}`}
              href={record.url || undefined}
              target="_blank"
              rel="noreferrer"
              className="block rounded-xl bg-[var(--color-surface)] px-3 py-2 no-underline transition hover:shadow-[var(--shadow-card-hover-color)]"
            >
              <div className="line-clamp-1 text-[13px] font-semibold text-[var(--color-text)]">{record.title || '未命名文档'}</div>
              <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-[var(--color-text-tertiary)]">
                {record.author || record.erp ? <span>{record.author || record.erp}</span> : null}
                {record.updatedAt ? <span>{record.updatedAt}</span> : null}
                {record.scope ? <span>{record.scope}</span> : null}
              </div>
              {record.preview ? (
                <div className="mt-1 line-clamp-2 text-[12px] leading-5 text-[var(--color-text-secondary)]">{record.preview}</div>
              ) : null}
            </a>
          ))}
        </div>
        <div className="flex justify-end">
          <Button size="small" className="btn-ghost !h-7" onClick={() => navigate(`/projects/${effectiveProjectId}/tools/runs/${run.id}`)}>
            查看全部结果
          </Button>
        </div>
      </div>
    );
  };

  const renderChatMessage = (msg: ChatMessage) => {
    const isUser = msg.role === 'user';
    const documentReferences = msg.metadata?.documentReferences || [];
    const projectContextSources = msg.metadata?.projectContextSources || [];
    const toolRunId = typeof msg.metadata?.toolRunId === 'string' ? msg.metadata.toolRunId : null;
    const toolRun = toolRunId ? toolRuns.find((run) => run.id === toolRunId) : null;
    const isToolRunning = Boolean(
      (toolRun && isToolRunPending(toolRun.status)) ||
      (!toolRun && toolRunId && msg.content.includes('正在运行工具'))
    );
    return (
      <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
        <div
          className={`max-w-[min(82%,760px)] rounded-2xl px-4 py-3 text-[13px] leading-6 ${
            isUser
              ? 'rounded-tr-md bg-[var(--color-action)] text-[var(--color-action-contrast)]'
              : 'rounded-tl-md border border-[var(--color-border-secondary)] bg-[var(--color-surface)] text-[var(--color-text)]'
          }`}
        >
          {isUser ? (
            <div className="whitespace-pre-wrap">{msg.content}</div>
          ) : (
            <div className="markdown-body">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
            </div>
          )}
          {isToolRunning ? (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-muted)] px-3 py-2 text-[12px] text-[var(--color-text-secondary)]">
              <Spin size="small" />
              <span>工具正在运行，通常需要几秒到几十秒。</span>
            </div>
          ) : null}
          {!isUser && toolRun && !isToolRunning ? renderOxygenProductPreview(toolRun) : null}
          {!isUser && toolRun && !isToolRunning ? renderJoyspaceSearchPreview(toolRun) : null}
          {!isUser && msg.content.includes('$') && (
            <div className="mt-3 rounded-xl bg-[var(--color-surface-muted)] px-3 py-2 text-[12px] text-[var(--color-text-secondary)]">
              显式 Skill 请求会进入工具任务和待确认流程；当前版本先记录对话和意图。
            </div>
          )}
          {!isUser && msg.metadata?.memoryNotice ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-[var(--color-surface-muted)] px-3 py-2 text-[12px] text-[var(--color-text-secondary)]">
              <span>自动记忆已写入，可在记忆管理页继续治理。</span>
              <Button size="small" className="btn-ghost !h-7" onClick={() => handleUndoAutoMemory(msg)}>
                撤销写入
              </Button>
            </div>
          ) : null}
          {!isUser && documentReferences.length > 0 ? (
            <div className="mt-3 rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-muted)] px-3 py-2">
              <div className="mb-1 text-[11px] font-semibold text-[var(--color-text-tertiary)]">文档来源</div>
              <div className="space-y-1.5">
                {documentReferences.slice(0, 4).map((reference) => {
                  const title = reference.chunkTitle || reference.sourceTitle || reference.relativePath;
                  const heading = reference.headingPath?.length ? reference.headingPath.join(' > ') : '';
                  return (
                    <div key={reference.id} className="min-w-0 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                      <div className="truncate font-medium text-[var(--color-text)]">{title}</div>
                      <div className="truncate">{reference.collectionName} · {reference.relativePath}</div>
                      {heading ? <div className="truncate text-[var(--color-text-tertiary)]">{heading}</div> : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
          {!isUser && projectContextSources.length > 0 ? (
            <div className="mt-3 rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-muted)] px-3 py-2">
              <div className="mb-1 text-[11px] font-semibold text-[var(--color-text-tertiary)]">项目资料来源</div>
              <div className="flex flex-wrap gap-1.5">
                {projectContextSources.slice(0, 5).map((source) => (
                  <button
                    key={source.id}
                    type="button"
                    onClick={() => effectiveProjectId && navigate(`/projects/${effectiveProjectId}/sources`)}
                    className="max-w-full rounded-full border border-[var(--color-border-secondary)] bg-[var(--color-surface)] px-2.5 py-1 text-left text-[11px] text-[var(--color-text-secondary)] transition hover:border-[var(--color-action)] hover:text-[var(--color-action)]"
                    title={source.summary || source.title}
                  >
                    <span className="font-semibold">{source.kind}</span>
                    <span className="mx-1 text-[var(--color-text-tertiary)]">·</span>
                    <span>{source.title}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const renderProcessTimelineGroup = (
    group: { key: string; label: string; weekday: string; events: ProjectTimelineEvent[] },
    isLast: boolean
  ) => (
    <div key={group.key} className="grid grid-cols-[42px_24px_minmax(0,1fr)] gap-2">
      <div className="pt-7 text-right">
        <div className="text-[12px] font-semibold leading-4 text-[var(--color-text)]">{group.label}</div>
        <div className="text-[10px] leading-4 text-[var(--color-text-tertiary)]">{group.weekday}</div>
      </div>
      <div className="relative flex justify-center pt-1">
        {!isLast ? (
          <span className="absolute left-1/2 top-7 h-[calc(100%+18px)] w-[3px] -translate-x-1/2 rounded-full bg-[var(--color-border-strong)]" />
        ) : null}
        <span className="relative z-10 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--color-surface)] ring-4 ring-[var(--color-accent-soft)]">
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-accent-fill)]" />
        </span>
      </div>
      <div className="min-w-0 pb-4">
        <div className="flex flex-wrap gap-2">
          {group.events.map((event) => {
            const meta = processTypeMeta[event.source_type] || processTypeMeta.project;
            return (
              <button
                key={`${event.source_type}-${event.source_id}-${event.occurred_at}`}
                type="button"
                onClick={() => event.action_url && navigate(event.action_url)}
                className="group inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-2.5 py-1.5 text-left transition hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-muted)]"
                title={`${event.title}：${event.description}`}
              >
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]"
                  style={{ backgroundColor: `${meta.tone}14`, color: meta.tone }}
                >
                  {getProcessIcon(event.source_type)}
                </span>
                <span
                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{ backgroundColor: `${meta.tone}12`, color: meta.tone }}
                >
                  {meta.label}
                </span>
                <span className="min-w-0 truncate text-[12px] font-semibold text-[var(--color-text)]">
                  {event.description || event.title}
                </span>
                <span className="shrink-0 text-[10px] text-[var(--color-text-tertiary)]">
                  {formatTime(event.occurred_at)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const createMutation = useMutation({
    mutationFn: async (values: CreateProjectValues) => {
      return createDesignProject(values) as Promise<DesignProject>;
    },
    onSuccess: (project) => {
      message.success('项目已创建');
      setIsCreateOpen(false);
      form.resetFields();
      setSearchParams({ projectId: project.id });
      queryClient.invalidateQueries({ queryKey: ['design-projects'] });
      queryClient.invalidateQueries({ queryKey: ['layout-design-projects'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '创建项目失败');
    },
  });

  return (
    <div className="animate-fade-in h-[calc(100vh-96px)] min-h-[640px] overflow-hidden">
      <div className="grid h-full min-h-0 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <main className="flex min-h-0 min-w-0 flex-col gap-3 overflow-hidden">
          <section className="surface-panel shrink-0 px-3 py-2">
            <div className="grid gap-1 md:grid-cols-4">
              {[
                { key: 'project' as const, label: '当前项目', value: activeProject?.name || '未选择', desc: '项目上下文' },
                { key: 'memory' as const, label: '项目记忆', value: getMemoryText(selectedProject), desc: '共享前需确认' },
                { key: 'tools' as const, label: '工具运行', value: getToolRunText(toolRuns), desc: '运行过程 / 历史结果' },
                { key: 'review' as const, label: '待确认', value: '0', desc: '候选记忆 / 风险' },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleStatusAction(item.key)}
                  className="min-w-0 rounded-xl px-3 py-2 text-left transition hover:bg-[var(--color-surface-muted)]"
                >
                  <div className="text-[10px] font-semibold text-[var(--color-text-tertiary)]">{item.label}</div>
                  <div className="mt-0.5 truncate text-[14px] font-semibold text-[var(--color-text)]">{item.value}</div>
                  <div className="mt-0.5 truncate text-[11px] text-[var(--color-text-secondary)]">{item.desc}</div>
                </button>
              ))}
            </div>
          </section>

          <section className="surface-panel flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-3">
              <div>
                <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">项目中心</h2>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                  普通对话只使用轻上下文；输入 $ 主动调用项目资料、记忆和工具能力。
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Tag className="!m-0">轻上下文</Tag>
                <Tag color="blue" className="!m-0">$ 显式调用</Tag>
              </div>
            </div>
            <div ref={chatScrollRef} className="min-h-0 flex-1 overflow-y-auto bg-[var(--color-surface)] px-5 py-6 pb-44">
              <div className="mx-auto mb-5 flex max-w-[760px] items-center gap-2 text-[12px] text-[var(--color-text-secondary)]">
                <span className="h-2 w-2 rounded-full bg-[var(--color-success)]" />
                <span>轻上下文 · {activeStage.label} · {activeStage.detail}</span>
              </div>
              {loadingMessages && visibleChatMessages.length === 0 ? (
                <div className="mx-auto flex max-w-[760px] items-center gap-2 rounded-2xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3 text-[13px] text-[var(--color-text-secondary)]">
                  <Spin size="small" />
                  <span>正在读取历史对话...</span>
                </div>
              ) : visibleChatMessages.length === 0 ? (
                <div className="flex justify-start">
                  <div className="max-w-[min(82%,760px)] rounded-2xl rounded-tl-md border border-[var(--color-border-secondary)] bg-[var(--color-surface)] px-4 py-3 text-[13px] leading-6 text-[var(--color-text)]">
                    <div className="font-semibold">已进入轻上下文对话</div>
                    <div className="mt-1">{assistantIntro}</div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <span className="rounded-full bg-[var(--color-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-accent)]">
                        $project.context 读取项目
                      </span>
                      <span className="rounded-full bg-[var(--color-surface-muted)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-text-secondary)]">
                        $ 可调用 Skill
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {visibleChatMessages.map(renderChatMessage)}
                </div>
              )}
              {(isAwaitingCurrentReply || createChatSessionMutation.isPending) && (
                <div className="mt-4 flex justify-start">
                  <div className="rounded-2xl rounded-tl-md bg-[var(--color-surface)] px-4 py-3">
                    <div className="flex gap-1">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--color-text-tertiary)]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--color-text-tertiary)] [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--color-text-tertiary)] [animation-delay:300ms]" />
                    </div>
                  </div>
                </div>
              )}
              {visibleChatMessages.length === 0 && !loadingMessages && !createChatSessionMutation.isPending && (
                <div className="mx-auto mt-6 grid max-w-[760px] gap-2 md:grid-cols-3">
                  {projectQuickActions.map((action) => (
                    <button
                      key={action.title}
                      type="button"
                      className="min-h-[74px] rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3 py-3 text-left transition hover:-translate-y-0.5 hover:border-[var(--color-action)] hover:shadow-[var(--shadow-card-hover-color)]"
                      onClick={() => handleQuickAction(action.prompt)}
                    >
                      <strong className="block text-[13px] text-[var(--color-text)]">{action.title}</strong>
                      <span className="mt-1 block text-[12px] leading-5 text-[var(--color-text-secondary)]">{action.description}</span>
                    </button>
                  ))}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
            <div className="z-30 -mt-36 shrink-0 px-5 pb-6 pt-12 [background:linear-gradient(180deg,rgba(255,255,255,0),var(--color-surface)_34%)]">
              <div className="mx-auto max-w-[760px]">
                {skillMenuOpen && (
                  <div className="mb-1 max-h-[260px] overflow-y-auto rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-glass)] p-1 text-[var(--color-text)] shadow-[var(--shadow-panel-color)] backdrop-blur-2xl">
                    <div className="flex justify-between gap-3 px-2.5 pb-1.5 pt-1 text-[11px] text-[var(--color-text-tertiary)]">
                      <span>{matchingSkills.length ? '可调用能力' : '没有匹配的能力'}</span>
                      <span>{matchingSkills.length ? '↑↓ 选择 · Enter 插入 · Esc 关闭' : '继续输入或按 Esc 关闭'}</span>
                    </div>
                    {matchingSkills.length > 0 && (
                      <div className="grid gap-0">
                        {matchingSkills.map((skill, index) => (
                          <button
                            key={skill.command}
                            type="button"
                            className={`grid h-10 w-full grid-cols-[24px_minmax(0,1fr)_36px] items-center gap-2 rounded-lg px-2 text-left transition ${
                              index === activeSkillIndex ? 'bg-[var(--color-surface-muted)]' : 'hover:bg-[var(--color-surface-muted)]'
                            }`}
                            onMouseEnter={() => setActiveSkillIndex(index)}
                            onClick={() => handleSelectSkill(skill)}
                          >
                            <span className="flex h-5 w-5 items-center justify-center text-[15px] text-[var(--color-text-secondary)]">
                              <ThunderboltOutlined />
                            </span>
                            <span className="flex min-w-0 items-baseline gap-2">
                              <strong className="shrink-0 font-mono text-[13px] font-semibold text-[var(--color-text)]">{skill.command}</strong>
                              <span className="min-w-0 truncate text-[12px] leading-5 text-[var(--color-text-secondary)]">
                                {skill.title} · {skill.description}
                              </span>
                            </span>
                            <span className="justify-self-end text-[12px] text-[var(--color-text-tertiary)]">
                              {skill.kind === 'markdown_skill' ? '指令' : '工具'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div className="overflow-hidden rounded-[24px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-4 py-3 shadow-[var(--shadow-panel-color)]">
                  {selectedSkill && (
                    <div className="mb-2 flex justify-start">
                      <button
                        type="button"
                        className="inline-flex min-h-7 items-center gap-2 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface-muted)] px-2.5 text-[12px] text-[var(--color-text-secondary)]"
                        onClick={handleClearSelectedSkill}
                        title="取消调用"
                      >
                        <span className="font-mono font-semibold text-[var(--color-accent)]">{selectedSkill.command}</span>
                        <span>{selectedSkill.title}</span>
                        <span className="text-[var(--color-text-tertiary)]">×</span>
                      </button>
                    </div>
                  )}
                  <Input.TextArea
                    ref={chatInputRef}
                    value={chatInput}
                    onChange={(event) => handleChatInputChange(event.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    autoSize={{ minRows: 1, maxRows: 3 }}
                    bordered={false}
                    placeholder={selectedSkill?.placeholder || '发消息，或输入 $ 调用 Skill'}
                    className="project-chat-composer-input !min-h-[34px] !px-0 !py-1 !text-[15px] !leading-6"
                  />
                  <div className="mt-2 flex items-center gap-2 border-t border-[var(--color-border)] pt-2">
                    <input
                      ref={skillFileInputRef}
                      type="file"
                      accept=".md,.markdown,text/markdown,text/plain"
                      className="hidden"
                      onChange={handleSkillFileChange}
                    />
                    <button
                      type="button"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[18px] leading-none text-[var(--color-text-secondary)] transition hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)]"
                      onClick={() => skillFileInputRef.current?.click()}
                      title="上传 Markdown Skill"
                      disabled={uploadSkillMutation.isPending}
                    >
                      {uploadSkillMutation.isPending ? <Spin size="small" /> : <PaperClipOutlined />}
                    </button>
                    <div className="h-5 w-px shrink-0 bg-[var(--color-border)]" />
                    <div className="project-chat-tool-scroll flex min-w-0 flex-1 gap-1 overflow-x-auto">
                      {nativeResearchToolTabs.map((tool) => (
                        <button
                          key={tool.key}
                          type="button"
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-[var(--color-text-secondary)] transition hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)]"
                          onClick={() => handleOpenResearchTool(tool)}
                          title={tool.description}
                        >
                          <span className="text-[16px] leading-none">{tool.icon}</span>
                          <span>{tool.label}</span>
                        </button>
                      ))}
                      <span className="mx-1 h-8 w-px shrink-0 bg-[var(--color-border)]" />
                      {externalToolTabs.map((tool) => (
                        <button
                          key={tool.key}
                          type="button"
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-[var(--color-text-secondary)] transition hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)]"
                          onClick={() => handleOpenExternalTool(tool)}
                          title={tool.description}
                        >
                          <span className="text-[16px] leading-none">{tool.icon}</span>
                          <span>{tool.label}</span>
                        </button>
                      ))}
                    </div>
                    <Button
                      type="primary"
                      shape="circle"
                      aria-label="发送"
                      icon={<SendOutlined />}
                      loading={sendChatMutation.isPending || runToolMutation.isPending}
                      disabled={!effectiveProjectId}
                      className="btn-primary !h-9 !w-9 !min-w-9 !p-0"
                      onClick={handleSendChat}
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        </main>

        <aside className="min-h-0 space-y-4 overflow-y-auto pr-1">
          <section className="surface-panel p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">最近动态</h2>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                  需求、会议、工具和记忆确认的时间线。
                </p>
              </div>
              {activeProject && (
                <Button size="small" onClick={() => navigate(`/projects/${activeProject.id}`)} className="btn-ghost !h-8">
                  详情
                </Button>
              )}
            </div>
            {loadingProject ? (
              <div className="flex h-32 items-center justify-center">
                <Spin />
              </div>
            ) : timeline.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] px-3 py-5 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                暂无过程记录。关联需求、创建会议或运行工具后会出现在这里。
              </div>
            ) : (
              <div className="max-h-[360px] overflow-y-auto pr-1">
                <div className="space-y-1">
                  {timelineGroups.map((group, index) => (
                    renderProcessTimelineGroup(group, index === timelineGroups.length - 1)
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="surface-panel p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">项目资料</h2>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                  工具、JoySpace、Oxygen 和文档沉淀的项目证据。
                </p>
              </div>
              <Button
                size="small"
                disabled={!effectiveProjectId}
                onClick={() => effectiveProjectId && navigate(`/projects/${effectiveProjectId}/sources`)}
                className="btn-ghost !h-8 !shrink-0"
              >
                进入
              </Button>
            </div>
            {projectSourcePreview.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] px-3 py-5 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                暂无项目资料。运行 JoySpace、Oxygen 或会议总结后会出现在这里。
              </div>
            ) : (
              <div className="space-y-2">
                {projectSourcePreview.map((source) => (
                  <button
                    key={source.id}
                    type="button"
                    onClick={() => effectiveProjectId && navigate(`/projects/${effectiveProjectId}/sources`)}
                    className="block w-full rounded-xl bg-[var(--color-surface-muted)] px-3 py-2 text-left transition hover:bg-[var(--color-surface-elevated)]"
                  >
                    <div className="mb-1 flex items-center gap-2">
                      <Tag className="!m-0">{getSourceKindLabel(source.source_kind)}</Tag>
                      <span className="text-[11px] text-[var(--color-text-tertiary)]">{formatTime(source.created_at)}</span>
                    </div>
                    <div className="truncate text-[12px] font-semibold text-[var(--color-text)]">{source.source_title}</div>
                    {source.summary ? (
                      <div className="mt-1 line-clamp-2 text-[12px] leading-5 text-[var(--color-text-secondary)]">{source.summary}</div>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="surface-panel p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--color-surface-muted)] text-[var(--color-primary)]">
                    <ThunderboltOutlined />
                  </span>
                  <div className="min-w-0">
                    <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">工具运行中心</h2>
                    <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                      浏览当前项目的运行中任务、历史结果和失败记录。
                    </p>
                  </div>
                </div>
	                <div className="flex flex-wrap gap-2">
	                  <Tag color={toolRuns.length > 0 ? 'blue' : undefined} className="!m-0">
	                    {getToolRunText(toolRuns)}
	                  </Tag>
	                  {toolStatuses.length > 0 ? (
	                    <Tag color={unavailableToolCount > 0 ? 'red' : degradedToolCount > 0 ? 'gold' : 'green'} className="!m-0">
	                      {readyToolCount}/{toolStatuses.length} 可用
	                    </Tag>
	                  ) : null}
	                  {toolRuns.some((run) => run.status === 'failed') ? (
	                    <Tag color="red" className="!m-0">存在失败任务</Tag>
	                  ) : null}
	                </div>
	              </div>
              <Button
                size="small"
                type="primary"
                disabled={!effectiveProjectId}
                onClick={() => effectiveProjectId && navigate(`/projects/${effectiveProjectId}/tools/runs`)}
                className="btn-primary !h-8 !shrink-0"
              >
	                进入
	              </Button>
	            </div>
	            {toolStatuses.length > 0 ? (
	              <div className="mt-3 rounded-xl bg-[var(--color-surface-muted)] px-3 py-3">
	                <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--color-text)]">
	                  {unavailableToolCount > 0 ? (
	                    <CloseCircleFilled className="text-red-500" />
	                  ) : (
	                    <CheckCircleOutlined className="text-green-600" />
	                  )}
	                  <span>
	                    工具状态：{readyToolCount} 个可用
	                    {degradedToolCount ? `，${degradedToolCount} 个降级` : ''}
	                    {unavailableToolCount ? `，${unavailableToolCount} 个不可用` : ''}
	                  </span>
	                </div>
	                {problematicTools.length > 0 ? (
	                  <div className="mt-2 space-y-1.5">
	                    {problematicTools.map((tool) => (
	                      <div key={tool.command} className="flex items-start justify-between gap-2 text-[12px] leading-5">
	                        <span className="min-w-0 truncate font-semibold text-[var(--color-text)]">
	                          {getToolDisplayName(tool.command, tool.title)}
	                        </span>
	                        <span className="shrink-0 text-[var(--color-text-secondary)]">
	                          {tool.status === 'degraded' ? '降级' : '不可用'}
	                        </span>
	                      </div>
	                    ))}
	                  </div>
	                ) : (
	                  <p className="m-0 mt-1 text-[12px] leading-5 text-[var(--color-text-secondary)]">
	                    当前注册工具依赖检查通过。
	                  </p>
	                )}
	              </div>
	            ) : null}
	          </section>

          <section className="surface-panel p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">Agent 活动</h2>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                  展示本轮对话、工具调用和记忆治理的处理状态。
                </p>
              </div>
              <Button
                size="small"
                disabled={!effectiveProjectId}
                onClick={() => effectiveProjectId && navigate(`/projects/${effectiveProjectId}/agent-activity`)}
                className="btn-ghost !h-8 !shrink-0"
              >
                进入
              </Button>
            </div>
            <div className="space-y-2">
              <div className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[var(--color-text)]">个人 Agent</span>
                  <Tag color="green" className="!m-0">就绪</Tag>
                </div>
                <p className="m-0 mt-1 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                  普通对话只使用轻上下文；项目资料和记忆需要用 $ 主动调用。
                </p>
              </div>
              <div className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[var(--color-text)]">工具任务</span>
                  <div className="flex items-center gap-2">
                    <Tag color={toolRuns.length > 0 ? 'blue' : undefined} className="!m-0">
                      {toolRuns.length > 0 ? `${toolRuns.length} 条` : '无记录'}
                    </Tag>
                    {effectiveProjectId ? (
                      <Button
                        size="small"
                        className="btn-ghost !h-7 !px-3 !text-[12px]"
                        onClick={() => navigate(`/projects/${effectiveProjectId}/agent-activity`)}
                      >
                        查看全部
                      </Button>
                    ) : null}
                  </div>
                </div>
                {toolRuns.length === 0 ? (
                  <p className="m-0 mt-1 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                    输入 $memory.search、$memory.propose 或 $system.info 可运行真实工具。
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {toolRuns.slice(0, 3).map((run) => (
                      <div
                        key={run.id}
                        onClick={() => navigate(`/projects/${effectiveProjectId}/tools/runs/${run.id}`)}
                        className="block w-full cursor-pointer rounded-lg bg-[var(--color-surface)] px-2.5 py-2 text-left transition hover:bg-[var(--color-surface-elevated)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[12px] font-semibold text-[var(--color-text)]">
                            {getToolDisplayName(run.command, run.title)}
                          </span>
                          <Tag
                            color={run.status === 'completed' ? 'green' : run.status === 'requires_confirmation' ? 'gold' : run.status === 'failed' ? 'red' : run.status === 'running' || run.status === 'queued' ? 'processing' : undefined}
                            className="!m-0"
                          >
                            {run.status === 'requires_confirmation' ? '待确认' : run.status === 'running' || run.status === 'queued' ? '运行中' : run.status}
                          </Tag>
                        </div>
                        <div className="mt-1 truncate text-[12px] text-[var(--color-text-secondary)]">
                          {run.result?.memoryCandidate?.content || run.result?.candidate?.content || run.result?.summary || run.error || run.input?.text || run.title}
                        </div>
                        {run.status === 'requires_confirmation' && (
                          <Button
                            size="small"
                            type="primary"
                            className="btn-primary !mt-2 !h-7 !px-3 !text-[12px]"
                            loading={confirmToolRunMutation.isPending}
                            onClick={(event) => {
                              event.stopPropagation();
                              confirmToolRunMutation.mutate(run.id);
                            }}
                          >
                            {run.result?.memoryCandidate?.target === 'personal' ? '确认写入个人记忆' : '确认写入项目记忆'}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="surface-panel p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">记忆系统</h2>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                  个人、项目、团队三层记忆分开治理，确认后才进入共享范围。
                </p>
              </div>
              <Button
                size="small"
                disabled={!effectiveProjectId}
                onClick={() => effectiveProjectId && navigate(`/projects/${effectiveProjectId}/memories`)}
                className="btn-ghost !h-8 !shrink-0"
              >
                管理
              </Button>
            </div>
            <div className="space-y-2">
              <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-3 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[var(--color-text)]">个人记忆</span>
                  <Tag color="purple" className="!m-0">私有</Tag>
                </div>
                <p className="m-0 mt-1 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                  来自用户跨项目行为、笔记、工具结果和对话反馈。
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {[
                    ['短期', selectedProject?.memorySummary?.personal?.pending || 0],
                    ['中期', selectedProject?.memorySummary?.personal?.confirmed || 0],
                    ['长期', 0],
                  ].map(([label, count]) => (
                    <div key={label} className="rounded-lg bg-[var(--color-surface-muted)] px-2 py-2">
                      <div className="text-[10px] font-semibold text-[var(--color-text-tertiary)]">{label}</div>
                      <div className="mt-0.5 text-[15px] font-semibold text-[var(--color-text)]">{count}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-3 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[var(--color-text)]">项目记忆</span>
                  <Tag color="blue" className="!m-0">共享</Tag>
                </div>
                <p className="m-0 mt-1 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                  由本项目中被确认的个人记忆、会议、需求、群聊和工具结果汇总。
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {[
                    ['已确认', selectedProject?.memorySummary?.project?.confirmed || 0],
                    ['待确认', selectedProject?.memorySummary?.project?.pending || 0],
                    ['来源', timeline.length],
                  ].map(([label, count]) => (
                    <div key={label} className="rounded-lg bg-[var(--color-surface-muted)] px-2 py-2">
                      <div className="text-[10px] font-semibold text-[var(--color-text-tertiary)]">{label}</div>
                      <div className="mt-0.5 text-[15px] font-semibold text-[var(--color-text)]">{count}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-3 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[var(--color-text)]">团队记忆</span>
                  <Tag color="green" className="!m-0">需采纳</Tag>
                </div>
                <p className="m-0 mt-1 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                  只有用户确认并被团队采纳的内容，才会进入团队可复用知识。
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {[
                    ['候选', selectedProject?.memorySummary?.team?.pending || 0],
                    ['已采纳', selectedProject?.memorySummary?.team?.confirmed || 0],
                    ['争议', 0],
                  ].map(([label, count]) => (
                    <div key={label} className="rounded-lg bg-[var(--color-surface-muted)] px-2 py-2">
                      <div className="text-[10px] font-semibold text-[var(--color-text-tertiary)]">{label}</div>
                      <div className="mt-0.5 text-[15px] font-semibold text-[var(--color-text)]">{count}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="surface-panel p-4">
            <div className="mb-3">
              <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">关键来源</h2>
              <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                AI 回答应优先引用这些项目内来源。
              </p>
            </div>
            <div className="space-y-2">
              {timeline.slice(0, 3).length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] px-3 py-4 text-[12px] text-[var(--color-text-secondary)]">
                  暂无来源。关联需求、会议或工具结果后会出现在这里。
                </div>
              ) : (
                timeline.slice(0, 3).map((event) => {
                  const meta = processTypeMeta[event.source_type] || processTypeMeta.project;
                  return (
                    <div key={`${event.source_type}-${event.source_id}`} className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-[var(--color-text)]">{event.description}</span>
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          style={{ backgroundColor: `${meta.tone}12`, color: meta.tone }}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">{event.title}</p>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="surface-panel p-4">
            <h2 className="m-0 mb-3 text-[16px] font-semibold text-[var(--color-text)]">待确认事项</h2>
            <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-3 py-3">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--color-text)]">
                <CheckCircleOutlined />
                暂无待确认事项
              </div>
              <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">
                后续工具结果、会议总结、候选团队记忆会进入这里。
              </p>
            </div>
          </section>
        </aside>
      </div>

      <Modal
        title="新建设计项目"
        open={isCreateOpen}
        onCancel={() => setIsCreateOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={createMutation.isPending}
      >
        <Form
          form={form}
          layout="vertical"
          className="mt-4"
          onFinish={(values) => createMutation.mutate(values)}
        >
          <Form.Item name="name" label="项目名称" rules={[{ required: true, message: '请输入项目名称' }]}>
            <Input placeholder="例如：搜索链路体验优化" />
          </Form.Item>
          <Form.Item
            name="stage"
            label="初始阶段（可选）"
            extra="不选择时默认进入“设计前”。后续可在项目工作台中手动切换；自动识别阶段需要等项目过程数据沉淀后再启用。"
          >
            <Select
              allowClear
              placeholder="不选择则默认设计前"
              options={[
                { value: 'before_design', label: '设计前：分析 / 策略' },
                { value: 'designing', label: '设计中：协作 / 验证' },
                { value: 'after_design', label: '设计后：审核 / 回收' },
              ]}
            />
          </Form.Item>
          <Form.Item name="description" label="项目描述">
            <Input.TextArea rows={4} maxLength={5000} placeholder="描述项目目标、背景和当前已知约束" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={activeNativeTool?.label || '项目工具'}
        open={Boolean(activeNativeTool)}
        onCancel={() => setActiveNativeTool(null)}
        footer={null}
        width="min(1120px, 94vw)"
        destroyOnClose
      >
        <div className="mt-4">
          {renderNativeToolEntry()}
        </div>
      </Modal>

      <Modal
        title={activeExternalTool?.label || '外部工具'}
        open={Boolean(activeExternalTool)}
        onCancel={() => setActiveExternalTool(null)}
        footer={null}
        width="92vw"
        className="external-tool-modal"
        destroyOnClose
      >
        {activeExternalTool?.url ? (
          <iframe
            title={activeExternalTool.label}
            src={activeExternalTool.url}
            className="h-[78vh] w-full border-0"
          />
        ) : (
          <div className="px-4 py-8 text-center text-[13px] text-[var(--color-text-secondary)]">
            {activeExternalTool?.description || '该工具入口尚未配置 URL。'}
          </div>
        )}
      </Modal>

    </div>
  );
};

export default DesignProjects;
