# Meeting Copilot Lab 真机验收 Checklist

> 目标：把无法由自动化脚本代替的麦克风、浏览器权限、真实 ASR 上游链路，沉淀为可重复验收流程。自动化测试负责协议和数据边界，真机验收负责真实设备体验。

## 前置条件

- 后端 `.env` 已配置真实 ASR：
  - `ASR_PROVIDER=qwen`
  - `ASR_MODEL=qwen3-asr-flash-realtime`
  - `ASR_BASE_WS_URL=wss://dashscope.aliyuncs.com/api-ws/v1/realtime`
  - `ASR_API_KEY=...`
  - `ASR_SAMPLE_RATE=16000`
  - `ASR_AUDIO_FORMAT=pcm16`
- 后端、前端均已启动。
- 浏览器访问 `http://localhost:3000/meeting-copilot-lab`。
- 浏览器与系统都允许当前浏览器使用麦克风。

## P0 实时体验

- [ ] 连续说话 10 分钟，实时字幕持续滚动，页面不卡死。
- [ ] 连续说话 10 分钟，`会议记录` 在 ASR final 到达后持续新增，不等待 AI 推荐完成。
- [ ] 多段 final 连续到达时，`会议记录` 条数与实际 final 段数一致。
- [ ] 多段 final 连续到达时，`AI 推荐` 状态按 `分析中 -> 已更新` 变化，不丢失已有建议。
- [ ] 说话停顿后重新说话，实时字幕能开始新行，不污染会议记录。

## P1 AI 推荐

- [ ] 四象限固定高度保持在首屏内；单个象限内容过多时只在象限内滚动。
- [ ] 新建议出现在对应象限最上方。
- [ ] 建议详情能看到触发来源。
- [ ] 有 semantic event 证据时，建议详情能看到原文引用。
- [ ] 点击建议的 `接受` 后，建议状态变为 `accepted`。
- [ ] 点击建议的 `拒绝` 后，建议状态变为 `dismissed`。

## P3 会后总结与记忆

- [ ] 点击 `生成总结` 后，页面底部出现固定 `会后总结` 面板。
- [ ] 总结内容包含决策、行动项、风险、待确认问题。
- [ ] `记忆候选` 默认都是 `pending`，不会自动写入长期记忆。
- [ ] 点击 `确认写入` 后，候选状态变为 `confirmed`。
- [ ] 点击 `拒绝` 后，候选状态变为 `rejected`。

## P4 异常与恢复

- [ ] 拒绝麦克风权限时，页面提示系统/浏览器权限处理方式。
- [ ] 停止语音后，ASR session 能正常结束，再次开始语音可重新连接。
- [ ] 真实 ASR 上游断开时，页面出现连接异常提示，后端记录 `asr.session.error`。
- [ ] 单次 AI 分析失败时，会议记录仍继续新增，后续 final 仍可进入会议记录。
- [ ] AI 分析失败时，`AI 推荐` 区域不会完全静默，会出现规则兜底提示或失败状态。

## 自动化覆盖说明

- `npm run test:meeting-asr-api`：覆盖 mock ASR partial/final 边界。
- `npm run test:meeting-realtime-async`：覆盖 final 立即入库、AI 异步分析、AI 失败隔离、ASR session error 审计。
- `npm run test:meeting-realtime-ws`：覆盖真实 WebSocket 握手与客户端事件顺序。
- `npm run test:meeting-api`：覆盖总结、memory update candidates、确认/拒绝接口。
