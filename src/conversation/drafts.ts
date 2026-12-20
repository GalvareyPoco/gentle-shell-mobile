import type { KeyValueStorage } from '../machines/store';
import { systemClock, type Clock, type TimerHandle } from '../relay/clock';

export const DRAFTS_KEY = 'gentle-shell-mobile/drafts/v1';
export const MAX_DRAFTS = 50;
export const DRAFT_SAVE_DELAY_MS = 600;

export interface Draft<I> {
  text: string;
  images: readonly I[];
  editedAt: number;
}

export interface DraftStoreOptions {
  storage: KeyValueStorage;
  now?: () => number;
  clock?: Clock;
  delayMs?: number;
  max?: number;
}

export function draftKey(machineId: string, sessionId: string): string {
  return JSON.stringify([machineId, sessionId]);
}

interface Saved {
  key: string;
  text: string;
  editedAt: number;
}

function readSaved(raw: string | null): Saved[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter(
      (d): d is Saved => !!d && typeof d.key === 'string' && typeof d.text === 'string' && d.text !== '' && typeof d.editedAt === 'number',
    );
  } catch {
    return [];
  }
}

export class DraftStore<I = unknown> {
  private readonly storage: KeyValueStorage;
  private readonly now: () => number;
  private readonly clock: Clock;
  private readonly delayMs: number;
  private readonly max: number;
  private readonly drafts = new Map<string, Draft<I>>();
  /** Keys edited before the stored drafts loaded: the edit wins. */
  private readonly touched = new Set<string>();
  private loading: Promise<void> | null = null;
  private _loaded = false;
  private timer: TimerHandle | null = null;
  private dirty = false;
  private writing: Promise<void> = Promise.resolve();

  constructor(options: DraftStoreOptions) {
    this.storage = options.storage;
    this.now = options.now ?? Date.now;
    this.clock = options.clock ?? systemClock;
    this.delayMs = options.delayMs ?? DRAFT_SAVE_DELAY_MS;
    this.max = options.max ?? MAX_DRAFTS;
  }

  get loaded(): boolean {
    return this._loaded;
  }

  load(): Promise<void> {
    this.loading ??= this.storage
      .getItem(DRAFTS_KEY)
      .then(readSaved, () => [])
      .then((saved) => {
        for (const d of saved) {
          if (!this.touched.has(d.key) && !this.drafts.has(d.key)) this.drafts.set(d.key, { text: d.text, images: [], editedAt: d.editedAt });
        }
        this.touched.clear();
        this.prune();
        this._loaded = true;
      });
    return this.loading;
  }

  get(key: string): Draft<I> | null {
    return this.drafts.get(key) ?? null;
  }

  set(key: string, text: string, images: readonly I[] = []): void {
    if (!this._loaded) this.touched.add(key);
    const known = this.drafts.get(key);
    if (!text && !images.length) {
      if (!known) return;
      this.drafts.delete(key);
    } else {
      if (known && known.text === text && sameItems(known.images, images)) return;
      this.drafts.set(key, { text, images: [...images], editedAt: this.now() });
      this.prune();
    }
    // Only the text is saved: an images-only change needs no write.
    if ((known?.text ?? '') !== (this.drafts.get(key)?.text ?? '')) this.schedule();
  }

  clear(key: string): void {
    this.set(key, '');
  }

  /** `text` and `images` were sent from `key`'s composer: what of them the draft still holds goes. */
  sent(key: string, text: string, images: readonly I[] = []): void {
    const known = this.drafts.get(key);
    if (!known) return;
    this.set(
      key,
      known.text.trim() === text.trim() ? '' : known.text,
      known.images.filter((x) => !images.includes(x)),
    );
  }

  flush(): Promise<void> {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return this.writing;
    this.dirty = false;
    this.writing = this.writing
      .then(() => this.load())
      .then(() => this.storage.setItem(DRAFTS_KEY, JSON.stringify(this.saved())))
      .catch(() => undefined); // the drafts stay in memory; the next edit tries again
    return this.writing;
  }

  private schedule(): void {
    this.dirty = true;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delayMs);
  }

  private saved(): Saved[] {
    const out: Saved[] = [];
    for (const [key, d] of this.drafts) if (d.text) out.push({ key, text: d.text, editedAt: d.editedAt });
    return out;
  }

  private prune(): void {
    if (this.drafts.size <= this.max) return;
    const oldest = [...this.drafts].sort((a, b) => a[1].editedAt - b[1].editedAt).slice(0, this.drafts.size - this.max);
    for (const [key] of oldest) this.drafts.delete(key);
    this.dirty = true;
  }
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
