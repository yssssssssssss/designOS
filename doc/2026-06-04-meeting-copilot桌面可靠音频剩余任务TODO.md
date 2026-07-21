# Meeting Copilot 桌面可靠音频剩余任务 TODO

> 日期：2026-06-04
> 当前状态：后端双路 ASR、Electron 桥接、前端桌面入口、重复抑制、原生 Agent 基础框架已完成；`SystemAudioTap` 已可通过 CoreAudio process tap + private aggregate device 输出系统音频帧。剩余核心是真实会议端到端验收、权限降级状态细分与打包发布。

---

## P0 边界确认

- [x] 确认第一版只支持 `macOS 14.2+`。
- [x] 确认桌面可靠版只做两路音频：`microphone` 与 `system`。
- [x] 确认不保存原始音频，只保存 ASR `final` 文本与事件日志。
- [ ] 确认系统音频权限失败时允许麦克风链路继续工作。
- [ ] 确认麦克风权限失败时允许系统音频链路继续工作。

验收标准：

- 用户与实现边界一致，不再引入 Windows/Linux、会议 bot、说话人分离、原始录音保存等新增范围。

---

## P1 完整实现 macOS `SystemAudioTap`

- [x] 基于 macOS 14.2+ process tap 完成系统音频捕获路径。
- [x] 创建并管理 private aggregate device。
- [x] 注册 IOProc / 音频回调，拿到系统输出 PCM buffer。
- [x] 将系统音频统一转换为 `PCM16 16k mono`。
- [x] 通过现有 `FrameWriter` 输出 `source = system` 的二进制帧。
- [x] 排除当前 Agent 进程音频，降低提示音、ASR 播放音或 UI 音效回灌风险。
- [x] `stop()` 时释放 tap、device、IOProc 等 CoreAudio 资源。
- [x] 所有日志继续只写 `stderr`，禁止污染 `stdout` 音频协议。
- [x] 权限不足、系统版本不足、设备创建失败时输出明确错误码。

验收标准：

- 播放电脑内任意音频时，Agent 能持续输出 `system` 音频帧。
- 停止 Agent 后没有残留 CoreAudio tap / device / 进程。

---

## P2 原生 Agent 最小可测工具

- [x] 增加原生 Agent 的本地 smoke test 或调试启动参数。
- [x] 能单独启动 `microphone` 源并观察帧输出。
- [x] 能单独启动 `system` 源并观察帧输出。
- [x] 能同时启动 `microphone + system` 并区分 source id。
- [x] 验证 SIGTERM / Ctrl-C 后正常退出。
- [x] 使用完整 Xcode 环境固定构建命令：

```bash
cd /Users/heyunshen/work/PROJECT/todolist/designOS/native/macos/DesignOSAudioCaptureAgent
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift build
```

验收标准：

- 不依赖 Electron 和后端，单独验证 Agent 帧协议与生命周期。

---

## P3 Electron 与原生 Agent 联调

- [x] Electron 启动时定位 native Agent 构建产物或打包产物。
- [x] `audioCaptureProcess` 正确解析 `microphone` 与 `system` 两路帧。
- [ ] Agent 退出、权限失败、单路失败时向前端发出明确状态。
- [x] 停止桌面采集时同时关闭 WebSocket 与 Agent 进程。
- [ ] 验证 Agent 异常退出不会导致 Electron 主进程崩溃。
- [x] 验证重复 start 不会启动多个 Agent 进程。

验收标准：

- 桌面端点一次开始、一次停止，进程和 WebSocket 生命周期干净。

---

## P4 前端桌面状态细分

- [x] 桌面面板拆分显示麦克风状态。
- [x] 桌面面板拆分显示系统音频状态。
- [x] 桌面面板拆分显示 ASR 连接状态。
- [x] 权限拒绝文案按来源区分：麦克风 / 系统音频。
- [x] 单路失败时 UI 显示降级状态，而不是整场会议不可用。

验收标准：

- 用户能看懂当前是麦克风失败、系统音频失败，还是 ASR 连接失败。

---

## P5 后端回归验证

- [x] 重新运行桌面双路 ASR socket 测试。
- [x] 重新运行旧 Web ASR 测试。
- [x] 重新运行会议 realtime async 测试。
- [x] 重新运行会议 ASR API 测试。
- [x] 重新运行后端构建。

建议命令：

```bash
cd /Users/heyunshen/work/PROJECT/todolist/designOS/backend
npm run test:meeting-desktop-asr-ws
npm run test:meeting-realtime-ws
npm run test:meeting-realtime-async
npm run test:meeting-asr-api
npm run build
```

验收标准：

- 新桌面链路不破坏旧 Web 麦克风链路。

---

## P6 前端与桌面构建验证

- [x] 重新运行前端构建。
- [x] 重新运行桌面端构建。
- [x] 重新运行 desktop ASR client 测试。

建议命令：

```bash
cd /Users/heyunshen/work/PROJECT/todolist/designOS/frontend
npm run build

cd /Users/heyunshen/work/PROJECT/todolist/designOS/desktop
npm run build
npm run test:desktop-asr-client
```

验收标准：

- React 类型、Electron 类型、preload API 边界都通过构建验证。

---

## P7 真机验收

- [ ] 戴耳机开真实会议客户端，验证能识别我的声音。
- [ ] 戴耳机开真实会议客户端，验证能识别对方声音。
- [ ] 外放开真实会议客户端，验证重复抑制不会大量刷屏。
- [ ] 拒绝麦克风权限，验证系统音频仍可继续。
- [ ] 拒绝系统音频权限，验证麦克风仍可继续。
- [ ] 停止会议后，验证 native Agent 退出。
- [ ] 停止会议后，验证后端 ASR session 结束。
- [ ] 连续 30 分钟会议，验证 CPU、内存、WebSocket 状态稳定。

验收标准：

- 戴耳机场景下 transcript 同时出现 `我` 与 `电脑音频` 来源。

---

## P8 打包与发布

- [ ] 配置 macOS 麦克风权限说明。
- [ ] 配置 macOS 系统音频录制权限说明。
- [ ] 配置 Electron 打包脚本。
- [ ] 将 native Agent 编译并随桌面应用分发。
- [ ] 明确 macOS 版本低于 14.2 时的降级提示。
- [ ] 更新 README 或会议工具文档，说明能力边界与权限要求。
- [ ] 保留 Web 版 `/asr/realtime` 作为回退入口。

验收标准：

- 桌面应用安装后无需开发环境即可启动可靠双路采集。

---

## 推荐执行顺序

```text
P0 边界确认
  -> P1 SystemAudioTap 真正输出 PCM
  -> P2 Agent 单独可测
  -> P3 Electron 联调
  -> P4 前端状态细分
  -> P5/P6 自动化回归
  -> P7 真机验收
  -> P8 打包发布
```

## 当前最大风险

- `SystemAudioTap` 已能输出系统音频帧，但真实会议端到端 ASR 仍需验收，尤其是会议客户端声音、耳机场景和系统权限组合。
- macOS 权限和 CoreAudio API 行为仍需真机矩阵验证，不能只靠本地 smoke test 宣称发布完成。
- 打包前必须确保 native Agent 权限描述、签名、随包路径都正确，否则开发环境可用不代表用户机器可用。
