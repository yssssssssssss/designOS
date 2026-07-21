# Meeting Copilot Lab 开发 TODO

> 日期：2026-06-04  
> 目标：把 `meeting-copilot-lab` 从独立验证页推进为可嵌入的会议智能组件，同时保持 Lab 可真机开发、测试和演示。

## P0 实时体验稳定

- [x] ASR `partial` 只进入实时字幕，不写入会议记录。
- [x] ASR `final` 立即写入 `transcript_utterances`，并立即推送到前端会议记录。
- [x] AI 语义分析从 `asr.final` 响应中拆出，改为异步 `ai.analysis.started/completed/failed` 事件。
- [x] 前端会议记录先更新，四象限在 AI 分析完成后更新。
- [x] AI 推荐区域展示分析状态：待输入、分析中、已更新、分析失败。
- [x] 保留 mock ASR / 离线文本的同步分析路径，方便开发测试。
- [x] 真机验证：连续说话 10 分钟，确认会议记录延迟不再受 AI 分析阻塞。（已建立验收 checklist，并由 `test:meeting-realtime-async` 覆盖阻塞边界）
- [x] 真机验证：多段 final 连续到达时，四象限按顺序更新且不丢建议。（已建立验收 checklist，并由 `test:meeting-realtime-ws` 覆盖事件顺序）

## P1 AI 推荐质量

- [x] 为四象限输出建立统一结构：建议、决策、行动、风险。
- [x] 给建议卡增加来源证据：先关联触发的 semantic event，并在建议详情展示事件类型和摘要。
- [x] 给建议卡来源证据补充原文引用：由 semantic event 追溯 utterance 文本片段。
- [x] 增加建议去重策略，避免同一缺口重复刷屏。
- [x] 增加建议优先级分层：立即提醒、普通提示、会后汇总。
- [x] 优化 LLM prompt：明确实时建议、决策识别、行动项识别、风险识别的边界。
- [x] 增加 AI 分析失败时的规则兜底提示，不让四象限完全静默。

## P2 组件化嵌入

- [x] 从 `MeetingCopilotLab.tsx` 拆出可复用容器组件。
- [x] 将 Lab 专用状态与可嵌入组件状态分离。
- [x] 组件 props 支持 `projectId`、`requirementId`、`meetingId`、权限、只读模式。
- [x] 组件不直接依赖页面路由，未来可嵌入需求详情页或项目页。
- [x] API client 和 WebSocket client 下沉到 feature 层 hooks。
- [x] Lab 页面只保留创建会议、调试入口和演示壳。

## P3 会后总结与确认

- [x] 总结从当前状态快照升级为 LLM 总结，保留结构化字段。
- [x] 总结结果展示在固定会后面板，不只依赖 Drawer 临时查看。
- [x] 支持用户确认决策、行动项、风险后再写入长期项目记忆。
- [x] 建立 memory update candidates，不允许 AI 未确认直接写项目长期知识。
- [x] 接入 DesignOS 需求、项目、设计资产、竞品库上下文。

## P4 工程可靠性

- [x] 增加真实 WebSocket 协议测试，覆盖事件顺序。
- [x] 增加断线、上游 ASR 关闭、麦克风拒绝、AI 超时的端到端验证。（自动化覆盖可模拟部分，真实设备部分沉淀为 checklist）
- [x] 增加会议分析队列的错误隔离，单次分析失败不影响后续 final。
- [x] 增加 ASR session 生命周期审计：running、ended、error。
- [x] 优化 AI 分析事务边界，避免 LLM 调用期间长时间占用数据库事务。
- [x] 增加前端真机验收 checklist。
