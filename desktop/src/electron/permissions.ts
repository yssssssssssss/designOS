import { systemPreferences } from 'electron';

export type DesktopPermissionStatus = 'granted' | 'denied' | 'prompt' | 'unknown';

export type DesktopPermissionState = {
  microphone: DesktopPermissionStatus;
  systemAudio: DesktopPermissionStatus;
};

function normalizeMediaAccessStatus(status: string | undefined): DesktopPermissionStatus {
  if (status === 'granted' || status === 'denied') return status;
  if (status === 'not-determined') return 'prompt';
  return 'unknown';
}

export async function getDesktopPermissionState(): Promise<DesktopPermissionState> {
  const microphone = normalizeMediaAccessStatus(systemPreferences.getMediaAccessStatus('microphone'));

  return {
    microphone,
    systemAudio: 'unknown',
  };
}

export async function requestMicrophonePermission(): Promise<DesktopPermissionStatus> {
  const granted = await systemPreferences.askForMediaAccess('microphone');
  return granted ? 'granted' : 'denied';
}
