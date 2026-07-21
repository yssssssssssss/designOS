# HelloAgents 历史方案索引

已完成并落地的方案包归档。每条指向 `history/<月份>/<时间戳_slug>/`(含 why/how/task)。

## 2026-07

- [202607191137_meeting-decision-loop](2026-07/202607191137_meeting-decision-loop/) — 会议决策闭环。
  历史会议完整回放、五类固定预设 + 计划时间、候选结果编辑与确认投影、行动项执行闭环、
  跨会议关系演化(七语义确定性映射)、会前简报、项目注意事项与闭环指标。
  迁移 036;后端 `modules/meetings/`、`routes/designProjects.ts`;前端 `features/meeting-copilot/`、
  `pages/DesignProjectWorkspace.tsx`。状态:阶段一~五已实现并通过自动化回归;桌面双路 ASR 真机
  验收归属独立桌面专项。
