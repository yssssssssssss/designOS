import { useEffect, useRef, useState } from 'react';
import { notification } from 'antd';

export type MeetingCountdownState = {
  active: boolean;
  remainingMs: number; // negative when overtime
  overtime: boolean;
};

const FIVE_MIN = 5 * 60 * 1000;
const THREE_MIN = 3 * 60 * 1000;

// In-meeting countdown driven by the server-authoritative start time and planned
// duration. Pure client-side: no backend push. Fires one-shot 5-min / 3-min reminders
// and exposes remaining time so the workspace can render a per-second countdown in the
// final 30s. Reminders only fire when the timer actually crosses a threshold, so opening
// a meeting already inside a window never triggers a stale alert.
export function useMeetingCountdown(params: {
  startedAt?: string | null;
  durationMinutes?: number | null;
}): MeetingCountdownState {
  const { startedAt, durationMinutes } = params;
  const [now, setNow] = useState(() => Date.now());

  const active = Boolean(startedAt && durationMinutes && durationMinutes > 0);
  const endMs = active
    ? new Date(startedAt as string).getTime() + (durationMinutes as number) * 60 * 1000
    : 0;

  const firedRef = useRef<{ five: boolean; three: boolean }>({ five: false, three: false });
  const prevRemainingRef = useRef<number | null>(null);

  // Reset reminder flags whenever the anchor changes (new meeting / restart).
  useEffect(() => {
    firedRef.current = { five: false, three: false };
    prevRemainingRef.current = null;
  }, [startedAt, durationMinutes]);

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);

  const remainingMs = active ? endMs - now : 0;

  useEffect(() => {
    if (!active) {
      prevRemainingRef.current = null;
      return;
    }
    const prev = prevRemainingRef.current;
    const crossed = (threshold: number) => prev !== null && prev > threshold && remainingMs <= threshold;

    if (!firedRef.current.five && crossed(FIVE_MIN)) {
      firedRef.current.five = true;
      notification.warning({ message: '会议还剩 5 分钟', placement: 'topRight', duration: 4 });
    }
    if (!firedRef.current.three && crossed(THREE_MIN)) {
      firedRef.current.three = true;
      notification.warning({ message: '会议还剩 3 分钟', placement: 'topRight', duration: 4 });
    }
    prevRemainingRef.current = remainingMs;
  }, [now, active, remainingMs]);

  return { active, remainingMs, overtime: remainingMs < 0 };
}
