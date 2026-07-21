import OpenAI from 'openai';
import { config } from '../config';
import fs from 'fs';
import path from 'path';

// 10项清单的标准定义（与 clarify-design-req/references/checklist.md 保持一致）
export interface ChecklistItem {
  id: string;
  name: string;
  description: string;
  example: string;
  required: boolean;
}

export interface RequirementAIContext {
  definitionName?: string | null;
  definitionContent?: string | null;
  checklistItems?: ChecklistItem[] | null;
  prdContent?: string | null;
}

type ChecklistStatus = 'hit' | 'partial' | 'missing';
export type RequirementAnalysisMaterialType = 'empty_prd' | 'short_text' | 'standard_text' | 'long_markdown';
export type RequirementAnalysisStrategy = 'fast_local' | 'remote_compact' | 'remote_compact_fallback';

interface ChecklistAnalysisItem extends ChecklistItem {
  status: ChecklistStatus;
}

export interface RequirementAnalysisMeta {
  materialType: RequirementAnalysisMaterialType;
  strategy: RequirementAnalysisStrategy;
  titleDescriptionLength: number;
  prdLength: number;
  remoteAttempted: boolean;
  usedRemoteAi: boolean;
  contextCompacted: boolean;
  durationMs: number;
}

type RequirementAnalysisResult = {
  checklist: ChecklistAnalysisItem[];
  questions: Array<{
    id: string;
    checklistId: string;
    question: string;
    options?: string[];
  }>;
  missingItems: ChecklistItem[];
  analysisMeta: RequirementAnalysisMeta;
};

type AnalysisProfile = {
  materialType: RequirementAnalysisMaterialType;
  titleDescriptionLength: number;
  prdLength: number;
  shouldUseRemote: boolean;
  contextCompacted: boolean;
};

const SHORT_PRD_MAX_LENGTH = 300;
const LONG_MARKDOWN_MIN_LENGTH = 2500;
const ANALYSIS_DEFINITION_MAX_LENGTH = 2500;
const ANALYSIS_PRD_MAX_LENGTH = 6000;
const FAST_ANALYZE_TIMEOUT_MS = 8000;

const CHECKLIST_SIGNAL_PATTERNS: Record<string, RegExp> = {
  business_goal: /(业务目标|目标|提升|增长|拉新|转化|复购|GMV|CTR|点击|成交|销售|转化率|点击率)/i,
  target_user: /(目标用户|用户|人群|客群|会员|新客|老客|年龄|城市|画像)/i,
  core_scenario: /(核心场景|场景|入口|路径|push|banner|首页|搜索|会场|诉求|进入)/i,
  core_pages: /(核心页面|页面|楼层|弹窗|详情页|列表|模块|状态|空状态|加载)/i,
  success_metric: /(成功指标|指标|转化率|点击率|停留|GMV|UV|PV|CTR|提升\s*\d|\d+%|目标值)/i,
  constraints: /(约束|必须|复用|品牌|组件|规范|禁区|时间|限制|不允许)/i,
  risks: /(风险|超时|性能|弱网|兼容|延期|依赖|不确定)/i,
  cycle_type: /(周期|短期|长期|A\/B|AB测试|实验|上线|排期|周|天)/i,
  open_questions: /(待确认|待定|不确定|是否|需要确认|问题)/i,
};

const UNCERTAIN_ANSWER_PATTERN = /(待定|TBD|不确定|稍后补充|不知道|暂无|没有|无)$/i;
const NUMBER_OR_TARGET_PATTERN = /(\d+(\.\d+)?\s*%?|\d+\s*(天|周|月|个|页|屏|模块|楼层|人|次|小时|分钟))/;
const SEPARATOR_PATTERN = /[、，,；;→>\n]/;

const DEFAULT_CHECKLIST: ChecklistItem[] = [
  { id: 'one_liner', name: '一句话需求', description: '用一句话概括需求，包含明确动作 + 对象 + 范围', example: '为618大促会场设计3个核心楼层组件，提升用户停留时长', required: true },
  { id: 'business_goal', name: '业务目标', description: '本次设计的商业目标是什么，需附带可量化指标', example: '拉新 - 新客转化率提升15%', required: true },
  { id: 'target_user', name: '目标用户', description: '描述目标用户的身份和关键属性', example: '25-35岁一二线城市女性，年均消费5000+', required: true },
  { id: 'core_scenario', name: '核心场景', description: '用户从哪个入口进入，当时的诉求是什么', example: '用户收到push通知进入会场，诉求是快速找到优惠信息', required: true },
  { id: 'core_pages', name: '核心页面', description: '需要设计的页面清单及各页面的主次关系', example: '主会场（主）→ 品类分会场（次）→ 商品详情页（承接）', required: true },
  { id: 'success_metric', name: '成功指标', description: '1-3个可量化的指标及目标值', example: '页面停留时长提升20%、点击率提升10%', required: true },
  { id: 'constraints', name: '约束条件', description: '必须复用的组件、品牌禁区、A/B测试约束、时间约束等', example: '必须复用现有商品卡组件；品牌色不允许修改', required: false },
  { id: 'risks', name: '风险点', description: '至少识别1个具体风险', example: '大促期间流量激增可能导致首屏加载超时', required: false },
  { id: 'cycle_type', name: '周期与类型', description: '项目是短期/长期，是否涉及A/B测试', example: '短期项目（2周），上线后需进行A/B测试', required: false },
  { id: 'open_questions', name: '待澄清问题', description: '用户主动暴露的、尚未确定的不确定点', example: '尚未确定是否支持跨境商品展示', required: false },
];

class AIService {
  private clients: Map<string, OpenAI> = new Map();
  private checklist: ChecklistItem[] = DEFAULT_CHECKLIST;

  constructor() {
    this.initClients();
    this.loadChecklist();
  }

  private initClients() {
    if (config.ai.openai.apiKey) {
      this.clients.set('openai', new OpenAI({
        apiKey: config.ai.openai.apiKey,
        baseURL: config.ai.openai.baseUrl,
      }));
    }
    if (config.ai.jdcloud.apiKey && config.ai.jdcloud.baseUrl) {
      this.clients.set('jdcloud', new OpenAI({
        apiKey: config.ai.jdcloud.apiKey,
        baseURL: config.ai.jdcloud.baseUrl,
        timeout: 120000,
      }));
    }
  }

  // 从 clarify-design-req/references/checklist.md 加载清单（如果文件存在）
  private loadChecklist() {
    const checklistPath = path.resolve(__dirname, '../../../clarify-design-req/references/checklist.md');
    try {
      if (fs.existsSync(checklistPath)) {
        const content = fs.readFileSync(checklistPath, 'utf-8');
        const parsed = this.parseChecklistMarkdown(content);
        if (parsed.length > 0) {
          this.checklist = parsed;
          console.log(`[AI] 已加载检查清单: ${checklistPath}, 共 ${parsed.length} 项`);
        }
      }
    } catch (err) {
      console.warn('[AI] 加载 checklist.md 失败，使用默认清单', err);
    }
  }

  // 简单解析 checklist.md，提取清单项
  parseChecklistMarkdown(content: string): ChecklistItem[] {
    const items: ChecklistItem[] = [];
    const sectionRegex = /### \d+\.\s+(.+?)\s*\(([^)]+)\)\n- \*\*说明\*\*：(.+)\n- \*\*示例\*\*：(.+)\n- \*\*必需\*\*：(.+)/g;
    let match;
    while ((match = sectionRegex.exec(content)) !== null) {
      items.push({
        id: match[2].trim(),
        name: match[1].trim(),
        description: match[3].trim(),
        example: match[4].trim(),
        required: match[5].trim().includes('是'),
      });
    }
    return items;
  }

  getChecklist(): ChecklistItem[] {
    return this.checklist;
  }

  private resolveChecklist(checklistItems?: ChecklistItem[] | null): ChecklistItem[] {
    return Array.isArray(checklistItems) && checklistItems.length > 0 ? checklistItems : this.checklist;
  }

  getClient(provider?: string): OpenAI | null {
    const p = provider || config.ai.defaultProvider;
    return this.clients.get(p) || null;
  }

  getModel(provider?: string): string {
    const p = provider || config.ai.defaultProvider;
    if (p === 'jdcloud') return config.ai.jdcloud.model;
    return config.ai.openai.model;
  }

  async chatCompletion(
    messages: any[],
    options?: { model?: string; temperature?: number; maxTokens?: number; provider?: string; timeoutMs?: number }
  ): Promise<string> {
    if (process.env.AI_DISABLE_REMOTE === 'true') {
      throw new Error('Remote AI calls disabled by AI_DISABLE_REMOTE');
    }

    const provider = options?.provider || config.ai.defaultProvider;
    const client = this.getClient(provider);
    if (!client) {
      throw new Error(`AI client "${provider}" not initialized. Check API key and baseURL.`);
    }

    const model = options?.model || this.getModel(provider);
    const payload: any = { model, messages };
    if (provider !== 'jdcloud') {
      payload.temperature = options?.temperature ?? 0.7;
      payload.max_tokens = options?.maxTokens;
    }

    console.log(`[AI ${provider}] Request model=${model}, messages=${messages.length}`);
    const requestOptions = { timeout: options?.timeoutMs ?? config.ai.timeoutMs };
    const response = await client.chat.completions.create(payload, requestOptions);
    console.log(`[AI ${provider}] Response:`, response.choices[0]?.message?.content?.slice(0, 200));

    return response.choices[0]?.message?.content || '';
  }

  // 需求澄清专用的系统提示
  getClarificationSystemPrompt(): string {
    return `你是电商设计需求澄清助手。你的目标是帮助用户把模糊的设计需求转化为结构化的"设计分析报告"。

你必须严格按照以下规则：
1. 一次只问一个核心问题
2. 不要替用户编造业务目标、指标、品牌禁区
3. 提供参考选项帮助用户回答
4. 用户答完后立即进入下一条

当前阶段：请根据已收集的信息，对照检查清单判断下一步该问什么。如果已全部收集完毕，请生成完整的设计分析报告。`;
  }

  // 将 checklist 格式化为 prompt 文本
  formatChecklistPrompt(checklistItems?: ChecklistItem[] | null): string {
    const checklist = this.resolveChecklist(checklistItems);
    const lines = checklist.map((item, idx) => {
      const reqMark = item.required ? '【必需】' : '【建议】';
      return `${idx + 1}. ${item.name}(${item.id}) ${reqMark} - ${item.description}\n   示例：${item.example}`;
    });
    return lines.join('\n\n');
  }

  private isWeakAnswer(value: string): boolean {
    return value.length < 5 || UNCERTAIN_ANSWER_PATTERN.test(value);
  }

  private hasAny(value: string, pattern: RegExp): boolean {
    return pattern.test(value);
  }

  private evaluateChecklistAnswer(item: ChecklistItem, value: string): ChecklistStatus {
    const answer = value.trim();
    if (!answer) return 'missing';
    if (this.isWeakAnswer(answer)) return 'partial';

    switch (item.id) {
      case 'one_liner': {
        const hasAction = this.hasAny(answer, /(设计|改版|优化|新增|搭建|制作|调整|输出|做)/);
        const hasObject = this.hasAny(answer, /(页面|首页|会场|楼层|组件|模块|弹窗|活动|系统|流程|海报|详情页)/);
        return answer.length >= 10 && hasAction && hasObject ? 'hit' : 'partial';
      }
      case 'business_goal': {
        const hasGoal = this.hasAny(answer, /(提升|增长|降低|拉新|转化|复购|留存|成交|点击|GMV|CTR|效率|体验|领取)/i);
        return hasGoal && answer.length >= 10 ? 'hit' : 'partial';
      }
      case 'target_user': {
        const tooGeneric = /^(用户|客户|消费者|所有用户|全部用户)$/.test(answer);
        const hasUserSignal = this.hasAny(answer, /(新客|老客|会员|商家|运营|设计师|高频|低频|移动端|PC|价格敏感|人群|画像|城市|年龄|女性|男性|学生|白领)/i);
        return !tooGeneric && answer.length >= 8 && hasUserSignal ? 'hit' : 'partial';
      }
      case 'core_scenario': {
        const hasEntry = this.hasAny(answer, /(入口|进入|首页|搜索|push|banner|会场|详情页|频道|路径)/i);
        const hasIntent = this.hasAny(answer, /(希望|诉求|寻找|领取|购买|浏览|对比|下单|找到|完成|进入|查看)/);
        return answer.length >= 12 && hasEntry && hasIntent ? 'hit' : 'partial';
      }
      case 'core_pages': {
        const hasPage = this.hasAny(answer, /(首页|页面|会场|楼层|弹窗|列表|详情页|模块|空状态|加载|异常|表单|卡片)/);
        const hasScope = SEPARATOR_PATTERN.test(answer) || this.hasAny(answer, /(多个|至少|包含|以及|和|与)/);
        return answer.length >= 8 && hasPage && hasScope ? 'hit' : 'partial';
      }
      case 'success_metric': {
        const hasMetric = this.hasAny(answer, /(点击率|转化率|领取率|停留|GMV|UV|PV|CTR|CVR|满意度|完成率|耗时|成功率|提升|降低)/i);
        return hasMetric && NUMBER_OR_TARGET_PATTERN.test(answer) ? 'hit' : 'partial';
      }
      case 'constraints': {
        const hasConstraint = this.hasAny(answer, /(必须|不允许|复用|品牌|组件|规范|禁区|时间|预算|技术|依赖|限制|兼容)/);
        return answer.length >= 8 && hasConstraint ? 'hit' : 'partial';
      }
      case 'risks': {
        const hasRisk = this.hasAny(answer, /(风险|超时|性能|弱网|兼容|延期|依赖|不确定|失败|阻塞|资源|加载)/);
        return answer.length >= 8 && hasRisk ? 'hit' : 'partial';
      }
      case 'cycle_type': {
        const hasCycle = this.hasAny(answer, /(短期|长期|周期|周|天|月|上线|排期|A\/B|AB测试|实验|迭代)/i);
        return hasCycle ? 'hit' : 'partial';
      }
      case 'open_questions': {
        return answer.length >= 5 ? 'hit' : 'partial';
      }
      default:
        return answer.length >= 5 ? 'hit' : 'partial';
    }
  }

  // 将用户已有澄清数据与 checklist 对比，找出缺失项
  evaluateChecklist(clarificationData: Record<string, any>, checklistItems?: ChecklistItem[] | null): {
    missing: ChecklistItem[];
    partial: ChecklistItem[];
    hit: ChecklistItem[];
  } {
    const answers = clarificationData.answers || clarificationData || {};
    const checklist = this.resolveChecklist(checklistItems);
    const missing: ChecklistItem[] = [];
    const partial: ChecklistItem[] = [];
    const hit: ChecklistItem[] = [];

    for (const item of checklist) {
      const val = answers[item.id];
      const strVal = val ? String(val).trim() : '';
      const status = this.evaluateChecklistAnswer(item, strVal);
      if (status === 'missing') {
        missing.push(item);
      } else if (status === 'partial') {
        partial.push(item);
      } else {
        hit.push(item);
      }
    }

    return { missing, partial, hit };
  }

  private normalizeChecklistStatus(status: unknown): ChecklistStatus {
    if (status === 'hit' || status === 'partial' || status === 'missing') {
      return status;
    }
    return 'missing';
  }

  private getExistingStatusOverrides(
    clarificationData: Record<string, any>,
    checklistItems?: ChecklistItem[] | null
  ): Map<string, ChecklistStatus> {
    const answers = clarificationData.answers || clarificationData || {};
    const answeredIds = new Set(
      Object.entries(answers)
        .filter(([, value]) => String(value || '').trim())
        .map(([id]) => id)
    );
    const evaluation = this.evaluateChecklist(clarificationData, checklistItems);
    const overrides = new Map<string, ChecklistStatus>();

    for (const item of evaluation.hit) {
      if (answeredIds.has(item.id)) overrides.set(item.id, 'hit');
    }
    for (const item of evaluation.partial) {
      if (answeredIds.has(item.id)) overrides.set(item.id, 'partial');
    }

    return overrides;
  }

  private enrichChecklistAnalysis(
    checklist: Array<{ id?: string; name?: string; status?: unknown }>,
    existingStatusOverrides: Map<string, ChecklistStatus>,
    checklistItems?: ChecklistItem[] | null
  ): ChecklistAnalysisItem[] {
    const sourceChecklist = this.resolveChecklist(checklistItems);
    const analysisById = new Map(
      checklist
        .filter((item) => item.id)
        .map((item) => [item.id as string, item])
    );

    return sourceChecklist.map((source) => {
      const analysis = analysisById.get(source.id);
      return {
        ...source,
        name: analysis?.name || source.name,
        status: existingStatusOverrides.get(source.id) || this.normalizeChecklistStatus(analysis?.status),
      };
    });
  }

  private getIncompleteChecklistItems(checklist: ChecklistAnalysisItem[]): ChecklistItem[] {
    return checklist
      .filter((item) => item.status !== 'hit')
      .map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        example: item.example,
        required: item.required,
      }));
  }

  private normalizeAnalysisText(value?: string | null): string {
    return String(value || '').replace(/\r\n/g, '\n').trim();
  }

  private isMarkdownLike(text: string): boolean {
    return /^#{1,6}\s+\S/m.test(text) || /\n[-*]\s+\S/.test(text) || /\n\|.+\|/.test(text);
  }

  private classifyAnalysisInput(
    title: string,
    description: string,
    context: RequirementAIContext
  ): AnalysisProfile {
    const prdContent = this.normalizeAnalysisText(context.prdContent);
    const titleDescriptionLength = this.normalizeAnalysisText(`${title}\n${description}`).length;
    const prdLength = prdContent.length;
    let materialType: RequirementAnalysisMaterialType = 'standard_text';

    if (!prdContent) {
      materialType = 'empty_prd';
    } else if (prdLength <= SHORT_PRD_MAX_LENGTH) {
      materialType = 'short_text';
    } else if (prdLength >= LONG_MARKDOWN_MIN_LENGTH && this.isMarkdownLike(prdContent)) {
      materialType = 'long_markdown';
    }

    const shouldUseRemote = materialType === 'standard_text' || materialType === 'long_markdown';
    const definitionLength = this.normalizeAnalysisText(context.definitionContent).length;

    return {
      materialType,
      titleDescriptionLength,
      prdLength,
      shouldUseRemote,
      contextCompacted: materialType === 'long_markdown' ||
        prdLength > ANALYSIS_PRD_MAX_LENGTH ||
        definitionLength > ANALYSIS_DEFINITION_MAX_LENGTH,
    };
  }

  private buildAnalysisMeta(
    profile: AnalysisProfile,
    strategy: RequirementAnalysisStrategy,
    remoteAttempted: boolean,
    usedRemoteAi: boolean,
    startedAt: number
  ): RequirementAnalysisMeta {
    return {
      materialType: profile.materialType,
      strategy,
      titleDescriptionLength: profile.titleDescriptionLength,
      prdLength: profile.prdLength,
      remoteAttempted,
      usedRemoteAi,
      contextCompacted: profile.contextCompacted,
      durationMs: Date.now() - startedAt,
    };
  }

  private compactLongMarkdown(value: string, maxLength: number): string {
    const text = value.replace(/```[\s\S]*?```/g, '\n');
    const importantLinePattern = /(目标|用户|场景|页面|指标|约束|风险|周期|范围|入口|品牌|组件|验收|A\/B|AB|转化|点击|停留|GMV|CTR|UV|PV)/i;
    const selectedLines = text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && (/^#{1,6}\s+\S/.test(line) || importantLinePattern.test(line)));
    const selected = selectedLines.join('\n');

    if (selected.length >= Math.min(1000, maxLength * 0.35)) {
      return `${selected.slice(0, maxLength)}\n\n[长文档已按关键章节压缩]`;
    }

    const headLength = Math.floor(maxLength * 0.65);
    const tailLength = Math.floor(maxLength * 0.25);
    return `${text.slice(0, headLength)}\n\n...\n\n${text.slice(-tailLength)}\n\n[长文档已截取头尾]`;
  }

  private truncateContext(value?: string | null, maxLength = 12000, compactMarkdown = false): string {
    const text = String(value || '').trim();
    if (!text) return '';
    if (compactMarkdown && text.length > maxLength) {
      return this.compactLongMarkdown(text, maxLength);
    }
    return text.length > maxLength ? `${text.slice(0, maxLength)}\n\n[内容过长，已截断]` : text;
  }

  private formatRequirementContext(
    context?: RequirementAIContext,
    options: {
      definitionMaxLength?: number;
      prdMaxLength?: number;
      compactMarkdown?: boolean;
    } = {}
  ): string {
    if (!context) return '';

    const lines: string[] = [];
    if (context.definitionName) {
      lines.push(`需求定义名称：${context.definitionName}`);
    }

    const definitionContent = this.truncateContext(
      context.definitionContent,
      options.definitionMaxLength ?? 12000,
      options.compactMarkdown
    );
    if (definitionContent) {
      lines.push(`设计侧需求定义：\n${definitionContent}`);
    }

    const prdContent = this.truncateContext(
      context.prdContent,
      options.prdMaxLength ?? 12000,
      options.compactMarkdown
    );
    if (prdContent) {
      lines.push(`产品 PRD / 补充材料：\n${prdContent}`);
    }

    return lines.length ? `\n\n动态上下文：\n${lines.join('\n\n')}` : '';
  }

  private buildLocalAnalysis(
    title: string,
    description: string,
    existingClarification: Record<string, any>,
    checklistItems?: ChecklistItem[] | null,
    context: RequirementAIContext = {}
  ) {
    const checklist = this.resolveChecklist(checklistItems);
    const answers = existingClarification.answers || existingClarification || {};
    const hasInitialRequirement = Boolean(title.trim() || description.trim());
    const materialText = [
      title,
      description,
      context.prdContent,
    ].map((item) => this.normalizeAnalysisText(item)).filter(Boolean).join('\n');
    const analysis = checklist.map((item) => {
      const value = String(answers[item.id] || '').trim();
      let status = this.evaluateChecklistAnswer(item, value);
      if (value) {
        status = this.evaluateChecklistAnswer(item, value);
      } else if (item.id === 'one_liner' && hasInitialRequirement) {
        status = 'hit';
      } else if (CHECKLIST_SIGNAL_PATTERNS[item.id]?.test(materialText)) {
        status = 'partial';
      }
      return { ...item, status };
    });
    const incomplete = this.getIncompleteChecklistItems(analysis);
    const questionItems = incomplete
      .sort((a, b) => Number(b.required) - Number(a.required))
      .slice(0, 6);

    return {
      checklist: analysis,
      questions: questionItems.map((item, index) => ({
        id: `q${index + 1}`,
        checklistId: item.id,
        question: `【${item.name}】${item.description}`,
        options: item.example ? [item.example] : undefined,
      })),
      missingItems: incomplete,
    };
  }

  // 分析初始需求描述，对照 checklist 生成核对清单和追问问题
  async analyzeRequirement(
    title: string,
    description: string,
    existingClarification: Record<string, any> = {},
    context: RequirementAIContext = {}
  ): Promise<RequirementAnalysisResult> {
    const startedAt = Date.now();
    const checklistItems = context.checklistItems;
    const profile = this.classifyAnalysisInput(title, description, context);
    const fallback = (strategy: RequirementAnalysisStrategy, remoteAttempted: boolean): RequirementAnalysisResult => {
      return {
        ...this.buildLocalAnalysis(title, description, existingClarification, checklistItems, context),
        analysisMeta: this.buildAnalysisMeta(profile, strategy, remoteAttempted, false, startedAt),
      };
    };

    if (!profile.shouldUseRemote) {
      return fallback('fast_local', false);
    }

    const checklistText = this.formatChecklistPrompt(checklistItems);
    const contextText = this.formatRequirementContext(context, {
      definitionMaxLength: ANALYSIS_DEFINITION_MAX_LENGTH,
      prdMaxLength: ANALYSIS_PRD_MAX_LENGTH,
      compactMarkdown: profile.materialType === 'long_markdown',
    });

    const prompt = `请分析以下电商设计需求，对照检查清单评估信息完整度，并生成需要追问的问题。

需求标题：${title}
需求描述：${description}
${contextText}

检查清单：
${checklistText}

规则：
- 逐条对照检查清单，评估每项是 hit(已明确)/partial(部分缺失)/missing(完全缺失)
- 优先追问【必需】且 missing 的项
- 问题要具体，结合需求内容，避免泛泛而谈
- 如存在"设计侧需求定义"或"产品 PRD"，必须结合这些上下文判断缺失项，不要把定义中已明确的约束重复问一遍
- 提供参考选项帮助用户快速回答

请严格按以下JSON格式返回，不要输出任何其他内容：
{
  "checklist": [
    { "id": "one_liner", "name": "一句话需求", "status": "hit|partial|missing" },
    ...
  ],
  "questions": [
    {
      "id": "q1",
      "checklistId": "business_goal",
      "question": "追问问题文本",
      "options": ["选项1", "选项2"] // 如果有参考选项就提供，没有则省略
    },
    ...
  ]
}`;

    let content = '';
    try {
      content = await this.chatCompletion([
        { role: 'system', content: '你是电商设计需求分析师，擅长对照检查清单评估需求完整度并生成精准追问。请只输出JSON，不要任何额外解释。' },
        { role: 'user', content: prompt },
      ], {
        temperature: 0.3,
        maxTokens: 2000,
        timeoutMs: Math.min(config.ai.analyzeTimeoutMs, FAST_ANALYZE_TIMEOUT_MS),
      });
    } catch (e) {
      console.warn('AI analyzeRequirement unavailable, using local checklist fallback:', e);
      return fallback('remote_compact_fallback', true);
    }

    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[0] : content;
      const parsed = JSON.parse(jsonStr);
      const checklist = this.enrichChecklistAnalysis(
        parsed.checklist || [],
        this.getExistingStatusOverrides(existingClarification, checklistItems),
        checklistItems
      );
      return {
        checklist,
        questions: parsed.questions || [],
        missingItems: this.getIncompleteChecklistItems(checklist),
        analysisMeta: this.buildAnalysisMeta(profile, 'remote_compact', true, true, startedAt),
      };
    } catch (e) {
      console.error('AI analyzeRequirement parse error:', e, 'raw:', content);
      return fallback('remote_compact_fallback', true);
    }
  }

  // 基于所有回答生成设计分析报告
  async generateAnalysisReport(
    clarificationData: Record<string, any>,
    context: RequirementAIContext = {}
  ): Promise<string> {
    const contextText = this.formatRequirementContext(context);
    const prompt = `基于以下已澄清的需求信息，生成一份完整的设计分析报告（Markdown格式）：

${JSON.stringify(clarificationData, null, 2)}
${contextText}

报告必须包含以下11节：
1. 需求摘要
2. 业务目标
3. 用户场景
4. 关键设计问题
5. 页面信息架构建议
6. 外部竞品参考
7. 内部优质案例
8. 推荐组件与Token
9. 页面状态清单
10. 风险与待确认问题
11. AI生成设计稿Prompt

请用中文输出完整的Markdown报告。`;

    try {
      return await this.chatCompletion([
        { role: 'system', content: '你是资深电商设计分析师，擅长将模糊需求转化为可执行的设计分析报告。请用中文输出，每节简明扼要。' },
        { role: 'user', content: prompt },
      ], { maxTokens: 3000 });
    } catch (e) {
      console.warn('AI generateAnalysisReport unavailable, using local report fallback:', e);
      return this.buildFallbackAnalysisReport(clarificationData);
    }
  }

  private buildFallbackAnalysisReport(clarificationData: Record<string, any>): string {
    const answers = clarificationData.answers || {};
    const answerLines = Object.entries(answers).map(([key, value]) => `- ${key}: ${value}`);
    return [
      '# 设计需求分析报告',
      '',
      '> AI 服务暂不可用，以下为基于已填写信息生成的本地兜底报告。',
      '',
      '## 1. 需求摘要',
      '',
      answerLines.length ? answerLines.join('\n') : '当前需求信息仍较少，请继续补充业务目标、目标用户、核心场景和成功指标。',
      '',
      '## 2. 业务目标',
      '',
      answers.business_goal || '待补充。',
      '',
      '## 3. 用户场景',
      '',
      answers.core_scenario || '待补充。',
      '',
      '## 4. 关键设计问题',
      '',
      '- 明确核心页面和优先级。',
      '- 明确目标用户和关键使用场景。',
      '- 明确成功指标和验收方式。',
      '',
      '## 5. 页面信息架构建议',
      '',
      answers.core_pages || '待补充核心页面清单后生成。',
      '',
      '## 6. 外部竞品参考',
      '',
      '待生成全周期文档时匹配竞品库。',
      '',
      '## 7. 内部优质案例',
      '',
      '待生成全周期文档时匹配历史资产。',
      '',
      '## 8. 推荐组件与Token',
      '',
      '待生成全周期文档时匹配组件库。',
      '',
      '## 9. 页面状态清单',
      '',
      '建议至少覆盖默认、加载、空状态、异常、成功反馈。',
      '',
      '## 10. 风险与待确认问题',
      '',
      answers.risks || '待补充风险点、时间约束、品牌禁区和技术约束。',
      '',
      '## 11. AI生成设计稿Prompt',
      '',
      '请先补充业务目标、用户场景、页面范围和视觉约束后再生成设计稿 Prompt。',
    ].join('\n');
  }

  private getMockAnalysis() {
    return {
      checklist: [
        { id: 'one_liner', name: '一句话需求', status: 'hit' as const },
        { id: 'business_goal', name: '业务目标', status: 'partial' as const },
        { id: 'target_user', name: '目标用户', status: 'partial' as const },
        { id: 'core_scenario', name: '核心场景', status: 'partial' as const },
        { id: 'core_pages', name: '核心页面', status: 'missing' as const },
        { id: 'success_metric', name: '成功指标', status: 'missing' as const },
        { id: 'constraints', name: '约束条件', status: 'missing' as const },
        { id: 'risks', name: '风险点', status: 'missing' as const },
        { id: 'cycle_type', name: '周期与类型', status: 'missing' as const },
        { id: 'open_questions', name: '待澄清问题', status: 'missing' as const },
      ],
      questions: [
        { id: 'q1', checklistId: 'business_goal', question: '【业务目标】这个需求的主要商业目标是什么？', options: ['拉新', '转化', '复购', '提客单', '其他'] },
        { id: 'q2', checklistId: 'target_user', question: '【目标用户】请描述目标用户的身份和关键属性（如性别、城市、消费力等）' },
        { id: 'q3', checklistId: 'core_scenario', question: '【核心场景】用户从哪个入口进入？（如 push、banner、搜索）用户当时的诉求是什么？' },
        { id: 'q4', checklistId: 'core_pages', question: '【核心页面】请列出需要设计的页面清单，并说明各页面的主次关系' },
        { id: 'q5', checklistId: 'success_metric', question: '【成功指标】请提供 1-3 个可量化的指标和目标值' },
        { id: 'q6', checklistId: 'constraints', question: '【约束条件】是否有必须复用的组件、品牌禁区、A/B 测试或时间约束？' },
      ],
    };
  }
}

export const aiService = new AIService();
