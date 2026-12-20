import { RelayRequestError } from './client';

export * from './desktopMethods';

export const DESKTOP_WIDGET_KEY = 'gentle-desktop-rpc';
export const DESKTOP_ID_LIMIT = 64;

/**
 * The widget line each answer's `data` came in, as Gentle Shell wrote it (held weakly, by the
 * parsed object).
 */
const answerTexts = new WeakMap<object, string>();

export function desktopAnswerText(data: unknown): string | null {
  return data && typeof data === 'object' ? (answerTexts.get(data) ?? null) : null;
}

export type DesktopAnswer =
  | { requestId: string; ok: true; data: unknown }
  | { requestId: string; ok: false; code: string; message: string };

export function desktopAnswer(record: unknown): DesktopAnswer | null {
  if (!record || typeof record !== 'object') return null;
  const r = record as Record<string, unknown>;
  if (r.type !== 'extension_ui_request' || r.method !== 'setWidget' || r.widgetKey !== DESKTOP_WIDGET_KEY) return null;
  const lines = r.widgetLines;
  if (!Array.isArray(lines) || typeof lines[0] !== 'string') return null;
  let line: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(lines[0]);
    if (!parsed || typeof parsed !== 'object') return null;
    line = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const requestId = line.requestId;
  if (typeof requestId !== 'string' || !requestId) return null;
  if (line.ok === true) {
    if (line.data && typeof line.data === 'object') answerTexts.set(line.data, lines[0]);
    return { requestId, ok: true, data: line.data ?? null };
  }
  const error = (line.error && typeof line.error === 'object' ? line.error : {}) as Record<string, unknown>;
  const code = typeof error.code === 'string' ? error.code : 'error';
  const message = typeof error.message === 'string' && error.message ? error.message : code;
  return { requestId, ok: false, code, message };
}

export class DesktopRequestError extends RelayRequestError {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message, 'host');
    this.name = 'DesktopRequestError';
  }
}
