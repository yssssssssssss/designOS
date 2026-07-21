import { contextBridge, ipcRenderer } from 'electron';

type DesktopAudioSource = 'microphone' | 'system';

type DesktopCaptureStartInput = {
  meetingId: string;
  token: string;
  sources: DesktopAudioSource[];
};

type DesktopCaptureStatus =
  | 'idle'
  | 'checking_permissions'
  | 'capturing'
  | 'permission_denied'
  | 'asr_error'
  | 'stopped';

type DesktopCaptureSourceStatus = {
  microphone?: DesktopCaptureStatus;
  system?: DesktopCaptureStatus;
  asr?: DesktopCaptureStatus;
};

contextBridge.exposeInMainWorld('designosDesktop', {
  startDesktopCapture(input: DesktopCaptureStartInput) {
    return ipcRenderer.invoke('desktop-start-capture', input);
  },
  stopDesktopCapture() {
    return ipcRenderer.invoke('desktop-stop-capture');
  },
  onDesktopCaptureStatus(listener: (status: DesktopCaptureStatus) => void) {
    const handler = (_event: Electron.IpcRendererEvent, status: DesktopCaptureStatus) => listener(status);
    ipcRenderer.on('desktop-capture-status', handler);
    return () => ipcRenderer.removeListener('desktop-capture-status', handler);
  },
  onDesktopCaptureSourceStatus(listener: (status: DesktopCaptureSourceStatus) => void) {
    const handler = (_event: Electron.IpcRendererEvent, status: DesktopCaptureSourceStatus) => listener(status);
    ipcRenderer.on('desktop-capture-source-status', handler);
    return () => ipcRenderer.removeListener('desktop-capture-source-status', handler);
  },
  onDesktopAsrMessage(listener: (message: unknown) => void) {
    const handler = (_event: Electron.IpcRendererEvent, message: unknown) => listener(message);
    ipcRenderer.on('desktop-asr-message', handler);
    return () => ipcRenderer.removeListener('desktop-asr-message', handler);
  },
});
