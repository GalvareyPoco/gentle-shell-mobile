import { t } from '../i18n';
import type { KeyValueStorage } from '../machines/store';
import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import { joinTexts, type AttachedFile } from './files';

export const DRAFTS_KEY = 'gentle-shell-mobile/drafts/v1';
const ASIDE_KEY = JSON.stringify(['center', 'out']);
export const MAX_DRAFTS = 50;
export const MAX_CLOSED = 20;
export const DRAFT_SAVE_DELAY_MS = 600;

interface Back<I> {
  text: string;
  images: readonly I[];
  order: number;
}

export interface Draft<I> {
  text: string;
  images: readonly I[];
  files?: readonly AttachedFile[];
  lost?: readonly string[];
  maybeSent?: boolean;
  editedAt: number;
  notes?: readonly string[];
  returned?: readonly Back<I>[];
}

export type Returned<I> = Pick<Draft<I>, 'text' | 'images' | 'files'> & { notes: readonly string[]; order?: number };

interface Outgoing {
  readonly text: string;
  dictated: boolean;
  changed: boolean;
  arrived: boolean;
}

export interface Source {
  title?: string;
  cwd?: string;
}

export interface Aside extends Source {
  text: string;
  draft: string;
  files?: string[];
  notes?: string[];
}

const textsIn = (texts: unknown): string[] => (Array.isArray(texts) ? texts.filter((text) => typeof text === 'string' && text !== '') : []);

export const photosLost = (images: readonly unknown[]): string[] => (images.length ? [t('native.center.attached_lost')] : []);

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
  subjectOf?: (key: string) => string;
  isClosed?: (key: string) => boolean;
}

interface Saved extends Source {
  key: string;
  text: string;
  editedAt: number;
  files?: string[];
  maybeSent?: boolean;
  notes?: string[];
}

const sourceIn = ({ title, cwd }: Source): Source => ({ ...(typeof title === 'string' && title ? { title } : {}), ...(typeof cwd === 'string' && cwd ? { cwd } : {}) });

const fileNames = (draft: Pick<Draft<unknown>, 'files' | 'lost'> | undefined): string[] => [...(draft?.lost ?? []), ...(draft?.files ?? []).map((file) => file.name)];

function readSaved(raw: string | null): Saved[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((d): d is Saved => !!d && typeof d.key === 'string' && typeof d.text === 'string' && typeof d.editedAt === 'number')
      .map(({ key, text, editedAt, title, cwd, files, maybeSent, notes }) => {
        const names = textsIn(files);
        const why = textsIn(notes);
        return { key, text, editedAt, ...sourceIn({ title, cwd }), ...(names.length ? { files: names } : {}), ...(maybeSent === true ? { maybeSent } : {}), ...(why.length ? { notes: why } : {}) };
      })
      .filter((d) => d.text !== '' || 'files' in d || 'notes' in d);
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
  private readonly asides = new Map<Aside, string>();
  private readonly heirs = new Map<string, string>();
  private readonly watchers = new Map<string, Set<() => void>>();
  private readonly everyone = new Set<() => void>();
  private readonly sources = new Map<string, Source>();
  private readonly subjectOf: (key: string) => string;
  private readonly isClosed: (key: string) => boolean;
  private loading: Promise<void> | null = null;
  private _loaded = false;
  private timer: TimerHandle | null = null;
  private dirty = false;
  private returns = 0;
  private writing: Promise<void> = Promise.resolve();
  private unsaved: { why: unknown } | null = null;

  constructor(options: DraftStoreOptions) {
    this.storage = options.storage;
    this.now = options.now ?? Date.now;
    this.clock = options.clock ?? systemClock;
    this.delayMs = options.delayMs ?? DRAFT_SAVE_DELAY_MS;
    this.max = options.max ?? MAX_DRAFTS;
    this.subjectOf = options.subjectOf ?? ((key) => key);
    this.isClosed = options.isClosed ?? (() => false);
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
          this.remember(d.key, d);
          if (d.key === ASIDE_KEY || this.touched.has(d.key)) continue;
          const came = this.drafts.get(d.key);
          const text = came ? joinTexts(came.text, d.text) : d.text;
          this.drafts.set(d.key, { images: [], ...came, text, editedAt: d.editedAt, ...(d.files ? { lost: d.files } : {}), ...(d.maybeSent ? { maybeSent: true } : {}), notes: [...new Set([...(d.notes ?? []), ...(came?.notes ?? [])])] });
        }
        this.touched.clear();
        this.prune();
        this._loaded = true;
        const aside = saved.find((d) => d.key === ASIDE_KEY);
        if (aside) this.recover(readAside(aside.text));
        for (const key of [...this.watchers.keys()]) this.changed(key);
        this.tellAll();
      });
    return this.loading;
  }

  get(key: string): Draft<I> | null {
    return this.drafts.get(key) ?? null;
  }

  written(): string[] {
    return [...this.drafts].filter(([, draft]) => draft.text !== '' || fileNames(draft).length > 0).map(([key]) => key);
  }

  keys(): string[] {
    return [...this.drafts.keys()];
  }

  from(subject: string, source: Source): void {
    const known = this.sources.get(subject);
    if (known && known.title === source.title && known.cwd === source.cwd) return;
    this.sources.set(subject, sourceIn(source));
    if (this.keys().some((key) => this.subjectOf(key) === subject)) this.schedule();
  }

  sourceOf(key: string): Source | undefined {
    return this.sources.get(this.subjectOf(key));
  }

  private remember(key: string, saved: Source): void {
    const subject = this.subjectOf(key);
    const source = sourceIn(saved);
    if (source.title && !this.sources.has(subject)) this.sources.set(subject, source);
  }

  subscribeAll(watcher: () => void): () => void {
    this.everyone.add(watcher);
    return () => void this.everyone.delete(watcher);
  }

  private tellAll(): void {
    for (const watcher of [...this.everyone]) watcher();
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
    for (const { draft, title, cwd, text, files, notes } of asides) {
      this.remember(draft, { title, cwd });
      this.giveBack(draft, { text, images: [], notes: textsIn(notes) });
      this.change(draft, { maybeSent: true, lost: [...(this.drafts.get(draft)?.lost ?? []), ...textsIn(files)] });
    }
    this.schedule();
  }

  private changed(key: string): void {
    for (const watcher of [...(this.watchers.get(key) ?? [])]) watcher();
    this.tellAll();
  }

  isGoing(key: string, text: string): boolean {
    return (this.going.get(key) ?? []).some((going) => !going.arrived && going.text === text.trim());
  }

  inFlight(key: string): boolean {
    const text = this.drafts.get(key)?.text ?? '';
    return (this.going.get(key) ?? []).some((going) => !going.arrived && holds(text, going.text));
  }

  isOnItsWay(key: string): boolean {
    const text = this.drafts.get(key)?.text.trim();
    return (this.going.get(key) ?? []).some((going) => !going.arrived && !going.changed && going.text === text);
  }

  anyOnItsWay(): boolean {
    return this.asides.size > 0 || [...this.going.values()].some((all) => all.some((going) => !going.arrived));
  }

  isHeld(key: string): boolean {
    return [...this.asides.values()].includes(key);
  }

  keepAside(aside: Aside, from: string): Promise<void> {
    this.asides.set(aside, from);
    this.changed(from);
    this.dirty = true;
    return this.flush();
  }

  dropAside(aside: Aside): Promise<void> {
    const from = this.asides.get(aside);
    this.asides.delete(aside);
    if (from !== undefined) this.changed(from);
    this.dirty = true;
    return this.flush();
  }

  set(key: string, text: string, images: readonly I[] = [], files: readonly AttachedFile[] = this.drafts.get(key)?.files ?? []): void {
    if (!this._loaded) this.touched.add(key);
    const { notes, maybeSent, returned } = this.drafts.get(key) ?? {};
    const empty = !text && !images.length && !files.length;
    this.replace(key, empty ? null : { text, images, files, notes, maybeSent, returned, editedAt: 0 });
  }

  change(key: string, part: Partial<Draft<I>>): void {
    this.replace(key, { text: '', images: [], editedAt: 0, ...this.drafts.get(key), ...part });
  }

  private replace(key: string, wanted: Draft<I> | null): void {
    const known = this.drafts.get(key);
    const next = wanted && !isEmpty(wanted) ? compact(wanted) : null;
    for (const going of this.going.get(key) ?? []) if (!holds(next?.text ?? '', going.text)) going.changed = true;
    if (!known && !next) return;
    const written = known?.text !== next?.text || !sameItems(known?.images ?? [], next?.images ?? []) || !sameItems(known?.files ?? [], next?.files ?? []);
    if (known && next && !written && FACTS.every((fact) => known[fact] === next[fact])) return;
    this.put(key, next && { ...next, editedAt: written || !known ? this.now() : known.editedAt });
    this.prune();
    if ((known?.text ?? '') !== (next?.text ?? '') || !sameItems(fileNames(known), fileNames(next ?? undefined)) || known?.maybeSent !== next?.maybeSent || !sameItems(known?.notes ?? [], next?.notes ?? [])) this.schedule();
  }

  clear(key: string): void {
    this.set(key, '', [], []);
  }

  sending(key: string, text: string): Outgoing {
    const going: Outgoing = { text: text.trim(), dictated: false, changed: false, arrived: false };
    this.going.set(key, [...(this.going.get(key) ?? []), going]);
    this.changed(key);
    this.saveNow();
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
    this.saveNow();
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

  sent(key: string, text: string, images: readonly I[], files: readonly AttachedFile[], going: Outgoing): void {
    going.arrived = this.included(key, going);
    this.takeOut(key, text.trim(), images, files, going);
    this.changed(key);
    this.saveNow();
  }

  hold(key: string): void {
    this.told(key);
    this.clear(key);
  }

  private takeOut(key: string, text: string, images: readonly I[], files: readonly AttachedFile[], going: Outgoing): void {
    const waits = this.included(key, going);
    if (!waits) {
      const all = this.going.get(key) ?? [];
      const at = all.indexOf(going);
      this.end(key, (other) => other === going || (other.arrived && all.indexOf(other) < at));
    }
    const known = this.drafts.get(key);
    if (!known) return;
    this.change(key, {
      text: waits ? known.text : textLeft(known.text, text, going),
      images: known.images.filter((x) => !images.includes(x)),
      files: (known.files ?? []).filter((x) => !files.includes(x)),
    });
  }

  nextReturn(): number {
    return ++this.returns;
  }

  giveBack(key: string, { text, images, files = [], notes, order = this.nextReturn() }: Returned<I>): void {
    const known = this.drafts.get(key);
    const before = returnedIn(known);
    const comes = text.trim() || images.length ? [{ text, images, order }] : [];
    const returned = [...before.returned, ...comes].sort((a, b) => a.order - b.order);
    this.change(key, {
      text: joinTexts(...returned.map((back) => back.text), before.rest),
      images: [...returned.flatMap((back) => back.images), ...before.images],
      ...(files.length ? { files: [...files, ...(known?.files ?? [])] } : {}),
      ...(comes.length ? { returned } : {}),
      notes: [...new Set([...(known?.notes ?? []), ...notes])],
    });
  }

  note(key: string, notes: readonly string[]): void {
    this.change(key, { notes: [...new Set([...(this.drafts.get(key)?.notes ?? []), ...notes])] });
  }

  why(key: string): readonly string[] {
    const { maybeSent, lost, notes = [] } = this.drafts.get(key) ?? {};
    return [
      ...(maybeSent ? [t('native.conversation.queue_unsure', { reason: t('native.center.app_closed') })] : []),
      ...(lost?.length ? [t('native.composer.files_not_kept', { names: lost.join(', ') })] : []),
      ...notes,
    ];
  }

  told(key: string): void {
    this.change(key, { notes: undefined, lost: undefined, maybeSent: undefined });
  }

  leaveTo(key: string, heir: string | null): void {
    if (heir === null) this.heirs.delete(key);
    else this.heirs.set(key, heir);
    this.saveNow();
  }

  private saveNow(): void {
    this.dirty = true;
    void this.flush();
  }

  flush(): Promise<void> {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return this.writing;
    this.dirty = false;
    this.writing = this.writing
      .then(() => this.load())
      .then(() => this.storage.setItem(DRAFTS_KEY, JSON.stringify(this.saved())))
      .then(
        () => {
          this.unsaved = null;
        },
        (why: unknown) => {
          this.unsaved = { why };
          this.dirty = true;
        },
      );
    return this.writing;
  }

  async save(): Promise<void> {
    await this.flush();
    if (this.unsaved) throw this.unsaved.why;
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
    const asides = [...this.asides.keys()];
    for (const [key, d] of this.drafts) {
      const files = fileNames(d);
      const heir = this.heirs.get(key);
      const { notes = [] } = d;
      if (heir !== undefined) {
        const why = [...notes, ...photosLost(d.images)];
        if (d.text || files.length || why.length) asides.push({ text: d.text, draft: heir, ...(files.length ? { files } : {}), ...(why.length ? { notes: why } : {}) });
        continue;
      }
      const maybeSent = d.maybeSent || this.inFlight(key);
      if (d.text || files.length || notes.length) out.push({ key, text: d.text, editedAt: d.editedAt, ...this.sourceOf(key), ...(files.length ? { files } : {}), ...(maybeSent ? { maybeSent } : {}), ...(notes.length ? { notes: [...notes] } : {}) });
    }
    if (asides.length) out.push({ key: ASIDE_KEY, text: JSON.stringify(asides.map((aside) => ({ ...aside, ...this.sourceOf(aside.draft) }))), editedAt: this.now() });
    return out;
  }

  private prune(): void {
    const byAge = [...this.drafts].sort((a, b) => a[1].editedAt - b[1].editedAt).map(([key]) => key);
    const closed = byAge.filter(this.isClosed);
    const live = byAge.filter((key) => !this.isClosed(key));
    const over = [
      ...closed.slice(0, Math.max(0, closed.length - MAX_CLOSED)),
      ...live.filter((key) => !this.watchers.has(key)).slice(0, Math.max(0, live.length - this.max)),
    ];
    if (!over.length) return;
    this.dirty = true;
    for (const key of over) this.put(key, null);
  }
}

const FACTS = ['lost', 'maybeSent', 'notes', 'returned'] as const;

const isEmpty = (draft: Draft<unknown>): boolean => !draft.text && !draft.images.length && !fileNames(draft).length && !draft.notes?.length;

function compact<I>({ text, images, editedAt, files, lost, maybeSent, notes, returned }: Draft<I>): Draft<I> {
  return {
    text,
    images: [...images],
    editedAt,
    ...(files?.length ? { files } : {}),
    ...(lost?.length ? { lost } : {}),
    ...(maybeSent ? { maybeSent } : {}),
    ...(notes?.length ? { notes } : {}),
    ...(returned?.length ? { returned } : {}),
  };
}

function returnedIn<I>(draft: Draft<I> | undefined): { returned: readonly Back<I>[]; rest: string; images: readonly I[] } {
  const { text = '', images = [], returned = [] } = draft ?? {};
  const head = joinTexts(...returned.map((back) => back.text));
  if (text !== head && !text.startsWith(head && `${head}\n\n`)) return { returned: [], rest: text, images };
  const back = returned.map((one) => ({ ...one, images: one.images.filter((image) => images.includes(image)) }));
  const theirs = new Set(back.flatMap((one) => one.images));
  return { returned: back, rest: head ? text.slice(head.length + 2) : text, images: images.filter((image) => !theirs.has(image)) };
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
