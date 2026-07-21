const pptxgen = require('pptxgenjs');
const path = require('path');

const pptx = new pptxgen();
pptx.layout = 'LAYOUT_WIDE';
pptx.author = 'DesignOS';
pptx.company = 'DesignOS';
pptx.subject = 'DesignOS AI Native Design Workspace Investor Deck';
pptx.title = 'DesignOS 投资人介绍';
pptx.lang = 'zh-CN';
pptx.theme = {
  headFontFace: 'Arial',
  bodyFontFace: 'Arial',
  lang: 'zh-CN',
};
pptx.defineLayout({ name: 'LAYOUT_WIDE', width: 13.333, height: 7.5 });

const C = {
  bg: 'F6F7F9',
  ink: '111827',
  muted: '667085',
  faint: '98A2B3',
  line: 'D7DCE5',
  panel: 'FFFFFF',
  black: '15171A',
  blue: '2563EB',
  violet: '5E5CE6',
  teal: '0F766E',
  amber: 'B45309',
  green: '16A34A',
  red: 'D92D20',
  softBlue: 'EAF1FF',
  softViolet: 'F0EFFF',
  softTeal: 'E8F5F2',
  softAmber: 'FFF4E5',
  softGreen: 'EAF7ED',
};

const W = 13.333;
const H = 7.5;
const marginX = 0.62;

function addBg(slide) {
  slide.background = { color: C.bg };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: W,
    h: H,
    fill: { color: C.bg },
    line: { color: C.bg },
  });
}

function title(slide, text, subtitle) {
  slide.addText(text, {
    x: marginX,
    y: 0.42,
    w: 8.8,
    h: 0.45,
    fontFace: 'Arial',
    fontSize: 23,
    bold: true,
    color: C.ink,
    margin: 0,
    breakLine: false,
    fit: 'shrink',
  });
  if (subtitle) {
    slide.addText(subtitle, {
      x: marginX,
      y: 0.92,
      w: 9.2,
      h: 0.32,
      fontSize: 10.5,
      color: C.muted,
      margin: 0,
      fit: 'shrink',
    });
  }
}

function footer(slide, page) {
  slide.addText('DesignOS | AI Native Design Workspace', {
    x: marginX,
    y: 7.08,
    w: 3.8,
    h: 0.18,
    fontSize: 7.5,
    color: C.faint,
    margin: 0,
  });
  slide.addText(String(page).padStart(2, '0'), {
    x: 12.15,
    y: 7.05,
    w: 0.55,
    h: 0.22,
    fontSize: 8,
    color: C.faint,
    align: 'right',
    margin: 0,
  });
}

function tag(slide, text, x, y, color, fill) {
  slide.addShape(pptx.ShapeType.roundRect, {
    x,
    y,
    w: Math.max(0.58, text.length * 0.13 + 0.32),
    h: 0.3,
    rectRadius: 0.06,
    fill: { color: fill || 'FFFFFF', transparency: 0 },
    line: { color: fill || color, transparency: 0 },
  });
  slide.addText(text, {
    x: x + 0.12,
    y: y + 0.065,
    w: Math.max(0.35, text.length * 0.13),
    h: 0.13,
    fontSize: 7.6,
    bold: true,
    color,
    margin: 0,
    fit: 'shrink',
  });
}

function panel(slide, x, y, w, h, opts = {}) {
  slide.addShape(pptx.ShapeType.roundRect, {
    x,
    y,
    w,
    h,
    rectRadius: opts.radius || 0.08,
    fill: { color: opts.fill || C.panel, transparency: opts.transparency || 0 },
    line: { color: opts.line || C.line, transparency: opts.lineTransparency || 0 },
  });
}

function bulletList(slide, items, x, y, w, color = C.ink, fontSize = 12.2, gap = 0.42) {
  items.forEach((item, idx) => {
    const yy = y + idx * gap;
    slide.addShape(pptx.ShapeType.ellipse, {
      x,
      y: yy + 0.09,
      w: 0.07,
      h: 0.07,
      fill: { color: item.color || C.violet },
      line: { color: item.color || C.violet },
    });
    slide.addText(item.text || item, {
      x: x + 0.18,
      y: yy,
      w,
      h: 0.3,
      fontSize,
      color: item.textColor || color,
      margin: 0,
      fit: 'shrink',
    });
  });
}

function metricCard(slide, x, y, w, h, label, value, desc, color, fill) {
  panel(slide, x, y, w, h, { fill, line: fill });
  slide.addText(label, {
    x: x + 0.24,
    y: y + 0.2,
    w: w - 0.48,
    h: 0.22,
    fontSize: 8.2,
    color: C.muted,
    bold: true,
    margin: 0,
  });
  slide.addText(value, {
    x: x + 0.24,
    y: y + 0.55,
    w: w - 0.48,
    h: 0.38,
    fontSize: 20,
    bold: true,
    color,
    margin: 0,
    fit: 'shrink',
  });
  slide.addText(desc, {
    x: x + 0.24,
    y: y + 1.02,
    w: w - 0.48,
    h: 0.38,
    fontSize: 8.8,
    color: C.muted,
    margin: 0,
    fit: 'shrink',
  });
}

function addCover() {
  const slide = pptx.addSlide();
  slide.background = { color: C.black };
  slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: W, h: H, fill: { color: C.black }, line: { color: C.black } });
  slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.12, h: H, fill: { color: C.violet }, line: { color: C.violet } });
  tag(slide, 'AI Native', 0.82, 0.75, 'C8C6FF', '27243F');
  tag(slide, 'Design Workflow', 1.98, 0.75, '8FE3D2', '173A36');
  slide.addText('DesignOS', {
    x: 0.78,
    y: 1.55,
    w: 7.2,
    h: 0.82,
    fontSize: 46,
    bold: true,
    color: 'FFFFFF',
    margin: 0,
  });
  slide.addText('面向设计全周期的 AI Native 工作台', {
    x: 0.84,
    y: 2.5,
    w: 8.1,
    h: 0.42,
    fontSize: 21,
    color: 'F5F5F7',
    margin: 0,
  });
  slide.addText('把需求、会议、群聊、竞品、资产、人员关系和团队经验统一沉淀为项目记忆，让 AI 从单次问答工具变成设计流程中的长期协作者。', {
    x: 0.86,
    y: 3.28,
    w: 6.9,
    h: 0.78,
    fontSize: 14.2,
    color: 'C7C7CC',
    breakLine: false,
    fit: 'shrink',
    margin: 0,
  });
  panel(slide, 8.62, 1.15, 3.58, 4.82, { fill: '202124', line: '3B3D42' });
  slide.addText('投资人沟通结构', { x: 8.98, y: 1.52, w: 2.8, h: 0.28, fontSize: 14, bold: true, color: 'FFFFFF', margin: 0 });
  bulletList(slide, [
    { text: '行业痛点与机会', color: C.violet, textColor: 'E5E7EB' },
    { text: '产品定位与核心能力', color: C.teal, textColor: 'E5E7EB' },
    { text: 'AI Native 技术壁垒', color: C.amber, textColor: 'E5E7EB' },
    { text: '团队与企业价值', color: C.green, textColor: 'E5E7EB' },
    { text: '演示路径与未来路线图', color: C.blue, textColor: 'E5E7EB' },
  ], 9.02, 2.12, 2.55, 'E5E7EB', 11.3, 0.52);
  slide.addText('2026.06', { x: 0.86, y: 6.68, w: 1.4, h: 0.2, fontSize: 9.5, color: '8E8E93', margin: 0 });
}

function addProblem(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '01 设计团队不缺工具，缺少能理解完整过程的智能系统', '先从行业痛点切入，不从功能清单切入。');
  const cards = [
    ['信息分散', '需求、会议、群聊、文档、竞品资料散落在不同系统，项目背景难以完整复原。', C.violet, C.softViolet],
    ['决策不可追溯', '很多关键判断发生在会议和群聊中，项目结束后只剩结果，看不到形成过程。', C.teal, C.softTeal],
    ['经验难复用', '团队经验依赖个人记忆，新人、跨项目协作和后续项目很难复用历史方法。', C.amber, C.softAmber],
    ['AI 停留在单点', '现有 AI 多是一次性问答或生成工具，无法持续理解项目上下文和团队行为。', C.blue, C.softBlue],
  ];
  cards.forEach((c, i) => {
    const x = marginX + (i % 2) * 6.15;
    const y = 1.66 + Math.floor(i / 2) * 2.15;
    panel(slide, x, y, 5.66, 1.54, { fill: c[3], line: c[3] });
    slide.addText(c[0], { x: x + 0.28, y: y + 0.22, w: 2.2, h: 0.28, fontSize: 15, bold: true, color: c[2], margin: 0 });
    slide.addText(c[1], { x: x + 0.28, y: y + 0.68, w: 4.9, h: 0.45, fontSize: 10.6, color: C.ink, margin: 0, fit: 'shrink' });
  });
  panel(slide, 1.05, 6.0, 11.2, 0.52, { fill: C.black, line: C.black });
  slide.addText('核心判断：下一代设计工具的竞争力，不是单个 AI 生成功能，而是能否持续理解项目、团队和决策过程。', {
    x: 1.32,
    y: 6.15,
    w: 10.65,
    h: 0.18,
    fontSize: 11,
    bold: true,
    color: 'FFFFFF',
    margin: 0,
  });
  footer(slide, page);
}

function addPositioning(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '02 DesignOS 的定位：项目上下文中心 + AI 工作台', '它不是普通项目管理，也不是套壳 Chat，而是设计流程的智能操作层。');
  panel(slide, 0.76, 1.45, 11.8, 4.86, { fill: 'FFFFFF', line: C.line });
  slide.addText('DesignOS', { x: 1.1, y: 2.08, w: 2.25, h: 0.46, fontSize: 25, bold: true, color: C.ink, margin: 0 });
  slide.addText('AI Native Design Workspace', { x: 1.12, y: 2.72, w: 2.8, h: 0.28, fontSize: 10.8, color: C.muted, margin: 0 });
  const nodes = [
    ['需求', 4.25, 1.78, C.violet, C.softViolet],
    ['会议', 6.15, 1.78, C.teal, C.softTeal],
    ['群聊', 8.05, 1.78, C.amber, C.softAmber],
    ['竞品', 4.25, 3.1, C.blue, C.softBlue],
    ['资产', 6.15, 3.1, C.green, C.softGreen],
    ['角色关系', 8.05, 3.1, C.red, 'FEECEC'],
    ['工具结果', 5.2, 4.42, C.violet, C.softViolet],
    ['团队经验', 7.1, 4.42, C.teal, C.softTeal],
  ];
  nodes.forEach(([label, x, y, color, fill]) => {
    panel(slide, x, y, 1.48, 0.72, { fill, line: fill });
    slide.addText(label, { x: x + 0.18, y: y + 0.24, w: 1.1, h: 0.18, fontSize: 11, bold: true, color, align: 'center', margin: 0 });
    slide.addShape(pptx.ShapeType.line, { x: 3.45, y: 2.85, w: x - 3.5, h: y - 2.5, line: { color: C.line, width: 1 } });
  });
  slide.addShape(pptx.ShapeType.roundRect, { x: 1.04, y: 3.28, w: 2.7, h: 1.38, rectRadius: 0.06, fill: { color: C.black }, line: { color: C.black } });
  slide.addText('项目记忆', { x: 1.32, y: 3.58, w: 2.1, h: 0.26, fontSize: 15, bold: true, color: 'FFFFFF', align: 'center', margin: 0 });
  slide.addText('所有工具和资料都回流到项目上下文', { x: 1.25, y: 4.04, w: 2.25, h: 0.2, fontSize: 8.5, color: 'D1D5DB', align: 'center', margin: 0 });
  footer(slide, page);
}

function addLifecycle(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '03 第一条主线：覆盖设计前、设计中、设计后的完整周期', '按投资人最容易理解的业务流程讲产品能力。');
  const cols = [
    ['设计前', '更快形成设计判断', ['业务需求分析', '用户分析 / 竞品分析', '历史案例检索', '设计策略推荐', '原型方向生成'], C.violet, C.softViolet],
    ['设计中', '减少沟通损耗和返工', ['需求管理', '会议 / 群聊沉淀', '项目过程时间线', '阶段目标校准', '风险与行动项提取'], C.teal, C.softTeal],
    ['设计后', '沉淀方法和组织经验', ['设计规范审核', '模拟 AB 测试', '舆情监控', '数据回收', '复盘总结 / 团队记忆'], C.amber, C.softAmber],
  ];
  cols.forEach((col, i) => {
    const x = 0.78 + i * 4.15;
    panel(slide, x, 1.55, 3.68, 4.8, { fill: col[4], line: col[4] });
    slide.addText(col[0], { x: x + 0.3, y: 1.9, w: 1.35, h: 0.32, fontSize: 18, bold: true, color: col[3], margin: 0 });
    slide.addText(col[1], { x: x + 0.3, y: 2.34, w: 2.5, h: 0.22, fontSize: 9.5, bold: true, color: C.muted, margin: 0 });
    bulletList(slide, col[2].map(text => ({ text, color: col[3] })), x + 0.32, 2.95, 2.85, C.ink, 10.2, 0.43);
  });
  slide.addShape(pptx.ShapeType.line, { x: 1.16, y: 6.62, w: 10.95, h: 0, line: { color: C.line, width: 1.5, beginArrowType: 'none', endArrowType: 'triangle' } });
  slide.addText('信息收集', { x: 1.0, y: 6.8, w: 1.0, h: 0.16, fontSize: 8.2, color: C.faint, margin: 0 });
  slide.addText('协作执行', { x: 6.0, y: 6.8, w: 1.0, h: 0.16, fontSize: 8.2, color: C.faint, align: 'center', margin: 0 });
  slide.addText('经验复用', { x: 11.0, y: 6.8, w: 1.0, h: 0.16, fontSize: 8.2, color: C.faint, align: 'right', margin: 0 });
  footer(slide, page);
}

function addMemory(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '04 第二条主线：从工具升级为多层记忆系统', '传统工具记录文件和任务，DesignOS 记录过程、决策和经验。');
  const layers = [
    ['个人记忆', '用户在不同项目中的经验、偏好、工作习惯；分为短期、中期、长期。', C.violet, C.softViolet],
    ['项目记忆', '由项目中被确认的重要需求、会议、资料、决策和结论组成。', C.teal, C.softTeal],
    ['团队记忆', '跨项目沉淀的团队方法、风险模式、设计经验和可复用策略。', C.amber, C.softAmber],
  ];
  layers.forEach((l, i) => {
    const y = 1.55 + i * 1.35;
    panel(slide, 0.9 + i * 0.45, y, 8.8 - i * 0.9, 0.92, { fill: l[3], line: l[3] });
    slide.addText(l[0], { x: 1.24 + i * 0.45, y: y + 0.22, w: 1.25, h: 0.22, fontSize: 13.5, bold: true, color: l[2], margin: 0 });
    slide.addText(l[1], { x: 2.76 + i * 0.45, y: y + 0.22, w: 5.4 - i * 0.75, h: 0.32, fontSize: 9.7, color: C.ink, margin: 0, fit: 'shrink' });
  });
  panel(slide, 9.28, 1.54, 3.15, 4.48, { fill: C.black, line: C.black });
  slide.addText('记忆治理机制', { x: 9.6, y: 1.92, w: 2.3, h: 0.24, fontSize: 14, bold: true, color: 'FFFFFF', margin: 0 });
  bulletList(slide, [
    { text: 'AI 输出不直接成为组织知识', color: C.violet, textColor: 'E5E7EB' },
    { text: '用户确认后才进入项目 / 团队记忆', color: C.teal, textColor: 'E5E7EB' },
    { text: '沉淀过程可追溯、可审核、可复用', color: C.amber, textColor: 'E5E7EB' },
    { text: '避免错误信息污染长期知识库', color: C.green, textColor: 'E5E7EB' },
  ], 9.6, 2.62, 2.28, 'E5E7EB', 9.5, 0.5);
  footer(slide, page);
}

function addWarRoom(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '05 第三条主线：Chat 不是产品本体，而是统一工作入口', '用户主动调用工具，工具结果回流项目上下文，再由用户确认是否进入记忆。');
  panel(slide, 0.74, 1.45, 7.0, 4.85, { fill: C.panel, line: C.line });
  slide.addText('项目 AI 作战室', { x: 1.05, y: 1.78, w: 2.2, h: 0.28, fontSize: 16, bold: true, color: C.ink, margin: 0 });
  const chatItems = [
    ['查询项目历史', C.violet],
    ['查询个人 / 项目 / 团队记忆', C.teal],
    ['调用竞品、用研、会议、资产等工具', C.blue],
    ['对工具结果追问、修改、确认', C.amber],
  ];
  chatItems.forEach((it, i) => {
    const y = 2.3 + i * 0.68;
    panel(slide, 1.08, y, 5.9, 0.44, { fill: i % 2 ? 'F8FAFC' : 'F1F5F9', line: 'EEF2F7' });
    slide.addText(it[0], { x: 1.34, y: y + 0.13, w: 4.8, h: 0.13, fontSize: 10.5, color: C.ink, margin: 0 });
    slide.addShape(pptx.ShapeType.ellipse, { x: 6.54, y: y + 0.14, w: 0.12, h: 0.12, fill: { color: it[1] }, line: { color: it[1] } });
  });
  panel(slide, 8.18, 1.45, 4.34, 2.05, { fill: C.softBlue, line: C.softBlue });
  slide.addText('独立 Web 工具', { x: 8.48, y: 1.82, w: 1.7, h: 0.22, fontSize: 13, bold: true, color: C.blue, margin: 0 });
  slide.addText('已有成熟界面和流程，通过弹窗或嵌入方式接入；执行结果保存为个人记忆候选。', { x: 8.48, y: 2.25, w: 3.3, h: 0.45, fontSize: 9.5, color: C.ink, margin: 0, fit: 'shrink' });
  panel(slide, 8.18, 4.0, 4.34, 2.05, { fill: C.softViolet, line: C.softViolet });
  slide.addText('Skill 工具', { x: 8.48, y: 4.36, w: 1.7, h: 0.22, fontSize: 13, bold: true, color: C.violet, margin: 0 });
  slide.addText('没有独立界面的 AI 能力，通过显式命令调用，例如记忆查询、Brief 生成、资料补充。', { x: 8.48, y: 4.78, w: 3.3, h: 0.45, fontSize: 9.5, color: C.ink, margin: 0, fit: 'shrink' });
  footer(slide, page);
}

function addMeeting(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '06 非结构化信息智能化：会议和群聊变成可用资产', '会议与群聊不是简单存档，而是提取决策、行动、风险和需求变化。');
  const flow = [
    ['语音 / 群聊', '原始沟通内容', C.violet],
    ['转写 / 解析', '形成可追溯文本', C.teal],
    ['语义提取', '决策、行动、风险', C.amber],
    ['项目回流', '进入项目过程和候选记忆', C.blue],
  ];
  flow.forEach((f, i) => {
    const x = 0.85 + i * 3.08;
    panel(slide, x, 1.72, 2.45, 1.25, { fill: i % 2 ? C.softTeal : C.softViolet, line: i % 2 ? C.softTeal : C.softViolet });
    slide.addText(f[0], { x: x + 0.22, y: 2.03, w: 1.95, h: 0.22, fontSize: 13.5, bold: true, color: f[2], align: 'center', margin: 0 });
    slide.addText(f[1], { x: x + 0.22, y: 2.44, w: 1.95, h: 0.18, fontSize: 8.5, color: C.muted, align: 'center', margin: 0 });
    if (i < flow.length - 1) {
      slide.addShape(pptx.ShapeType.line, { x: x + 2.48, y: 2.34, w: 0.55, h: 0, line: { color: C.line, width: 1.5, endArrowType: 'triangle' } });
    }
  });
  const quads = [
    ['建议', '实时辅助参会者做判断', C.violet, C.softViolet],
    ['决策', '捕捉已经形成的共识', C.teal, C.softTeal],
    ['行动', '谁在什么时候做什么', C.blue, C.softBlue],
    ['风险', '识别冲突、延迟和不确定性', C.amber, C.softAmber],
  ];
  quads.forEach((q, i) => {
    const x = 2.1 + (i % 2) * 4.65;
    const y = 4.05 + Math.floor(i / 2) * 1.05;
    panel(slide, x, y, 4.1, 0.76, { fill: q[3], line: q[3] });
    slide.addText(q[0], { x: x + 0.2, y: y + 0.2, w: 0.68, h: 0.18, fontSize: 11.5, bold: true, color: q[2], margin: 0 });
    slide.addText(q[1], { x: x + 1.0, y: y + 0.2, w: 2.65, h: 0.18, fontSize: 9.4, color: C.ink, margin: 0 });
  });
  footer(slide, page);
}

function addGraph(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '07 关系图谱：理解项目中的人，而不只是管理任务', '需求方 / 设计师等角色画像来自长期行为、群聊、会议、总结和项目记录。');
  panel(slide, 0.82, 1.55, 5.85, 4.8, { fill: 'F8FAFC', line: C.line });
  slide.addShape(pptx.ShapeType.ellipse, { x: 3.05, y: 3.08, w: 1.28, h: 1.28, fill: { color: C.black }, line: { color: C.black } });
  slide.addText('项目', { x: 3.35, y: 3.55, w: 0.7, h: 0.16, fontSize: 10, bold: true, color: 'FFFFFF', align: 'center', margin: 0 });
  const people = [
    ['需求方', 1.15, 2.0, C.violet],
    ['设计师', 5.1, 2.16, C.teal],
    ['会议', 1.55, 5.05, C.amber],
    ['群聊', 4.95, 5.0, C.blue],
  ];
  people.forEach(p => {
    slide.addShape(pptx.ShapeType.line, { x: 3.7, y: 3.72, w: p[1] - 3.2, h: p[2] - 3.4, line: { color: C.line, width: 1.2 } });
    slide.addShape(pptx.ShapeType.ellipse, { x: p[1], y: p[2], w: 0.9, h: 0.9, fill: { color: p[3] }, line: { color: p[3] } });
    slide.addText(p[0], { x: p[1] + 0.08, y: p[2] + 0.34, w: 0.74, h: 0.12, fontSize: 8.8, bold: true, color: 'FFFFFF', align: 'center', margin: 0 });
  });
  panel(slide, 7.15, 1.55, 5.35, 4.8, { fill: C.panel, line: C.line });
  slide.addText('可沉淀的角色画像', { x: 7.48, y: 1.95, w: 2.1, h: 0.26, fontSize: 15, bold: true, color: C.ink, margin: 0 });
  bulletList(slide, [
    { text: '是否容易超过任务时间', color: C.violet },
    { text: '是否反复修改最初计划', color: C.teal },
    { text: '下决策时的习惯偏好', color: C.amber },
    { text: '常负责项目的特征', color: C.blue },
    { text: '与其他项目成员的协作关系', color: C.green },
  ], 7.52, 2.65, 3.85, C.ink, 10.4, 0.48);
  footer(slide, page);
}

function addArchitecture(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '08 技术壁垒：四层 AI Native 架构', '技术讲法不堆模型名，重点讲系统能力和可扩展边界。');
  const layers = [
    ['项目上下文层', '需求、会议、群聊、竞品、资产、任务、人员关系统一绑定项目', C.violet, C.softViolet],
    ['多层记忆系统', '个人 / 项目 / 团队记忆，短中长期记忆，确认后沉淀', C.teal, C.softTeal],
    ['工具编排层', '独立 Web 工具 + Skill 工具，执行结果回流项目上下文', C.blue, C.softBlue],
    ['语义分析层', '从非结构化内容中提取决策、行动、风险、变化和角色偏好', C.amber, C.softAmber],
  ];
  layers.forEach((l, i) => {
    const y = 1.52 + i * 1.13;
    panel(slide, 1.0, y, 11.2, 0.82, { fill: l[3], line: l[3] });
    slide.addText(l[0], { x: 1.34, y: y + 0.24, w: 1.7, h: 0.18, fontSize: 12.8, bold: true, color: l[2], margin: 0 });
    slide.addText(l[1], { x: 3.32, y: y + 0.24, w: 7.7, h: 0.18, fontSize: 9.8, color: C.ink, margin: 0, fit: 'shrink' });
  });
  panel(slide, 2.0, 6.22, 9.35, 0.5, { fill: C.black, line: C.black });
  slide.addText('壁垒来自长期积累的数据闭环：项目过程数据 + 设计决策数据 + 团队协作行为数据 + 工具结果回流。', {
    x: 2.28,
    y: 6.37,
    w: 8.78,
    h: 0.16,
    fontSize: 9.6,
    bold: true,
    color: 'FFFFFF',
    align: 'center',
    margin: 0,
  });
  footer(slide, page);
}

function addValue(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '09 商业价值：从个人效率到组织智能', '短期提升效率，中期降低协作损耗，长期沉淀企业设计智能。');
  metricCard(slide, 0.9, 1.62, 3.55, 3.85, '个人设计师', '效率提升', '减少找资料、整理会议、理解背景、反复解释需求的时间。', C.violet, C.softViolet);
  metricCard(slide, 4.9, 1.62, 3.55, 3.85, '设计团队', '协作提质', '让需求变化、决策依据、会议结论和风险点可追溯。', C.teal, C.softTeal);
  metricCard(slide, 8.9, 1.62, 3.55, 3.85, '企业组织', '知识资产', '长期积累项目经验、人员画像、团队方法论和可复用策略。', C.amber, C.softAmber);
  panel(slide, 1.55, 6.12, 10.18, 0.5, { fill: C.black, line: C.black });
  slide.addText('DesignOS 的长期价值不是“更快完成某个任务”，而是让团队越用越聪明。', {
    x: 1.82,
    y: 6.27,
    w: 9.62,
    h: 0.16,
    fontSize: 10.4,
    bold: true,
    color: 'FFFFFF',
    align: 'center',
    margin: 0,
  });
  footer(slide, page);
}

function addDemo(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '10 建议 Demo 路径：按完整工作流演示，而不是逐页介绍', '让投资人看到系统如何贯穿一个项目，而不是看到一组孤立功能。');
  const steps = [
    '进入首页：展示项目级 AI 工作台',
    '新建项目：说明项目是上下文容器',
    '进入项目 AI 作战室：展示 Chat + 工具入口',
    '打开会议能力：展示转写、总结、建议、决策、行动、风险',
    '查看项目过程：说明关键事件被自动记录',
    '查看记忆系统：解释个人 / 项目 / 团队记忆确认机制',
    '打开关系图谱：展示角色画像和协作关系',
    '打开竞品 / 资产 / 需求工具：说明平台可扩展',
  ];
  steps.forEach((s, i) => {
    const x = i < 4 ? 0.95 : 7.0;
    const y = 1.5 + (i % 4) * 1.18;
    slide.addShape(pptx.ShapeType.ellipse, { x, y, w: 0.42, h: 0.42, fill: { color: i < 4 ? C.violet : C.teal }, line: { color: i < 4 ? C.violet : C.teal } });
    slide.addText(String(i + 1), { x: x + 0.13, y: y + 0.13, w: 0.15, h: 0.08, fontSize: 8, bold: true, color: 'FFFFFF', margin: 0 });
    slide.addText(s, { x: x + 0.62, y: y + 0.09, w: 4.85, h: 0.2, fontSize: 10.7, color: C.ink, margin: 0, fit: 'shrink' });
    if (i % 4 !== 3) {
      slide.addShape(pptx.ShapeType.line, { x: x + 0.21, y: y + 0.45, w: 0, h: 0.58, line: { color: C.line, width: 1 } });
    }
  });
  footer(slide, page);
}

function addRoadmap(page) {
  const slide = pptx.addSlide();
  addBg(slide);
  title(slide, '11 路线图：从工作台到设计组织智能操作系统', '未来扩展围绕数据闭环、工具生态和团队智能。');
  const phases = [
    ['近期', '跑通项目工作台闭环', ['项目 AI 作战室', '会议与群聊回流', '工具入口与结果沉淀', '记忆候选确认'], C.violet, C.softViolet],
    ['中期', '建立团队知识资产', ['多层记忆治理', '角色画像自动更新', '历史案例和竞品知识库', '设计规范审核'], C.teal, C.softTeal],
    ['长期', '成为设计智能操作系统', ['跨项目策略推荐', '组织级风险预测', '工具生态开放接入', '数据驱动设计复盘'], C.amber, C.softAmber],
  ];
  phases.forEach((p, i) => {
    const x = 0.82 + i * 4.16;
    panel(slide, x, 1.65, 3.62, 4.72, { fill: p[4], line: p[4] });
    slide.addText(p[0], { x: x + 0.3, y: 2.0, w: 0.8, h: 0.22, fontSize: 13, bold: true, color: p[3], margin: 0 });
    slide.addText(p[1], { x: x + 0.3, y: 2.42, w: 2.5, h: 0.22, fontSize: 12.5, bold: true, color: C.ink, margin: 0 });
    bulletList(slide, p[2].map(text => ({ text, color: p[3] })), x + 0.32, 3.12, 2.75, C.ink, 9.6, 0.43);
  });
  footer(slide, page);
}

function addClosing(page) {
  const slide = pptx.addSlide();
  slide.background = { color: C.black };
  slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: W, h: H, fill: { color: C.black }, line: { color: C.black } });
  slide.addText('最终判断', { x: 0.88, y: 0.92, w: 1.7, h: 0.25, fontSize: 14, bold: true, color: 'C8C6FF', margin: 0 });
  slide.addText('下一代设计工具，不是更强的单点工具，而是能够持续理解项目、团队和决策过程的 AI Native 工作台。', {
    x: 0.86,
    y: 1.58,
    w: 9.3,
    h: 1.12,
    fontSize: 30,
    bold: true,
    color: 'FFFFFF',
    margin: 0,
    fit: 'shrink',
  });
  slide.addText('DesignOS 用项目上下文、多层记忆、工具编排和语义分析，把设计过程中的分散信息转化为可追溯、可复用、可增长的组织智能。', {
    x: 0.9,
    y: 3.32,
    w: 8.3,
    h: 0.68,
    fontSize: 14.5,
    color: 'D1D5DB',
    margin: 0,
    fit: 'shrink',
  });
  const labels = ['项目上下文', '多层记忆', '工具编排', '团队智能'];
  labels.forEach((label, i) => tag(slide, label, 0.92 + i * 1.42, 4.62, ['C8C6FF', '8FE3D2', '93C5FD', 'FCD34D'][i], ['27243F', '173A36', '172554', '3F2F12'][i]));
  slide.addText('DesignOS | AI Native Design Workspace', { x: 0.92, y: 6.72, w: 3.4, h: 0.18, fontSize: 8.5, color: '8E8E93', margin: 0 });
  slide.addText(String(page).padStart(2, '0'), { x: 12.15, y: 6.72, w: 0.55, h: 0.2, fontSize: 8, color: '8E8E93', align: 'right', margin: 0 });
}

addCover();
addProblem(2);
addPositioning(3);
addLifecycle(4);
addMemory(5);
addWarRoom(6);
addMeeting(7);
addGraph(8);
addArchitecture(9);
addValue(10);
addDemo(11);
addRoadmap(12);
addClosing(13);

const out = path.resolve(__dirname, '../doc/DesignOS_AI_Native_Investor_Deck_2026-06-22.pptx');
pptx.writeFile({ fileName: out });
