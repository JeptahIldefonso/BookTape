export type SleepTimerMode = 'off' | '15m' | '30m' | '45m' | '60m' | 'end_of_chapter';

const MODE_MINUTES = new Map<SleepTimerMode, number>([
  ['15m', 15],
  ['30m', 30],
  ['45m', 45],
  ['60m', 60],
]);

export function computeSleepEndsAt(mode: SleepTimerMode, nowMs: number): number | null {
  const mins = MODE_MINUTES.get(mode);
  if (mins === undefined) return null;
  return nowMs + mins * 60 * 1000;
}

export function shouldSleepPause(params: {
  mode: SleepTimerMode;
  sleepEndsAtMs: number | null;
  nowMs: number;
  chapterEnded: boolean;
}): boolean {
  if (params.mode === 'off') return false;
  if (params.mode === 'end_of_chapter') {
    return params.chapterEnded;
  }
  return params.sleepEndsAtMs !== null && params.nowMs >= params.sleepEndsAtMs;
}
