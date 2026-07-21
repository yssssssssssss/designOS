# Meeting Copilot 桌面可靠音频修复方案与 TODO

> 日期：2026-06-04
> 目标：修复当前会议功能只能稳定识别麦克风输入的问题，新增桌面端可靠采集“我的麦克风 + 电脑系统音频”的能力，并以最小影响接入现有会议转写、AI 分析和会后总结链路。

---

## 1. 问题结论

当前实时语音链路是：

```text
浏览器 getUserMedia 麦克风
  -> 前端转 16k PCM
  -> /api/meetings/:meetingId/asr/realtime
  -> Qwen ASR
  -> transcript_utterances
  -> AI 分析
```

它只能可靠识别麦克风采到的声音。戴耳机开会时，对方声音不会进入麦克风；外放时对方声音可能被麦克风漏收，但浏览器回声消除和降噪会让结果不稳定。

修复方向不是改大模型，也不是改 prompt，而是新增桌面端音频采集能力。

---

## 2. 修复目标

### 2.1 范围内

- 在 macOS 桌面端可靠采集两路音频：
  - `microphone`：本机麦克风，默认标记为“我”。
  - `system`：电脑系统音频，默认标记为“电脑音频”。
- 两路音频分别进入 ASR，不先混成一路。
- ASR `final` 继续作为唯一可写入会议记录的稳定文本。
- 现有 Web 麦克风 ASR 入口保留，不被桌面端改造破坏。
- 会议记录增加音频来源字段，支持前端展示来源标签。
- 不保存原始音频，除非未来用户显式开启调试录音。

### 2.2 范围外

- 不做 Windows/Linux。
- 不做会议平台官方 bot。
- 不做复杂说话人分离。
- 不做跨设备同步录音。
- 不用浏览器 `getDisplayMedia` 冒充可靠桌面采集。

---

## 3. 推荐架构

```text
Desktop App
  -> macOS Audio Capture Agent
       -> microphone PCM16 16k mono
       -> system PCM16 16k mono
  -> Electron main process
  -> /api/meetings/:meetingId/asr/desktop-realtime
  -> Backend Desktop ASR Socket
       -> Qwen ASR adapter for microphone
       -> Qwen ASR adapter for system
  -> transcript_utterances(audio_source)
  -> existing meeting state / suggestions / summary
```

### 3.1 新旧链路隔离

```text
现有 Web 链路：
RealtimeAsrPanel
  -> /asr/realtime
  -> 单路麦克风 ASR

新增桌面链路：
DesktopRealtimeAsrPanel
  -> Electron preload
  -> macOS Audio Capture Agent
  -> /asr/desktop-realtime
  -> 双路 ASR
```

老入口不承载桌面能力。桌面入口失败时，Web 麦克风入口仍可使用。

---

## 4. 文件落点

```text
desktop/
  package.json
  electron/
    main.ts
    preload.ts
    audioCaptureProcess.ts
    desktopAsrClient.ts
    permissions.ts

native/
  macos/
    DesignOSAudioCaptureAgent/
      Package.swift
      Sources/DesignOSAudioCaptureAgent/
        main.swift
        AudioFrame.swift
        MicrophoneCapture.swift
        SystemAudioTap.swift
        PcmResampler.swift
        FrameWriter.swift

backend/src/modules/meetings/
  transport/
    meetingDesktopAsrSocket.ts
  application/
    realtimeMeetingService.ts
    qwenRealtimeAsrAdapter.ts
  domain/
    types.ts

database/migrations/
  013_meeting_desktop_audio_sources.sql

frontend/src/features/meeting-copilot/components/
  DesktopRealtimeAsrPanel.tsx
```

---

## 5. 后端协议设计

### 5.1 WebSocket 路径

```text
/api/meetings/:meetingId/asr/desktop-realtime?token=<jwt>
```

### 5.2 控制消息

```json
{
  "type": "start",
  "sources": ["microphone", "system"],
  "sampleRate": 16000,
  "format": "pcm16"
}
```

```json
{
  "type": "stop"
}
```

### 5.3 二进制帧

```text
sourceId: 1 byte
timestampMs: 8 bytes
payload: pcm16 bytes
```

`sourceId`：

| sourceId | audio_source | 说明 |
| --- | --- | --- |
| 1 | microphone | 本机麦克风 |
| 2 | system | 电脑系统音频 |

### 5.4 服务端处理规则

- 每个 `audio_source` 一个 ASR adapter 实例。
- `partial` 只推实时字幕。
- `final` 写入 `transcript_utterances`。
- 写入 transcript 时必须带 `audio_source`。
- `microphone` 默认 speaker 为当前用户。
- `system` 默认 speaker 为“电脑音频”。
- 任一路 ASR 失败不应拖垮另一路。

---

## 6. 数据库变更

新增兼容字段：

```sql
ALTER TABLE transcript_utterances
  ADD COLUMN IF NOT EXISTS audio_source VARCHAR(20) NOT NULL DEFAULT 'unknown'
  CHECK (audio_source IN ('microphone', 'system', 'unknown'));

CREATE INDEX IF NOT EXISTS idx_transcript_utterances_audio_source
  ON transcript_utterances(meeting_id, audio_source, created_at);
```

约束：

- 默认值必须是 `unknown`，保证旧数据兼容。
- 不删除、不重命名现有字段。
- `speaker_source` 继续表示说话人来源，不拿它替代音频来源。

---

## 7. 前端与桌面端设计

### 7.1 Web 前端

- `RealtimeAsrPanel` 保持现状。
- 新增 `DesktopRealtimeAsrPanel`。
- 通过 `window.designosDesktop` 判断是否处于桌面端。
- 非桌面环境不展示桌面采集按钮。

### 7.2 Electron preload API

```ts
type DesktopCaptureStatus =
  | 'idle'
  | 'checking_permissions'
  | 'capturing'
  | 'permission_denied'
  | 'asr_error'
  | 'stopped';

type DesktopAudioSource = 'microphone' | 'system';

window.designosDesktop = {
  startDesktopCapture(input: {
    meetingId: string;
    token: string;
    sources: DesktopAudioSource[];
  }): Promise<void>;
  stopDesktopCapture(): Promise<void>;
  onDesktopCaptureStatus(listener: (status: DesktopCaptureStatus) => void): () => void;
  onDesktopAsrMessage(listener: (message: DesktopAsrMessage | string) => void): () => void;
};
```

### 7.3 macOS 原生 Agent

- `MicrophoneCapture.swift`：采集麦克风。
- `SystemAudioTap.swift`：采集系统音频。
- `PcmResampler.swift`：统一 16k mono PCM16。
- `FrameWriter.swift`：只输出二进制音频帧到 stdout。
- 日志只写 stderr，避免污染音频协议。

---

## 8. TODO

### P0 方案确认与安全边界

- [ ] 确认第一版只支持 macOS 14.2+。
- [ ] 确认桌面可靠版只做 `microphone` 和 `system` 双路音频。
- [ ] 确认不保存原始音频。
- [x] 确认旧 Web ASR 入口 `/asr/realtime` 不改语义。
- [x] 确认桌面 ASR 使用新增入口 `/asr/desktop-realtime`。

### P1 后端双路 ASR 基础

- [x] 新增 migration：`013_meeting_desktop_audio_sources.sql`。
- [x] 扩展 `TranscriptUtterance` 类型，增加 `audioSource` / `audio_source`。
- [x] 扩展 transcript 插入逻辑，写入 `audio_source`。
- [x] 新增 `meetingDesktopAsrSocket.ts`。
- [x] 桌面 socket 完成 JWT 鉴权和 meeting 权限校验。
- [x] 桌面 socket 支持 `start` / `stop` 控制消息。
- [x] 桌面 socket 解析双路二进制音频帧。
- [x] 桌面 socket 为 `microphone` 和 `system` 分别维护 Qwen ASR adapter。
- [x] 任一路 ASR 上游错误只标记该路错误，不关闭整场会议。
- [x] `asr.final` 结果按 `audio_source` 写入 transcript。
- [x] `meeting_event_logs.payload` 记录 `audioSource`、`provider`、`confidence`。

### P2 后端测试

- [x] 新增 `check-meeting-desktop-asr-ws.ts`，用 mock adapter 验证双路 final 入库。
- [x] 验证 `microphone` final 默认 speaker 为当前用户。
- [x] 验证 `system` final 默认 speaker 为“电脑音频”。
- [x] 验证单路 ASR 错误不影响另一路 final 入库。
- [x] 验证 `stop` 后 session 状态变为 `ended`。
- [x] 验证旧 `test:meeting-asr-api` 仍通过。
- [x] 验证旧 `test:meeting-realtime-ws` 仍通过。
- [x] 验证 `cd backend && npm run build` 通过。

### P3 Electron 桌面壳

- [x] 新增 `desktop/package.json`，只包含桌面端必要依赖。
- [x] 新增 Electron `main.ts`，加载现有 Vite 前端或生产构建。
- [x] 新增 `preload.ts`，只暴露 `window.designosDesktop` 白名单 API。
- [x] 新增 `permissions.ts`，集中处理麦克风和系统音频权限状态。
- [x] 新增 `audioCaptureProcess.ts`，负责启动、停止、重启 native Agent。
- [x] 新增 `desktopAsrClient.ts`，负责连接后端桌面 ASR WebSocket。
- [x] 新增 `audioFrameProtocol.ts`，约束 Agent stdout 长度前缀帧与后端二进制帧转换。
- [x] 新增 `check-desktop-asr-client.ts`，验证 start 消息、二进制帧转发和 Agent stdout 分帧。
- [x] Electron main 不直接处理业务分析逻辑，只转发音频与状态。

### P4 macOS Audio Capture Agent

- [x] 创建 Swift Package：`native/macos/DesignOSAudioCaptureAgent`。
- [x] 定义 `AudioFrame` 二进制帧结构。
- [x] 实现 `FrameWriter`，保证 stdout 只写协议帧。
- [x] 实现 `MicrophoneCapture`，输出 16k mono PCM16。
- [x] 完整实现 `SystemAudioTap`，捕获系统音频输出并写入 `system` 音频帧；真实会议验收见 P7。
- [x] 排除当前 Agent 进程音频，降低提示音回灌风险；Electron 应用进程排除仍需打包后验证。
- [x] 实现 `PcmResampler`，处理不同输入采样率。
- [x] Agent 收到 SIGTERM 后释放音频资源并退出。
- [x] Agent 权限不足时输出明确错误码到 stderr。
- [x] 使用完整 Xcode 临时环境运行 `swift build` 通过：`DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift build`。
- [ ] 如需永久修复本机全局工具链，执行 `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`；当前需要用户输入管理员密码。

### P5 前端桌面控制面板

- [x] 新增 `DesktopRealtimeAsrPanel.tsx`。
- [x] 新增 `desktop.ts`，定义 `window.designosDesktop` preload API 类型边界。
- [ ] 桌面面板显示麦克风、系统音频、ASR 三类状态。
- [x] 桌面面板支持开始/停止双路采集。
- [x] 非桌面环境隐藏桌面面板。
- [x] transcript 列表展示来源标签：`我` / `电脑音频`。
- [x] 权限拒绝时给出明确状态，不让用户猜。
- [x] `MeetingCopilotWorkspace` 按环境选择桌面面板或现有 Web 面板。

### P6 重复抑制

- [x] 增加轻量重复抑制策略：同一会议中 1-2 秒内文本高度相似时，保留置信度更高的一条。
- [x] 只在 `microphone` 和 `system` 重叠时启用重复抑制。
- [x] 重复抑制只影响 transcript 写入，不影响 ASR 原始事件日志。
- [x] 新增 focused test 覆盖重复抑制边界。

### P7 真机验收

- [ ] 戴耳机开会议客户端，验证能识别我的声音和对方声音。
- [ ] 外放开会议客户端，验证重复文本不大量刷屏。
- [ ] 拒绝麦克风权限，验证系统音频仍可工作。
- [ ] 拒绝系统音频权限，验证麦克风仍可工作。
- [ ] 停止会议后，验证 native Agent 退出。
- [ ] 停止会议后，验证后端 ASR session 结束。
- [ ] 连续 30 分钟会议，验证内存、CPU、WebSocket 状态稳定。

### P8 打包与发布

- [ ] 配置 macOS 权限说明：麦克风、系统音频录制。
- [ ] 配置 Electron 打包脚本。
- [ ] 配置 native Agent 编译并随桌面应用分发。
- [ ] 明确 macOS 版本不满足时的降级提示。
- [ ] 更新 README 或会议工具文档，说明桌面可靠版能力边界。

---

## 9. 验收标准

- Web 版现有麦克风识别功能不回归。
- 桌面版在戴耳机场景下能识别本机麦克风和电脑系统音频。
- transcript 中能区分 `microphone` 与 `system` 来源。
- 双路 ASR 任一路失败，另一路仍可继续工作。
- 停止采集后没有残留 Agent 进程。
- 不保存原始音频。
- 数据库旧会议记录可正常读取。

---

## 10. 风险与回滚

| 风险 | 影响 | 规避 |
| --- | --- | --- |
| macOS 权限不稳定 | 用户无法采集系统音频 | 权限状态前置检测，错误文案明确 |
| 系统音频采集 API 差异 | Agent 无法启动 | 第一版锁定 macOS 14.2+ |
| 双路文本重复 | transcript 噪音变多 | 增加轻量重复抑制 |
| 后端抽象过度 | 老 ASR 链路回归 | 新增 socket，不改老入口语义 |
| 桌面打包复杂 | 发布周期变长 | 先做 Lab，再做签名发布 |

回滚策略：

- 后端保留旧 `/asr/realtime`。
- 前端保留旧 `RealtimeAsrPanel`。
- 新增数据库字段使用默认值，不影响旧记录。
- 桌面入口可通过 feature flag 关闭。

---

## 11. 推荐执行顺序

```text
后端 mock 双路 ASR
  -> 数据库 audio_source
  -> 桌面 socket 自动化测试
  -> Electron 壳
  -> Swift 麦克风 Agent
  -> Swift 系统音频 Agent
  -> 前端桌面控制面板
  -> 重复抑制
  -> 真机验收
  -> 打包发布
```

第一阶段只要 mock 双路 ASR 跑通，就能验证现有会议业务链路是否适合承接桌面音频。不要等原生采集写完才发现后端模型不对。
