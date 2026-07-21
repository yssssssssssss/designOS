// System meeting goal presets. These are read-only domain constants delivered via API.
// `presetKey` records which preset a goal was created from (for display/stats only);
// the goal itself always stores its own field snapshot, so editing a preset here never
// mutates meetings already created. See ADR-MEETING-02.

export type MeetingGoalPresetKey =
  | 'requirement_clarification'
  | 'design_review'
  | 'design_decision'
  | 'risk_schedule'
  | 'stage_retro';

export interface MeetingGoalPreset {
  key: MeetingGoalPresetKey;
  title: string;
  objective: string;
  expectedOutputs: string[];
  constraints: string[];
  openQuestions: string[];
  successCriteria: string[];
}

export const MEETING_GOAL_PRESETS: readonly MeetingGoalPreset[] = Object.freeze([
  {
    key: 'requirement_clarification',
    title: '需求澄清',
    objective: '对齐需求背景、目标用户与验收标准，明确设计边界与非目标。',
    expectedOutputs: ['澄清后的需求范围与非目标', '关键用户场景与约束清单', '待补充信息及其负责人'],
    constraints: ['以现有需求文档与真实数据为准', '不在会上直接敲定视觉方案'],
    openQuestions: ['需求的核心目标与成功指标是什么？', '有哪些明确不做的范围？'],
    successCriteria: ['形成一致的需求范围', '每个待确认项都有负责人'],
  },
  {
    key: 'design_review',
    title: '方案评审',
    objective: '评审设计方案是否满足需求目标、体验一致性与可实现性。',
    expectedOutputs: ['方案评审结论（通过/修改/重做）', '需修改项与负责人', '保留的风险与后续验证'],
    constraints: ['对照需求目标与设计规范评审', '每条结论需有明确理由'],
    openQuestions: ['方案是否覆盖核心场景？', '与现有设计系统是否一致？'],
    successCriteria: ['给出明确评审结论', '每个修改项可跟踪'],
  },
  {
    key: 'design_decision',
    title: '设计决策',
    objective: '在多个候选方向中收敛出明确的设计决策并记录依据。',
    expectedOutputs: ['确定的设计方向与理由', '被否决方案及原因', '决策负责人与生效范围'],
    constraints: ['决策需基于证据与目标而非个人偏好', '不推翻已确认的上位约束'],
    openQuestions: ['候选方向的取舍标准是什么？', '该决策会影响哪些已有结论？'],
    successCriteria: ['形成可追溯的决策记录', '相关方对决策达成一致'],
  },
  {
    key: 'risk_schedule',
    title: '风险排期',
    objective: '识别设计交付中的风险与依赖，对齐排期与责任归属。',
    expectedOutputs: ['风险清单与影响评估', '关键依赖与阻塞项', '里程碑与负责人排期'],
    constraints: ['排期以真实资源与依赖为准', '不承诺无依据的时间点'],
    openQuestions: ['当前最大的交付风险是什么？', '有哪些外部依赖尚未确认？'],
    successCriteria: ['每个风险有应对策略与负责人', '关键节点排期达成一致'],
  },
  {
    key: 'stage_retro',
    title: '阶段复盘',
    objective: '复盘阶段成果与问题，沉淀可复用结论与改进项。',
    expectedOutputs: ['阶段目标达成情况', '有效做法与问题清单', '改进行动项与负责人'],
    constraints: ['基于事实复盘，不追责个人', '改进项需可执行'],
    openQuestions: ['哪些结论可以复用到后续项目？', '哪些问题需要立即改进？'],
    successCriteria: ['形成可沉淀的复盘结论', '改进项有负责人与截止时间'],
  },
]);

const presetByKey = new Map<MeetingGoalPresetKey, MeetingGoalPreset>(
  MEETING_GOAL_PRESETS.map((preset) => [preset.key, preset])
);

export function isMeetingGoalPresetKey(key: string): key is MeetingGoalPresetKey {
  return presetByKey.has(key as MeetingGoalPresetKey);
}

export function getMeetingGoalPreset(key: string): MeetingGoalPreset | undefined {
  return presetByKey.get(key as MeetingGoalPresetKey);
}
