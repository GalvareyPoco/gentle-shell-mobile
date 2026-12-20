import type { TextKey } from '../i18n';

export const INTERVALS = [20, 30, 45, 60, 90, 120] as const;
export const DEFAULT_MINUTES = 60;

export interface Reminder {
  enabled: boolean;
  everyMinutes: number;
}

export const DEFAULT_REMINDER: Readonly<Reminder> = Object.freeze({ enabled: true, everyMinutes: DEFAULT_MINUTES });

const offered = (m: unknown): m is number => typeof m === 'number' && (INTERVALS as readonly number[]).includes(m);

export function readReminder(value: unknown): Reminder {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : DEFAULT_REMINDER.enabled,
    everyMinutes: offered(v.everyMinutes) ? v.everyMinutes : DEFAULT_REMINDER.everyMinutes,
  };
}

export function parseReminder(raw: string | null): Reminder {
  if (!raw) return { ...DEFAULT_REMINDER };
  try {
    return readReminder(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_REMINDER };
  }
}

export function reminderJson(r: Reminder): { enabled: boolean; everyMinutes: number } {
  return { enabled: r.enabled, everyMinutes: r.everyMinutes };
}

export function untilNext(r: Reminder, elapsedMs: number): number | null {
  if (!r.enabled) return null;
  const every = Math.max(1, r.everyMinutes) * 60_000;
  const into = Math.max(0, elapsedMs) % every;
  return every - into;
}

const LABEL_KEYS: Record<number, TextKey> = {
  20: 'hydration.every.20',
  30: 'hydration.every.30',
  45: 'hydration.every.45',
  60: 'hydration.every.60',
  90: 'hydration.every.90',
  120: 'hydration.every.120',
};

export function labelKey(minutes: number): TextKey {
  return LABEL_KEYS[minutes] ?? 'hydration.every.other';
}
