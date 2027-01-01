import { t } from '../i18n';
import { dictated, type Selection } from './caret';
import { DraftStore, photosLost, type Aside, type Draft, type DraftStoreOptions, type Returned, type Source } from './drafts';
import { fitting, type AttachedFile } from './files';
import { Picks, type Picked, type ReadPicked } from './picks';

interface Place {
  host: string;
  port: number;
}

export function chatKey(place: string | Place, sessionId: string, subagentId?: string): string {
  const key = JSON.stringify([typeof place === 'string' ? place : `${place.host}:${place.port}`, sessionId]);
  return subagentId === undefined ? key : JSON.stringify([key, subagentId]);
}

export function placeOf(key: string): string {
  const place = (JSON.parse(key) as string[])[0]!;
  return place.startsWith('["') ? placeOf(place) : place;
}

export const NEW_CHAT = chatKey('center', 'new');

const CLOSED = 'closed';
const CLOSED_START = `["${CLOSED}",`;

export const closedKey = (draft: string): string => chatKey(CLOSED, draft);

const isClosed = (key: string): boolean => key.startsWith(CLOSED_START);

const placeFor = (text: string, to: string): string => (text || !isClosed(to) ? to : NEW_CHAT);

const closedOf = (key: string): string => (isClosed(key) ? (JSON.parse(key) as [string, string])[1] : key);

function subjectOf(key: string): string {
  try {
    const [of, id] = JSON.parse(key) as string[];
    if (of === CLOSED) return subjectOf(id!);
    return of!.startsWith('["') ? of! : key;
  } catch {
    return key;
  }
}

export function conversationOf(key: string): { machine: string; sessionId: string } | null {
  const [machine, sessionId] = JSON.parse(key) as [string, unknown];
  return key === NEW_CHAT || machine === CLOSED || machine.startsWith('["') || typeof sessionId !== 'string' ? null : { machine, sessionId };
}

function sessionOf(key: string): { machine: string; sessionId: string } | null {
  try {
    return isClosed(key) ? null : conversationOf(subjectOf(key));
  } catch {
    return null;
  }
}

export interface Kept {
  readonly key: string;
  readonly sessionId: string;
}

interface Message<I> {
  readonly text: string;
  readonly images: readonly I[];
  readonly files: readonly AttachedFile[];
}

export interface Visit {
  readonly left: boolean;
  leave(): void;
}

type Say = (why: string, after: boolean) => void;

export interface Held<I> extends Message<I> {
  goesTo(chat: string): void;
  arrived(): void;
  comesBack(why: string, to?: string): string;
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class ChatWork<I = unknown> {
  private visit: { left: boolean } | null = null;
  private say: Say | null = null;
  private heir: string | null = null;
  private readonly picks = new Picks<I>((picked) => this.keep(picked));

  constructor(
    readonly key: string,
    private readonly store: DraftStore<I>,
    private readonly chat: (key: string) => ChatWork<I>,
    private readonly came: () => void,
  ) {}

  get draft(): Draft<I> | null {
    return this.store.get(this.key);
  }

  get attaching(): boolean {
    return this.picks.pending();
  }

  get attached(): boolean {
    const { images = [], files = [] } = this.draft ?? {};
    return images.length + files.length > 0 || this.attaching;
  }

  get why(): string {
    return this.store.why(this.key).join(' ');
  }

  get filesLost(): boolean {
    return !!this.draft?.lost?.length;
  }

  get onItsWay(): boolean {
    return this.store.isOnItsWay(this.key);
  }

  get free(): boolean {
    return this.heir === null && !this.draft?.text.trim() && !this.attached && !this.store.isHeld(this.key);
  }

  get waits(): boolean {
    return this.visit === null && this.heir === null && (this.draft !== null || this.attaching);
  }

  subscribe = (listener: () => void): (() => void) => {
    const offs = [this.store.subscribe(this.key, listener), this.picks.subscribe(listener)];
    return () => offs.forEach((off) => off());
  };

  write(text: string): void {
    this.store.set(this.key, text, this.draft?.images);
  }

  clear(): void {
    this.store.clear(this.key);
  }

  async attach(read: ReadPicked<I>): Promise<void> {
    await this.picks.add(read);
    this.came();
  }

  notAttached(why: string): void {
    this.tell([why]);
    void this.store.flush();
    this.came();
  }

  stopAttaching = (): void => this.picks.cancel();

  removeImage(image: I): void {
    this.store.set(this.key, this.draft?.text ?? '', this.draft?.images.filter((other) => other !== image));
  }

  removeFile(file: AttachedFile): void {
    file.remove();
    this.store.set(this.key, this.draft?.text ?? '', this.draft?.images, this.draft?.files?.filter((other) => other !== file));
  }

  dictate(words: string, at?: Selection): number {
    const text = this.draft?.text ?? '';
    const end = { start: text.length, end: text.length };
    const { state, caret } = dictated({ text, selection: at && !this.store.isGoing(this.key, text) ? at : end }, words);
    this.store.dictated(this.key);
    this.store.change(this.key, { text: state.text });
    void this.store.flush();
    this.came();
    return caret;
  }

  enter(): Visit {
    const visit = { left: false };
    this.visit = visit;
    return {
      get left() {
        return visit.left;
      },
      leave: () => {
        visit.left = true;
        if (this.visit === visit) this.visit = null;
        void this.store.flush();
      },
    };
  }

  hear(say: Say): () => void {
    this.say = say;
    this.sayWhy();
    return () => {
      if (this.say === say) this.say = null;
    };
  }

  sayWhy(): void {
    const { why, say } = this;
    if (!why || !say) return;
    this.store.told(this.key);
    say(why, false);
  }

  told(): void {
    this.store.told(this.key);
  }

  async send<T>(deliver: (message: Message<I>) => Promise<T>): Promise<T> {
    const { visit } = this;
    const { text: written = '', images = [], files = [] } = this.draft ?? {};
    const text = written.trim();
    const going = this.store.sending(this.key, text);
    let done: T;
    try {
      done = await deliver({ text, images, files });
    } catch (error) {
      this.store.notSent(this.key, going);
      const itsCardSays = text.startsWith('!') && this.visit !== null;
      if (this.heir !== null) this.handOver(reasonOf(error));
      else if (visit?.left && !itsCardSays) this.giveBack({ text: '', images: [], notes: [reasonOf(error)] });
      throw error;
    }
    this.store.sent(this.key, text, images, files, going);
    for (const file of files) file.release();
    if (this.heir !== null) this.handOver();
    return done;
  }

  passAttached(to: string): void {
    const { text = '', images = [], files = [] } = this.draft ?? {};
    if (!images.length && !files.length) return;
    this.chat(to).giveBack({ text: '', images, files, notes: [] });
    this.store.set(this.key, text, [], []);
  }

  hold(): Held<I> | null {
    const { text: written = '', images = [], files = [] } = this.draft ?? {};
    const text = written.trim();
    if ((!text && !images.length && !files.length) || this.onItsWay) return null;
    const aside: Aside = { text, draft: this.key, ...(files.length ? { files: files.map((file) => file.name) } : {}), ...(images.length ? { notes: photosLost(images) } : {}) };
    const order = this.store.nextReturn();
    this.store.hold(this.key);
    void this.store.keepAside(aside, this.key);
    return {
      text,
      images,
      files,
      goesTo: (chat) => {
        aside.draft = chat;
        void this.store.keepAside(aside, this.key);
      },
      arrived: () => {
        for (const file of files) file.release();
        void this.store.dropAside(aside);
      },
      comesBack: (why, wanted = aside.draft) => {
        const to = placeFor(text, wanted);
        if (to === aside.draft) this.chat(to).giveBack({ text, images, files, notes: [why], order });
        else {
          for (const file of files) file.remove();
          const lost = images.length + files.length > 0;
          this.chat(to).giveBack({ text, images: [], notes: [lost ? `${why} ${t('native.center.attached_lost')}` : why], order });
        }
        void this.store.dropAside(aside);
        return to;
      },
    };
  }

  giveBack(back: Returned<I>): void {
    this.store.giveBack(this.key, this.say ? { ...back, notes: [] } : back);
    if (back.notes.length) this.say?.(back.notes.join(' '), false);
  }

  close(to: string): { lost: boolean } {
    if (!this.store.inFlight(this.key)) return this.leaveTo(to);
    const lost = this.attaching;
    this.stopAttaching();
    this.heir = to;
    this.store.leaveTo(this.key, to);
    return { lost };
  }

  private handOver(why?: string): void {
    const to = this.heir;
    if (why) this.store.note(this.key, [why]);
    if (to === null || this.store.inFlight(this.key)) return;
    this.heir = null;
    this.leaveTo(to, true);
    this.store.leaveTo(this.key, null);
  }

  private leaveTo(to: string, saysLost = false): { lost: boolean } {
    const { text: written = '', files = [], notes = [], maybeSent, lost: names } = this.draft ?? {};
    const text = written.trim() ? written : '';
    const lost = this.attached || this.filesLost;
    this.stopAttaching();
    this.clear();
    for (const file of files) file.remove();
    if (!text && !(saysLost && lost)) return { lost };
    const heir = this.chat(placeFor(text, to));
    heir.giveBack({ text, images: [], notes: lost && (saysLost || isClosed(to)) ? [...notes, t('native.center.attached_lost')] : notes });
    if (maybeSent) this.store.change(heir.key, { maybeSent });
    if (names && isClosed(this.key)) this.store.change(heir.key, { lost: names });
    heir.sayWhy();
    return { lost };
  }

  private keep({ images, files, errors }: Picked<I>): void {
    const { images: before = [], files: held = [] } = this.draft ?? {};
    const fits = fitting(held, files);
    this.store.change(this.key, { images: [...before, ...images], files: [...held, ...fits.files] });
    this.tell([...errors, ...fits.errors]);
    void this.store.flush();
  }

  private tell(why: string[]): void {
    if (!this.say) this.store.note(this.key, why);
    else if (why.length) this.say(why.join(' '), true);
  }
}

export class ChatWorks<I = unknown> {
  private readonly works = new Map<string, ChatWork<I>>();
  private readonly store: DraftStore<I>;
  private readonly listeners = new Set<() => void>();
  private before: ReadonlySet<string> = new Set();
  private loading: Promise<void> | null = null;

  constructor(options: DraftStoreOptions) {
    this.store = new DraftStore<I>({ ...options, subjectOf, isClosed });
  }

  get loaded(): boolean {
    return this.store.loaded;
  }

  load(): Promise<void> {
    this.loading ??= this.store.load().then(() => {
      this.before = new Set(this.store.written());
      this.sayTextless();
      this.works.forEach((work) => work.sayWhy());
    });
    return this.loading;
  }

  private sayTextless(): void {
    for (const key of this.store.keys().filter(isClosed)) {
      const work = this.chat(key);
      if (work.draft?.text.trim()) continue;
      const { why } = work;
      work.clear();
      if (why) this.chat(NEW_CHAT).giveBack({ text: '', images: [], notes: [why] });
    }
  }

  keptFor({ host, port }: Place): readonly Kept[] {
    return this.store.written().flatMap((key) => {
      const of = sessionOf(key);
      return of?.machine === `${host}:${port}` && (this.before.has(key) || this.store.sourceOf(key) !== undefined) ? [{ key, sessionId: of.sessionId }] : [];
    });
  }

  onCame(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  onClosed = (listener: () => void): (() => void) => this.store.subscribeAll(listener);

  firstClosed = (): string | null => this.store.keys().find(isClosed) ?? null;

  from(session: string, source: Source): void {
    this.store.from(session, source);
  }

  sourceOf(draft: string): Source & { machine?: string } {
    return { ...this.store.sourceOf(draft), machine: sessionOf(closedOf(draft))?.machine };
  }

  restore(closed: string): void {
    if (this.chat(NEW_CHAT).free) this.chat(closed).close(NEW_CHAT);
  }

  cameBack({ host, port }: Place, sessions: ReadonlySet<string>): void {
    for (const key of this.store.keys().filter(isClosed)) {
      const own = closedOf(key);
      const of = sessionOf(own);
      if (of?.machine === `${host}:${port}` && sessions.has(of.sessionId) && this.chat(own).free) this.chat(key).close(own);
    }
  }

  get sending(): boolean {
    return this.store.anyOnItsWay();
  }

  flush(): Promise<void> {
    return this.store.flush();
  }

  save(): Promise<void> {
    return this.store.save();
  }

  chat = (key: string): ChatWork<I> => {
    let work = this.works.get(key);
    if (!work) this.works.set(key, (work = new ChatWork(key, this.store, this.chat, () => this.listeners.forEach((listener) => listener()))));
    return work;
  };
}
