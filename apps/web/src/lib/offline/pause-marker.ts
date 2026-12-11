// 关闭页面时 IndexedDB 的异步写入可能来不及完成，暂停时间戳先用 localStorage 同步落一份
// 回到页面后以它为准补回暂停时长，用完立即删除，避免重复延长
const PREFIX = 'satmock.pause.';

type PauseMarker = {
  pausedAtMs: number;
};

export function readPauseMarker(attemptId: string): PauseMarker | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + attemptId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PauseMarker>;
    if (typeof parsed.pausedAtMs !== 'number' || !Number.isFinite(parsed.pausedAtMs)) return null;
    return { pausedAtMs: parsed.pausedAtMs };
  } catch {
    return null;
  }
}

export function writePauseMarker(attemptId: string, pausedAtMs: number): void {
  try {
    window.localStorage.setItem(PREFIX + attemptId, JSON.stringify({ pausedAtMs }));
  } catch {
    // 隐私模式下 localStorage 可能不可写，此时仍有 IndexedDB 与服务端兜底
  }
}

export function clearPauseMarker(attemptId: string): void {
  try {
    window.localStorage.removeItem(PREFIX + attemptId);
  } catch {
    // 同上
  }
}
