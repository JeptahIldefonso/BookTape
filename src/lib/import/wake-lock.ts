export async function acquireScreenWakeLock(): Promise<() => Promise<void>> {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
    return async () => {};
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    return async () => {
      try {
        await sentinel.release();
      } catch {
        // Ignore already-released sentinel
      }
    };
  } catch {
    return async () => {};
  }
}
