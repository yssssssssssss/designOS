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
  private parseChecklistMarkdown(content: string): ChecklistItem[] {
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
    const requestOptions = options?.timeoutMs ? { timeout: options.timeoutMs } : undefined;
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
  formatChecklistPrompt(): string {
    const lines = this.checklist.map((item, idx) => {
      const reqMark = item.required ? '【必需】' : '【建议】';
      return `${idx + 1}. ${item.name}(${item.id}) ${reqMark} - ${item.description}\n   示例：${item.example}`;
    });
    return lines.join('\n\n');
  }

  // 将用户已有澄清数据与 checklist 对比，找出缺失项
  evaluateChecklist(clarificationData: Record<string, any>): {
    missing: ChecklistItem[];
    partial: ChecklistItem[];
    hit: ChecklistItem[];
  } {
    const answers = clarificationData.answers || clarificationData || {};
    const missing: ChecklistItem[] = [];
    const partial: ChecklistItem[] = [];
    const hit: ChecklistItem[] = [];

    for (const item of this.checklist) {
      const val = answers[item.id];
      const strVal = val ? String(val).trim() : '';
      if (!strVal) {
        missing.push(item);
      } else if (strVal.length < 5 || strVal.includes('待定') || strVal.includes('待定') || strVal.includes('TBD')) {
        partial.push(item);
      } else {
        hit.push(item);
      }
    }

    return { missing, partial, hit };
  }

  // 分析初始需求描述，对照 checklist 生成核对清单和追问问题
  async analyzeRequirement(
    title: string,
    description: string,
    existingClarification: Record<string, any> = {}
  ): Promise<{
    checklist: Array<{ id: string; name: string; status: 'hit' | 'partial' | 'missing' }>;
    questions: Array<{
      id: string;
      checklistId: string;
      question: string;
      options?: string[];
    }>;
    missingItems: ChecklistItem[];
  }> {
    const fallback = () => {
      const mock = this.getMockAnalysis();
      const evalResult = this.evaluateChecklist(existingClarification);
      return {
        ...mock,
        missingItems: evalResult.missing,
      };
    };
    const checklistText = this.formatChecklistPrompt();

    const prompt = `请分析以下电商设计需求，对照检查清单评估信息完整度，并生成需要追问的问题。

需求标题：${title}
需求描述：${description}

检查清单：
${checklistText}

规则：
- 逐条对照检查清单，评估每项是 hit(已明确)/partial(部分缺失)/missing(完全缺失)
- 优先追问【必需】且 missing 的项
- 问题要具体，结合需求内容，避免泛泛而谈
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
      ], { temperature: 0.3, maxTokens: 2000, timeoutMs: config.ai.analyzeTimeoutMs });
    } catch (e) {
      console.warn('AI analyzeRequirement unavailable, using local checklist fallback:', e);
      return fallback();
    }

    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? jsonMatch[0] : content;
      const parsed = JSON.parse(jsonStr);
      const evalResult = this.evaluateChecklist(existingClarification);
      return {
        checklist: parsed.checklist || [],
        questions: parsed.questions || [],
        missingItems: evalResult.missing,
      };
    } catch (e) {
      console.error('AI analyzeRequirement parse error:', e, 'raw:', content);
      return fallback();
    }
  }

  // 基于所有回答生成设计分析报告
  async generateAnalysisReport(clarificationData: Record<string, any>): Promise<string> {
    const prompt = `基于以下已澄清的需求信息，生成一份完整的设计分析报告（Markdown格式）：

${JSON.stringify(clarificationData, null, 2)}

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

    return this.chatCompletion([
      { role: 'system', content: '你是资深电商设计分析师，擅长将模糊需求转化为可执行的设计分析报告。请用中文输出，每节简明扼要。' },
      { role: 'user', content: prompt },
    ], { maxTokens: 3000 });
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
