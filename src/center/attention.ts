import type { MachineView } from '../machines/fleet';
import type { KeyValueStorage } from '../machines/store';
import { attend, NO_ATTENTION, putOff, undoPutOff, type Attention, type CenterSession, type PutOff } from './rules';

export const ATTENTION_KEY = 'gentle-shell-mobile/attention/v1';

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []);

function putOffs(value: unknown): PutOff[] {
  if (!Array.isArray(value)) return [];
  return value.filter((put): put is PutOff => !!put && typeof put.key === 'string' && (put.since === null || typeof put.since === 'number') && (put.question === undefined || typeof put.question === 'string'));
}

function readAttention(raw: string | null): Attention {
  try {
    const value = JSON.parse(raw ?? 'null') as Record<string, unknown> | null;
    if (!value || typeof value !== 'object') return NO_ATTENTION;
    return { working: texts(value.working), finished: texts(value.finished), later: putOffs(value.later) };
  } catch {
    return NO_ATTENTION;
  }
}

export class AttentionStore {
  private current: Attention = NO_ATTENTION;
  private last: { machines: readonly MachineView[]; shown: string | null } | null = null;
  private readonly listeners = new Set<() => void>();
  private saving: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: KeyValueStorage) {}

  async load(): Promise<void> {
    const saved = readAttention(await this.storage.getItem(ATTENTION_KEY).catch(() => null));
    const { working, finished, later } = this.current;
    this.set({
      working: [...new Set([...saved.working, ...working])],
      finished: [...new Set([...saved.finished, ...finished])],
      later: [...saved.later.filter((put) => !later.some((now) => now.key === put.key)), ...later],
    });
    if (this.last) this.follow(this.last.machines, this.last.shown);
  }

  snapshot = (): Attention => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  follow(machines: readonly MachineView[], shown: string | null): void {
    this.last = { machines, shown };
    this.set(attend(this.current, machines, shown));
  }

  putOff(session: Pick<CenterSession, 'key' | 'since' | 'question'>): void {
    this.set(putOff(this.current, session));
  }

  undoPutOff(key: string): void {
    this.set(undoPutOff(this.current, key));
  }

  private set(next: Attention): void {
    if (next === this.current) return;
    this.current = next;
    const text = JSON.stringify(next);
    this.saving = this.saving.then(() => this.storage.setItem(ATTENTION_KEY, text)).catch(() => undefined);
    for (const listener of [...this.listeners]) listener();
  }
}
