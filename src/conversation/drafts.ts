import { t } from '../i18n';
import type { KeyValueStorage } from '../machines/store';
import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import { joinTexts, type AttachedFile } from './files';

export const DRAFTS_KEY = 'gentle-shell-mobile/drafts/v1';
const ASIDE_KEY = JSON.stringify(['center', 'out']);
export const MAX_DRAFTS = 50;
export const DRAFT_SAVE_DELAY_MS = 600;

export interface Draft<I> {
  text: string;
  images: readonly I[];
  files?: readonly AttachedFile[];
  lost?: readonly string[];
  lossSaid?: boolean;
  editedAt: number;
  notes?: readonly string[];
}

export type Returned<I> = Pick<Draft<I>, 'text' | 'images'> & { notes: readonly string[] };

interface Outgoing {
  readonly text: string;
  dictated: boolean;
  changed: boolean;
  arrived: boolean;
}

interface Aside {
  text: string;
  draft: string;
}

function readAside(raw: string | undefined): Aside[] {
  try {
    const saved: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(saved) ? saved.filter((out): out is Aside => typeof out?.text === 'string' && typeof out.draft === 'string') : [];
  } catch {
    return [];
  }
}

const holds = (draft: string, message: string): boolean => draft.trimStart().startsWith(message);

function textLeft(now: string, message: string, going?: Outgoing): string {
  if (!going) return now.trim() === message ? '' : now;
  if (going.changed || !holds(now, message)) return now;
  const after = now.trimStart().slice(message.length);
  if (!after.trim()) return '';
  return going.dictated && /^\s/.test(after) ? after.trimStart() : now;
}

export interface DraftStoreOptions {
  storage: KeyValueStorage;
  now?: () => number;
  clock?: Clock;
  delayMs?: number;
  max?: number;
}

interface Saved {
  key: string;
  text: string;
  editedAt: number;
  files?: string[];
}

const fileNames = (draft: Pick<Draft<unknown>, 'files' | 'lost'> | undefined): string[] => [...(draft?.lost ?? []), ...(draft?.files ?? []).map((file) => file.name)];

function readSaved(raw: string | null): Saved[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((d): d is Saved => !!d && typeof d.key === 'string' && typeof d.text === 'string' && typeof d.editedAt === 'number')
      .map(({ files, ...d }) => {
        const names = Array.isArray(files) ? files.filter((name) => typeof name === 'string' && name !== '') : [];
        return names.length ? { ...d, files: names } : d;
      })
      .filter((d) => d.text !== '' || 'files' in d);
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
  private readonly touched = new Set<string>();
  private readonly going = new Map<string, Outgoing[]>();
  private readonly asides = new Set<Aside>();
  private readonly watchers = new Map<string, Set<() => void>>();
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
          if (d.key !== ASIDE_KEY && !this.touched.has(d.key) && !this.drafts.has(d.key)) this.drafts.set(d.key, { text: d.text, images: [], editedAt: d.editedAt, ...(d.files ? { lost: d.files, notes: [t('native.composer.files_not_kept', { names: d.files.join(', ') })] } : {}) });
        }
        this.touched.clear();
        this.prune();
        this._loaded = true;
        const aside = saved.find((d) => d.key === ASIDE_KEY);
        if (aside) this.recover(readAside(aside.text));
        for (const key of [...this.watchers.keys()]) this.changed(key);
      });
    return this.loading;
  }

  get(key: string): Draft<I> | null {
    return this.drafts.get(key) ?? null;
  }

  subscribe(key: string, watcher: () => void): () => void {
    const watchers = this.watchers.get(key) ?? new Set();
    this.watchers.set(key, watchers.add(watcher));
    return () => {
      watchers.delete(watcher);
      if (!watchers.size && this.watchers.get(key) === watchers) this.watchers.delete(key);
    };
  }

  private put(key: string, draft: Draft<I> | null): void {
    if (draft) this.drafts.set(key, draft);
    else this.drafts.delete(key);
    this.changed(key);
  }

  private recover(asides: readonly Aside[]): void {
    const note = t('native.conversation.queue_unsure', { reason: t('native.center.app_closed') });
    for (const { draft, text } of asides) this.giveBack(draft, { text, images: [], notes: [note] });
    this.schedule();
  }

  private changed(key: string): void {
    for (const watcher of [...(this.watchers.get(key) ?? [])]) watcher();
  }

  isGoing(key: string, text: string): boolean {
    return (this.going.get(key) ?? []).some((going) => !going.arrived && going.text === text.trim());
  }

  isOnItsWay(key: string): boolean {
    const text = this.drafts.get(key)?.text.trim();
    return (this.going.get(key) ?? []).some((going) => !going.arrived && !going.changed && going.text === text);
  }

  keepAside(aside: Aside): Promise<void> {
    this.asides.add(aside);
    this.dirty = true;
    return this.flush();
  }

  dropAside(aside: Aside): Promise<void> {
    this.asides.delete(aside);
    this.dirty = true;
    return this.flush();
  }

  set(key: string, text: string, images: readonly I[] = [], files: readonly AttachedFile[] = this.drafts.get(key)?.files ?? []): void {
    if (!this._loaded) this.touched.add(key);
    for (const going of this.going.get(key) ?? []) if (!holds(text, going.text)) going.changed = true;
    const known = this.drafts.get(key);
    if (!text && !images.length && !files.length) {
      if (!known) return;
      this.put(key, null);
    } else {
      if (known && known.text === text && sameItems(known.images, images) && sameItems(known.files ?? [], files)) return;
      this.put(key, { text, images: [...images], editedAt: this.now(), ...(files.length ? { files: [...files] } : {}) });
      this.prune();
    }
    const now = this.drafts.get(key);
    if ((known?.text ?? '') !== (now?.text ?? '') || !sameItems(fileNames(known), fileNames(now))) this.schedule();
  }

  clear(key: string): void {
    this.set(key, '', [], []);
  }

  sending(key: string, text: string): Outgoing {
    const going: Outgoing = { text: text.trim(), dictated: false, changed: false, arrived: false };
    this.going.set(key, [...(this.going.get(key) ?? []), going]);
    this.changed(key);
    return going;
  }

  dictated(key: string): void {
    for (const going of this.going.get(key) ?? []) going.dictated = true;
  }

  notSent(key: string, going: Outgoing): void {
    this.end(key, (other) => other === going);
    const last = (this.going.get(key) ?? []).filter((other) => other.arrived).at(-1);
    if (last && !this.included(key, last)) this.takeOut(key, last.text, [], [], last);
    this.changed(key);
  }

  private included(key: string, going: Outgoing): boolean {
    const all = this.going.get(key) ?? [];
    return all.slice(all.indexOf(going) + 1).some((later) => !later.changed && !later.arrived);
  }

  private end(key: string, ended: (going: Outgoing) => boolean): void {
    const others = (this.going.get(key) ?? []).filter((going) => !ended(going));
    if (others.length) this.going.set(key, others);
    else this.going.delete(key);
  }

  sent(key: string, text: string, images: readonly I[] = [], files: readonly AttachedFile[] = [], going?: Outgoing): void {
    if (going) going.arrived = this.included(key, going);
    this.takeOut(key, text.trim(), images, files, going);
    this.changed(key);
  }

  private takeOut(key: string, text: string, images: readonly I[], files: readonly AttachedFile[], going?: Outgoing): void {
    const waits = !!going && this.included(key, going);
    if (going && !waits) {
      const all = this.going.get(key) ?? [];
      const at = all.indexOf(going);
      this.end(key, (other) => other === going || (other.arrived && all.indexOf(other) < at));
    }
    const known = this.drafts.get(key);
    if (!known || onlyNotes(known)) return;
    this.set(
      key,
      waits ? known.text : textLeft(known.text, text, going),
      known.images.filter((x) => !images.includes(x)),
      (known.files ?? []).filter((x) => !files.includes(x)),
    );
  }

  giveBack(key: string, back: Returned<I>): void {
    const known = this.drafts.get(key);
    this.set(key, joinTexts(back.text, known?.text ?? ''), [...back.images, ...(known?.images ?? [])]);
    this.note(key, [...(known?.notes ?? []), ...back.notes]);
  }

  note(key: string, notes: readonly string[]): void {
    if (!notes.length) return;
    const draft = this.drafts.get(key) ?? { text: '', images: [], editedAt: this.now() };
    this.put(key, { ...draft, notes: [...new Set(notes)] });
    this.prune();
  }

  told(key: string): void {
    const draft = this.drafts.get(key);
    if (draft && onlyNotes(draft)) this.put(key, null);
    else this.lossSaid(key);
  }

  unsaidLoss(key: string): readonly string[] {
    const draft = this.drafts.get(key);
    return draft?.lossSaid ? [] : (draft?.lost ?? []);
  }

  lossSaid(key: string): void {
    const draft = this.drafts.get(key);
    if (draft?.lost) this.put(key, { ...draft, lossSaid: true });
  }

  amend(key: string, text: string): void {
    const known = this.drafts.get(key);
    this.set(key, text, known?.images);
    const draft = this.drafts.get(key);
    if (known && draft) this.put(key, { ...known, ...draft });
  }

  flush(): Promise<void> {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return this.writing;
    this.dirty = false;
    this.writing = this.writing
      .then(() => this.load())
      .then(() => this.storage.setItem(DRAFTS_KEY, JSON.stringify(this.saved())))
      .catch(() => undefined);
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
    for (const [key, d] of this.drafts) {
      const files = fileNames(d);
      if (d.text || files.length) out.push({ key, text: d.text, editedAt: d.editedAt, ...(files.length ? { files } : {}) });
    }
    if (this.asides.size) out.push({ key: ASIDE_KEY, text: JSON.stringify([...this.asides]), editedAt: this.now() });
    return out;
  }

  private prune(): void {
    if (this.drafts.size <= this.max) return;
    const oldest = [...this.drafts].filter(([key]) => !this.watchers.has(key)).sort((a, b) => a[1].editedAt - b[1].editedAt).slice(0, this.drafts.size - this.max);
    for (const [key] of oldest) this.drafts.delete(key);
    this.dirty = true;
  }
}

const onlyNotes = (draft: Draft<unknown>): boolean => !draft.text && !draft.images.length && !fileNames(draft).length;

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
