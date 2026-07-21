const toolLabels: Record<string, string> = {
  '$research.persona': '模拟用户',
  '$research.aesthetic': '美学量化',
  '$research.vision': '视觉评审',
  '$research.experience': '体验模型评估',
  '$memory.search': '查询记忆',
  '$memory.propose': '创建候选记忆',
  '$system.info': '系统配置',
  '$oxygen.search': 'Oxygen 商品/竞品搜索',
  '$oxygen.kb': 'Oxygen 知识库检索',
  '$oxygen.comments': 'Oxygen 评论/反馈查询',
  '$joyspace.search': 'JoySpace 文档搜索',
};

export function getToolDisplayName(command?: string | null, title?: string | null) {
  if (command && toolLabels[command]) return toolLabels[command];
  return title || command || '工具任务';
}

export function getToolTechnicalName(command?: string | null) {
  return command || '';
}
