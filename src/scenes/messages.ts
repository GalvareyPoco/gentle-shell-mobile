export interface SceneStats {
  frames: number;
  average: number;
  worst: number;
  totalAverage: number;
  totalWorst: number;
  interval: number;
}

export type SceneMessage = { type: 'ready'; scene: string } | ({ type: 'stats' } & SceneStats) | { type: 'error'; message: string };

/** The longest message the page may post (characters); longer is ignored unread. */
export const SCENE_MESSAGE_LIMIT = 2048;
export const SCENE_ERROR_LIMIT = 500;
const MAX_MS = 60_000;

const isMs = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_MS;
const exactly = (m: Record<string, unknown>, keys: readonly string[]) => {
  const own = Object.keys(m);
  return own.length === keys.length && own.every((k) => keys.includes(k));
};

export function readSceneMessage(data: unknown): SceneMessage | null {
  if (typeof data !== 'string' || data.length > SCENE_MESSAGE_LIMIT) return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const m = value as Record<string, unknown>;
  switch (m.type) {
    case 'ready':
      return exactly(m, ['type', 'scene']) && typeof m.scene === 'string' && /^[a-z0-9-]{1,64}$/.test(m.scene) ? { type: 'ready', scene: m.scene } : null;
    case 'stats':
      return exactly(m, ['type', 'frames', 'average', 'worst', 'totalAverage', 'totalWorst', 'interval']) &&
        typeof m.frames === 'number' &&
        Number.isInteger(m.frames) &&
        m.frames >= 1 &&
        m.frames <= 1_000_000 &&
        isMs(m.average) &&
        isMs(m.worst) &&
        isMs(m.totalAverage) &&
        isMs(m.totalWorst) &&
        isMs(m.interval)
        ? { type: 'stats', frames: m.frames, average: m.average, worst: m.worst, totalAverage: m.totalAverage, totalWorst: m.totalWorst, interval: m.interval }
        : null;
    case 'error':
      return exactly(m, ['type', 'message']) && typeof m.message === 'string' && m.message.length <= SCENE_ERROR_LIMIT ? { type: 'error', message: m.message } : null;
    default:
      return null;
  }
}
