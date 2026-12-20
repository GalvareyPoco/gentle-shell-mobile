import { formatDuration } from '../conversation/display';
import type { RelayMessage } from '../relay/protocol';

export const AGENTS_SCHEMA = 'gentle-agents.activity/v1';
export const AGENTS_WIDGET = 'gentle-agents';

export interface ActivityTask {
  id: string;
  agent: string;
  label: string | null;
  status: string;
  startedAt: number | null;
  endedAt: number | null;
  lastActivityAt: number | null;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export const LABEL_LIMIT = 120;

export function cleanLabel(value: string): string | null {
  const text = value
    .replace(/[\r\n\t\u2028\u2029]/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? Array.from(text).slice(0, LABEL_LIMIT).join('') : null;
}

const isActive = (status: string) => status === 'running' || status === 'queued' || status === 'waiting';

/**
 * A record's `gentle-agents` document: its tasks; `null` for a cleared widget or another schema;
 * `undefined` when the record is not that widget.
 */
export function activityFromWidget(record: unknown): ActivityTask[] | null | undefined {
  if (!isRec(record) || record.type !== 'extension_ui_request' || record.method !== 'setWidget' || record.widgetKey !== AGENTS_WIDGET) return undefined;
  const lines = Array.isArray(record.widgetLines) ? record.widgetLines.filter((l): l is string => typeof l === 'string' && l !== '') : [];
  if (!lines.length) return null;
  let doc: unknown;
  try {
    doc = JSON.parse(lines.join(''));
  } catch {
    return null;
  }
  if (!isRec(doc) || doc.schema !== AGENTS_SCHEMA) return null;
  const tasks = Array.isArray(doc.tasks) ? doc.tasks : [];
  return tasks
    .map((t) => (isRec(t) && isRec(t.summary) ? t.summary : null))
    .filter((s): s is Rec => !!s && typeof s.id === 'string' && s.id !== '')
    .map((s) => ({
      id: s.id as string,
      agent: cleanLabel(str(s.agent)) ?? '',
      label: typeof s.label === 'string' ? cleanLabel(s.label) : null,
      status: str(s.status),
      startedAt: num(s.startedAt),
      endedAt: num(s.endedAt),
      lastActivityAt: num(s.lastActivityAt),
    }));
}

/** Gentle Agents forgets finished helpers, so tasks a new document drops stay as last seen. */
export function retainFinished(previous: readonly ActivityTask[] | null, next: readonly ActivityTask[] | null): ActivityTask[] {
  const tasks = [...(next ?? [])];
  for (const task of previous ?? []) {
    if (tasks.some((t) => t.id === task.id)) continue;
    tasks.push(isActive(task.status) ? { ...task, status: 'completed', endedAt: task.endedAt ?? task.lastActivityAt } : task);
  }
  return tasks.slice(0, 50);
}

export function elapsedText(task: ActivityTask, now: number): string | null {
  if (task.startedAt == null) return null;
  return formatDuration(Math.max(0, (task.endedAt ?? now) - task.startedAt));
}

export const ticking = (task: ActivityTask): boolean => task.startedAt != null && task.endedAt == null;

export interface ActivitySource {
  subscribe(listener: (message: RelayMessage) => void): () => void;
}

export class AgentActivity {
  private tasks: ActivityTask[] = [];
  private readonly listeners = new Set<() => void>();
  private off: (() => void) | null;

  constructor(
    source: ActivitySource,
    readonly session: string,
  ) {
    this.off = source.subscribe((message) => {
      if (message.type !== 'event' || message.session !== session) return;
      const next = activityFromWidget(message.record);
      if (next === undefined) return;
      this.tasks = retainFinished(this.tasks, next);
      for (const listener of [...this.listeners]) listener();
    });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): readonly ActivityTask[] => this.tasks;

  stop(): void {
    this.off?.();
    this.off = null;
    this.listeners.clear();
  }
}
