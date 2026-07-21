import { config } from '../config';
import type { ToolContext } from './toolRegistry';

export type ResearchToolKind = 'persona' | 'aesthetic' | 'vision' | 'experience';

export type ResearchMemoryCandidate = {
  target: 'personal' | 'project';
  type: 'preference' | 'workflow' | 'decision' | 'risk' | 'insight' | 'recommendation' | 'evaluation';
  title: string;
  content: string;
  confidence: number;
};

export type ResearchToolResult = {
  kind: ResearchToolKind;
  summary: string;
  sections: Array<{
    title: string;
    items: string[];
  }>;
  raw?: Record<string, unknown>;
  memoryCandidates: ResearchMemoryCandidate[];
  warnings: string[];
};

type ResearchAttachment = {
  url: string;
  name: string;
  mimeType: string;
  size: number;
};

type UsersResearchTaskState = {
  taskId: string;
  status: string;
  currentNode?: string;
  analysisPlan?: Record<string, unknown>;
  moduleResults?: {
    personaSimulation?: Record<string, unknown>;
    aestheticQuant?: Record<string, unknown>;
    visualReview?: Record<string, unknown>;
    experienceModel?: Record<string, unknown>;
  };
  personaFindings?: unknown[];
  visionFindings?: unknown[];
  runStats?: { warnings?: string[] };
};

const usersResearchPollIntervalMs = 3000;
const usersResearchTerminalStatuses = new Set(['completed', 'awaiting_review', 'failed', 'cancelled']);

const toolLabels: Record<ResearchToolKind, string> = {
  persona: '模拟用户',
  aesthetic: '美学量化',
  vision: '视觉评审',
  experience: '体验模型评估',
};

const trimText = (value: unknown, fallback = '') =>
  String(value || fallback).replace(/\s+/g, ' ').trim();

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())) : [];

const uniqueStrings = (values: string[]) => Array.from(new Set(values));

const asAttachments = (value: unknown): ResearchAttachment[] =>
  Array.isArray(value)
    ? value.filter((item): item is ResearchAttachment => {
      const record = asRecord(item);
      return typeof record.url === 'string' && typeof record.name === 'string';
    })
    : [];

const fallbackResult = (kind: ResearchToolKind, inputText: string, memoryContext?: string): ResearchToolResult => {
  const label = toolLabels[kind];
  const subject = trimText(inputText, '当前项目输入');

  const templates: Record<ResearchToolKind, ResearchToolResult> = {
    persona: {
      kind,
      summary: `已完成${label}：围绕“${subject}”生成目标用户视角的初步判断。`,
      sections: [
        {
          title: '用户反馈',
          items: [
            '新用户会优先关注价值表达是否清晰。',
            '高意向用户更在意行动路径是否短、风险说明是否充分。',
            '低熟悉度用户可能需要更多上下文提示。',
          ],
        },
        {
          title: '优化建议',
          items: ['补充关键场景说明。', '把主行动点放在更高优先级位置。'],
        },
      ],
      memoryCandidates: [
        {
          target: 'project',
          type: 'insight',
          title: '模拟用户共性反馈',
          content: `围绕“${subject}”，模拟用户反馈集中在价值表达、行动路径和风险说明三个方面。`,
          confidence: 0.72,
        },
        {
          target: 'personal',
          type: 'preference',
          title: '模拟用户工具使用偏好',
          content: '用户在项目分析中使用模拟用户工具评估目标人群反馈。',
          confidence: 0.66,
        },
      ],
      warnings: ['当前为 DesignOS 本地 adapter 结果；配置外部研究服务后可返回完整 users-research-all 分析。'],
    },
    aesthetic: {
      kind,
      summary: `已完成${label}：围绕“${subject}”生成视觉量化风险摘要。`,
      sections: [
        {
          title: '量化观察',
          items: ['首屏层级需要保持一个主焦点。', 'CTA 与背景之间需要足够对比。', '信息密度过高会削弱浏览效率。'],
        },
        {
          title: '优化建议',
          items: ['提高关键按钮对比度。', '减少次要元素对主视觉的干扰。'],
        },
      ],
      memoryCandidates: [
        {
          target: 'project',
          type: 'risk',
          title: '美学量化风险',
          content: `“${subject}”需要重点检查首屏主焦点、CTA 对比度和信息密度。`,
          confidence: 0.7,
        },
      ],
      warnings: ['当前为文本降级分析；完整 ROI、注意力和配色结果需要接入美学量化服务输入。'],
    },
    vision: {
      kind,
      summary: `已完成${label}：围绕“${subject}”生成视觉专家评审摘要。`,
      sections: [
        {
          title: '视觉问题',
          items: ['视觉层级需要服务核心业务目标。', '文案、图像和按钮之间应形成明确阅读顺序。'],
        },
        {
          title: '行动建议',
          items: ['明确主信息区。', '弱化非关键视觉元素。'],
        },
      ],
      memoryCandidates: [
        {
          target: 'project',
          type: 'evaluation',
          title: '视觉评审结论',
          content: `视觉评审建议围绕“${subject}”优先处理层级、阅读顺序和主行动点。`,
          confidence: 0.71,
        },
      ],
      warnings: ['当前为 DesignOS 本地 adapter 结果；图片级 MoE 评审需配置外部研究服务。'],
    },
    experience: {
      kind,
      summary: `已完成${label}：围绕“${subject}”生成体验框架评估摘要。`,
      sections: [
        {
          title: '体验判断',
          items: ['当前方案需要降低认知负担。', '用户从理解到行动的路径应更短。'],
        },
        {
          title: '优先动作',
          items: ['先澄清核心任务。', '再压缩决策路径。'],
        },
      ],
      memoryCandidates: [
        {
          target: 'project',
          type: 'recommendation',
          title: '体验模型优化建议',
          content: `体验模型评估建议围绕“${subject}”降低认知负担并压缩关键决策路径。`,
          confidence: 0.7,
        },
        {
          target: 'personal',
          type: 'workflow',
          title: '体验模型工具使用记录',
          content: '用户在项目中使用体验模型评估来辅助判断方案体验风险。',
          confidence: 0.62,
        },
      ],
      warnings: ['当前为本地框架摘要；完整体验模型库评估需配置外部研究服务。'],
    },
  };

  const result = templates[kind];
  return memoryContext
    ? { ...result, raw: { ...(result.raw || {}), memoryContext } }
    : result;
};

const callExternalResearchService = async (
  kind: ResearchToolKind,
  ctx: ToolContext,
  input: Record<string, unknown>,
): Promise<ResearchToolResult | null> => {
  if (!config.researchTools.baseUrl) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.researchTools.timeoutMs);
  try {
    const orchestrated = await callUsersResearchTaskService(kind, ctx, input, controller.signal);
    if (orchestrated) return orchestrated;

    const response = await fetch(`${config.researchTools.baseUrl.replace(/\/$/, '')}/api/designos/tools/${kind}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        ...(config.researchTools.apiKey ? { authorization: `Bearer ${config.researchTools.apiKey}` } : {}),
      },
      body: JSON.stringify({
        projectId: ctx.projectId,
        requirementId: ctx.requirementId,
        userId: ctx.user.userId,
        input,
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`Research service ${response.status}: ${body.slice(0, 200)}`);
    }

    const payload = await response.json() as { data?: ResearchToolResult } | ResearchToolResult;
    return 'data' in payload && payload.data ? payload.data : payload as ResearchToolResult;
  } finally {
    clearTimeout(timeout);
  }
};

const toAbsoluteDesignOsUrl = (url: string) => {
  if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url;
  const origin = `http://localhost:${config.port}`;
  return `${origin}${url.startsWith('/') ? url : `/${url}`}`;
};

const toUsersResearchFile = (item: ResearchAttachment, index: number, fileType: 'image' | 'design' = 'image') => ({
  fileId: `designos_${index + 1}_${item.name.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
  fileName: item.name,
  fileType,
  sourceUrl: toAbsoluteDesignOsUrl(item.url),
  mimeType: item.mimeType,
  sizeBytes: item.size,
});

const buildUsersResearchPayload = (kind: ResearchToolKind, input: Record<string, unknown>) => {
  const parameters = asRecord(input.parameters);
  const attachments = asAttachments(input.attachments);
  const query = trimText(parameters.query || parameters.originalQuery || input.text, 'DesignOS 工具分析任务');
  const title = trimText(parameters.title, toolLabels[kind]);
  const rawDesignFiles = asAttachments(parameters.uploadedDesigns).length
    ? asAttachments(parameters.uploadedDesigns)
    : attachments;
  const designFiles = kind === 'persona' ? [] : rawDesignFiles;
  const uploadedFiles = asAttachments(parameters.uploadedFiles).length
    ? asAttachments(parameters.uploadedFiles)
    : attachments;

  const enabledModules = {
    evidence: true,
    visionMoE: kind === 'vision',
    brandAssociation: false,
    aestheticQuant: kind === 'aesthetic',
    personaSandbox: kind === 'persona',
    externalSearch: false,
    multiModelReview: kind === 'vision',
  };

  return {
    title,
    query,
    inputType: designFiles.length ? 'mixed' : 'text',
    taskMode: designFiles.length ? 'design_review' : 'quick_judgment',
    enabledModules,
    attachments: uploadedFiles.map((item, index) => toUsersResearchFile(item, index, 'image')),
    designFiles: designFiles.map((item, index) => toUsersResearchFile(item, index, 'design')),
    personaConfig: kind === 'persona'
      ? {
        scenarioId: trimText(parameters.scenarioId),
        profileFiles: [],
      }
      : undefined,
    aestheticQuantConfig: kind === 'aesthetic'
      ? asRecord(parameters.aestheticQuantConfig)
      : undefined,
    aestheticRois: kind === 'aesthetic' && Array.isArray(parameters.aestheticRois)
      ? parameters.aestheticRois
      : undefined,
    aestheticForegroundFiles: kind === 'aesthetic'
      ? asAttachments(parameters.aestheticForegroundFiles).map((item, index) => toUsersResearchFile(item, index, 'image'))
      : undefined,
    aestheticBackgroundFiles: kind === 'aesthetic'
      ? asAttachments(parameters.aestheticBackgroundFiles).map((item, index) => toUsersResearchFile(item, index, 'image'))
      : undefined,
  };
};

const requestUsersResearch = async <T>(
  path: string,
  init: RequestInit & { signal: AbortSignal },
): Promise<T> => {
  const baseUrl = config.researchTools.baseUrl.replace(/\/$/, '');
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(config.researchTools.apiKey ? { authorization: `Bearer ${config.researchTools.apiKey}` } : {}),
      ...(init.headers || {}),
    },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Research service ${response.status}: ${body.slice(0, 200)}`);
  }
  return response.json() as Promise<T>;
};

const summarizeExternalResult = (kind: ResearchToolKind, state: UsersResearchTaskState, moduleResult: Record<string, unknown>) => {
  if (kind === 'persona') {
    const aggregate = asRecord(moduleResult.aggregate);
    const reviews = Array.isArray(moduleResult.reviews) ? moduleResult.reviews.length : 0;
    return `已完成模拟用户：生成 ${reviews} 个 Persona 反馈，沉淀共性痛点 ${asStringArray(aggregate.sharedPainPoints).length} 条。`;
  }
  if (kind === 'aesthetic') {
    return `已完成美学量化：综合分 ${moduleResult.overallScore ?? '-'}，ROI 数量 ${Array.isArray(moduleResult.roiResults) ? moduleResult.roiResults.length : 0}。`;
  }
  if (kind === 'vision') {
    const reviewers = Array.isArray(moduleResult.reviewers) ? moduleResult.reviewers.length : 0;
    const actions = Array.isArray(moduleResult.prioritizedActions) ? moduleResult.prioritizedActions.length : 0;
    return `已完成视觉评审：${reviewers} 个角色参与评审，形成 ${actions} 条优先动作。`;
  }
  const diagnosis = asRecord(moduleResult.finalDiagnosis);
  return `已完成体验模型评估：${trimText(diagnosis.oneLineDiagnosis || moduleResult.summary, '已生成结构化体验诊断。')}`;
};

const buildExternalMemoryCandidates = (
  kind: ResearchToolKind,
  input: Record<string, unknown>,
  moduleResult: Record<string, unknown>,
): ResearchMemoryCandidate[] => {
  const subject = trimText(asRecord(input.parameters).query || asRecord(input.parameters).title || input.text, toolLabels[kind]);
  return [
    {
      target: 'project',
      type: kind === 'aesthetic' ? 'risk' : kind === 'vision' ? 'evaluation' : kind === 'experience' ? 'recommendation' : 'insight',
      title: `${toolLabels[kind]}分析结果`,
      content: `${toolLabels[kind]}已完成：${summarizeExternalResult(kind, { taskId: '', status: '' }, moduleResult)} 输入主题：${subject}`,
      confidence: 0.8,
    },
  ];
};

const pickModuleResult = (kind: ResearchToolKind, state: UsersResearchTaskState) => {
  if (kind === 'persona') return asRecord(state.moduleResults?.personaSimulation);
  if (kind === 'aesthetic') return asRecord(state.moduleResults?.aestheticQuant);
  if (kind === 'vision') return asRecord(state.moduleResults?.visualReview);
  return asRecord(state.moduleResults?.experienceModel);
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const waitForUsersResearchModuleResult = async (
  kind: ResearchToolKind,
  taskId: string,
  signal: AbortSignal,
): Promise<UsersResearchTaskState> => {
  const deadline = Date.now() + config.researchTools.timeoutMs;
  let latest: UsersResearchTaskState | undefined;

  while (Date.now() < deadline) {
    if (signal.aborted) throw new Error('Research service request aborted');
    latest = await requestUsersResearch<UsersResearchTaskState>(`/api/research/tasks/${taskId}/state`, {
      method: 'GET',
      signal,
    });
    if (Object.keys(pickModuleResult(kind, latest)).length) return latest;
    if (usersResearchTerminalStatuses.has(latest.status)) return latest;
    await wait(usersResearchPollIntervalMs);
  }

  throw new Error(`Research service timed out waiting for ${toolLabels[kind]} result`);
};

const callUsersResearchTaskService = async (
  kind: ResearchToolKind,
  ctx: ToolContext,
  input: Record<string, unknown>,
  signal: AbortSignal,
): Promise<ResearchToolResult | null> => {
  const payload = buildUsersResearchPayload(kind, input);
  const created = await requestUsersResearch<{ taskId: string }>('/api/research/tasks', {
    method: 'POST',
    signal,
    body: JSON.stringify(payload),
  });

  await requestUsersResearch<{ taskId: string; status: string }>(`/api/research/tasks/${created.taskId}/run`, {
    method: 'POST',
    signal,
    body: JSON.stringify({ runMode: 'async' }),
  });

  const state = await waitForUsersResearchModuleResult(kind, created.taskId, signal);
  const moduleResult = pickModuleResult(kind, state);
  if (!Object.keys(moduleResult).length) return null;

  const warnings = uniqueStrings([
    ...asStringArray(moduleResult.warnings),
    ...asStringArray(state.runStats?.warnings),
  ]);
  return {
    kind,
    summary: summarizeExternalResult(kind, state, moduleResult),
    sections: [],
    raw: {
      source: 'users-research-all',
      taskId: state.taskId,
      status: state.status,
      currentNode: state.currentNode,
      analysisPlan: state.analysisPlan,
      moduleResult,
      personaFindings: state.personaFindings,
      visionFindings: state.visionFindings,
    },
    memoryCandidates: buildExternalMemoryCandidates(kind, input, moduleResult),
    warnings,
  };
};

export const runResearchTool = async (
  kind: ResearchToolKind,
  ctx: ToolContext,
  input: Record<string, unknown>,
): Promise<ResearchToolResult> => {
  const inputText = trimText(input.text);
  const memoryContext = trimText(input.memoryContext);
  const external = await callExternalResearchService(kind, ctx, input).catch((error) => {
    const fallback = fallbackResult(kind, inputText, memoryContext);
    return {
      ...fallback,
      warnings: [
        `外部研究服务调用失败：${error instanceof Error ? error.message : String(error)}`,
        ...fallback.warnings,
      ],
    };
  });

  return external || fallbackResult(kind, inputText, memoryContext);
};
