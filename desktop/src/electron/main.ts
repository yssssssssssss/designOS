import path from 'node:path';
import fs from 'node:fs';
import { app, BrowserWindow, ipcMain } from 'electron';
import { AudioCaptureProcess } from './audioCaptureProcess';
import { DesktopAsrClient } from './desktopAsrClient';
import {
  DesktopAudioSource,
} from './audioFrameProtocol';
import {
  getDesktopPermissionState,
  requestMicrophonePermission,
} from './permissions';

type DesktopCaptureStartInput = {
  meetingId: string;
  token: string;
  sources: DesktopAudioSource[];
};

let mainWindow: BrowserWindow | null = null;
let captureProcess: AudioCaptureProcess | null = null;
let asrClient: DesktopAsrClient | null = null;
let debugTimer: NodeJS.Timeout | null = null;
let sourceHealthTimer: NodeJS.Timeout | null = null;
let debugFrameCounts: Record<DesktopAudioSource, number> = {
  microphone: 0,
  system: 0,
};
let debugLevels: Record<DesktopAudioSource, { peak: number; rms: number }> = {
  microphone: { peak: 0, rms: 0 },
  system: { peak: 0, rms: 0 },
};

function measurePcm16Level(audio: Buffer) {
  let peak = 0;
  let squareSum = 0;
  let samples = 0;

  for (let offset = 0; offset + 1 < audio.length; offset += 2) {
    const sample = audio.readInt16LE(offset);
    const absolute = Math.abs(sample);
    if (absolute > peak) peak = absolute;
    squareSum += sample * sample;
    samples += 1;
  }

  return {
    peak: samples ? Number((peak / 32768).toFixed(3)) : 0,
    rms: samples ? Number((Math.sqrt(squareSum / samples) / 32768).toFixed(3)) : 0,
  };
}

function getAgentPath() {
  if (process.env.DESIGNOS_AUDIO_AGENT_PATH) return process.env.DESIGNOS_AUDIO_AGENT_PATH;

  const releasePath = path.resolve(__dirname, '../../../native/macos/DesignOSAudioCaptureAgent/.build/release/DesignOSAudioCaptureAgent');
  if (fs.existsSync(releasePath)) return releasePath;

  return path.resolve(__dirname, '../../../native/macos/DesignOSAudioCaptureAgent/.build/debug/DesignOSAudioCaptureAgent');
}

function getBackendHost() {
  return process.env.DESIGNOS_BACKEND_HOST || 'localhost:8080';
}

function sendToRenderer(channel: string, payload: unknown) {
  mainWindow?.webContents.send(channel, payload);
}

function setCaptureStatus(status: string) {
  sendToRenderer('desktop-capture-status', status);
}

function setSourceStatus(status: Record<string, string>) {
  sendToRenderer('desktop-capture-source-status', status);
}

function resetFrameDiagnostics() {
  debugFrameCounts = { microphone: 0, system: 0 };
  debugLevels = { microphone: { peak: 0, rms: 0 }, system: { peak: 0, rms: 0 } };
}

function startDebugFrameLogger() {
  if (process.env.DESIGNOS_AUDIO_DEBUG !== '1' || debugTimer) return;
  debugTimer = setInterval(() => {
    console.log('[desktop-audio] frames', debugFrameCounts, 'levels', debugLevels);
  }, 2000);
}

function stopDebugFrameLogger() {
  if (!debugTimer) return;
  clearInterval(debugTimer);
  debugTimer = null;
}

function handleAgentStatusMessage(message: string) {
  if (message.includes('microphone_ready')) {
    return true;
  }

  if (message.includes('system_audio_tap_ready')) {
    return true;
  }

  return false;
}

function startSourceHealthCheck(sources: DesktopAudioSource[]) {
  if (sourceHealthTimer) clearTimeout(sourceHealthTimer);
  sourceHealthTimer = setTimeout(() => {
    sourceHealthTimer = null;
    sources.forEach((source) => {
      if (debugFrameCounts[source] > 0) return;
      setSourceStatus({ [source]: 'asr_error' });
      sendToRenderer('desktop-asr-message', {
        type: 'error',
        error: source === 'microphone'
          ? '未收到麦克风音频帧，请停止后重新开始桌面采集'
          : '未收到系统音频帧，请确认电脑正在播放声音后重新开始桌面采集',
        data: { audioSource: source },
      });
    });
  }, 7000);
}

async function stopDesktopCapture() {
  const nextCapture = captureProcess;
  const nextClient = asrClient;
  captureProcess = null;
  asrClient = null;
  if (sourceHealthTimer) {
    clearTimeout(sourceHealthTimer);
    sourceHealthTimer = null;
  }

  await nextCapture?.stop();
  await nextClient?.stop();
  stopDebugFrameLogger();
  setCaptureStatus('stopped');
  setSourceStatus({ microphone: 'stopped', system: 'stopped', asr: 'stopped' });
}

async function startDesktopCapture(input: DesktopCaptureStartInput) {
  if (captureProcess || asrClient) {
    await stopDesktopCapture();
  }
  resetFrameDiagnostics();
  startDebugFrameLogger();

  setCaptureStatus('checking_permissions');
  setSourceStatus({ microphone: 'checking_permissions', system: 'checking_permissions', asr: 'checking_permissions' });
  const permissions = await getDesktopPermissionState();
  if (permissions.microphone === 'prompt') {
    permissions.microphone = await requestMicrophonePermission();
  }
  if (input.sources.includes('microphone') && permissions.microphone === 'denied') {
    setCaptureStatus('permission_denied');
    setSourceStatus({ microphone: 'permission_denied' });
    throw new Error('麦克风权限被拒绝');
  }

  const client = new DesktopAsrClient({
    meetingId: input.meetingId,
    token: input.token,
    host: getBackendHost(),
    sources: input.sources,
    onMessage: (message) => sendToRenderer('desktop-asr-message', message),
    onStatus: (status) => {
      setCaptureStatus(status);
      setSourceStatus({ asr: status });
    },
  });
  await client.connect();

  const capture = new AudioCaptureProcess({
    command: getAgentPath(),
    args: input.sources,
    onFrame: (frame) => {
      debugFrameCounts[frame.source] += 1;
      if (process.env.DESIGNOS_AUDIO_DEBUG === '1') {
        debugLevels[frame.source] = measurePcm16Level(frame.payload);
      }
      setSourceStatus({ [frame.source]: 'capturing' });
      client.sendAudioFrame(frame);
    },
    onError: (message) => {
      if (handleAgentStatusMessage(message)) return;

      const source = message.includes('microphone') ? 'microphone' : message.includes('system') ? 'system' : undefined;
      if (source) setSourceStatus({ [source]: message.includes('permission') ? 'permission_denied' : 'asr_error' });
      sendToRenderer('desktop-asr-message', {
        type: 'error',
        error: message,
        data: source ? { audioSource: source } : undefined,
      });
    },
    onExit: () => {
      setCaptureStatus('stopped');
      setSourceStatus({ microphone: 'stopped', system: 'stopped' });
    },
  });
  capture.start();
  startSourceHealthCheck(input.sources);

  asrClient = client;
  captureProcess = capture;
  setCaptureStatus('capturing');
  setSourceStatus({
    microphone: input.sources.includes('microphone') ? 'checking_permissions' : 'stopped',
    system: input.sources.includes('system') ? 'checking_permissions' : 'stopped',
    asr: 'capturing',
  });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.DESIGNOS_FRONTEND_URL || 'http://localhost:3000';
  if (app.isPackaged) {
    await mainWindow.loadFile(path.resolve(__dirname, '../../../frontend/dist/index.html'));
  } else {
    await mainWindow.loadURL(devUrl);
  }
}

app.whenReady().then(async () => {
  ipcMain.handle('desktop-start-capture', (_event, input: DesktopCaptureStartInput) => startDesktopCapture(input));
  ipcMain.handle('desktop-stop-capture', () => stopDesktopCapture());
  ipcMain.handle('desktop-get-permissions', () => getDesktopPermissionState());

  await createWindow();
});

app.on('before-quit', () => {
  void stopDesktopCapture();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow();
  }
});
