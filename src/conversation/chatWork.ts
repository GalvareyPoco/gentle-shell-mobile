import { dictated, type Selection } from './caret';
import { DraftStore, type Draft, type DraftStoreOptions, type Returned } from './drafts';
import { fitting, joinTexts, type AttachedFile } from './files';
import { Picks, type Picked, type ReadPicked } from './picks';

interface Place {
  host: string;
  port: number;
}

export function chatKey(place: string | Place, sessionId: string, subagentId?: string): string {
  const key = JSON.stringify([typeof place === 'string' ? place : `${place.host}:${place.port}`, sessionId]);
  return subagentId === undefined ? key : JSON.stringify([key, subagentId]);
}

export const placeOf = (key: string): string => (JSON.parse(key) as string[])[0]!;

export const NEW_CHAT = chatKey('center', 'new');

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

export interface Held {
  readonly text: string;
  goesTo(chat: string): void;
  arrived(): void;
  comesBack(why: string, to?: string): string;
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class ChatWork<I = unknown> {
  private visit: { left: boolean } | null = null;
  private say: Say | null = null;
  private readonly picks = new Picks<I>((picked) => this.keep(picked));

  constructor(
    readonly key: string,
    private readonly store: DraftStore<I>,
    private readonly chat: (key: string) => ChatWork<I>,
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

  get onItsWay(): boolean {
    return this.store.isOnItsWay(this.key);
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

  attach(read: ReadPicked<I>): Promise<void> {
    return this.picks.add(read);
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
    const { text = '', images } = this.draft ?? {};
    const end = { start: text.length, end: text.length };
    const { state, caret } = dictated({ text, selection: at && !this.store.isGoing(this.key, text) ? at : end }, words);
    this.store.dictated(this.key);
    if (this.say) this.store.set(this.key, state.text, images);
    else this.store.amend(this.key, state.text);
    void this.store.flush();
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
    const notes = this.draft?.notes;
    if (notes?.length) {
      say(notes.join(' '), false);
      this.store.told(this.key);
    }
    return () => {
      if (this.say === say) this.say = null;
    };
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
      if (visit?.left && !itsCardSays) this.giveBack({ text: '', images: [], notes: [reasonOf(error)] });
      throw error;
    }
    this.store.sent(this.key, text, images, files, going);
    for (const file of files) file.release();
    return done;
  }

  hold(): Held | null {
    const text = this.draft?.text.trim() ?? '';
    if (!text || this.onItsWay) return null;
    const aside = { text, draft: this.key };
    this.store.sent(this.key, text);
    void this.store.keepAside(aside);
    return {
      text,
      goesTo: (chat) => {
        aside.draft = chat;
        void this.store.keepAside(aside);
      },
      arrived: () => void this.store.dropAside(aside),
      comesBack: (why, to = aside.draft) => {
        this.chat(to).giveBack({ text, images: [], notes: [why] });
        void this.store.dropAside(aside);
        return to;
      },
    };
  }

  giveBack(back: Returned<I>): void {
    if (!this.say) return this.store.giveBack(this.key, back);
    const { text = '', images = [] } = this.draft ?? {};
    this.store.set(this.key, joinTexts(back.text, text), [...back.images, ...images]);
    if (back.notes.length) this.say(back.notes.join(' '), false);
  }

  lossToSay(): readonly string[] {
    const names = this.store.unsaidLoss(this.key);
    this.store.lossSaid(this.key);
    return names;
  }

  close(to: string): { lost: boolean } {
    const { text = '', files = [] } = this.draft ?? {};
    const lost = this.attached || this.store.unsaidLoss(this.key).length > 0;
    this.stopAttaching();
    this.clear();
    for (const file of files) file.remove();
    if (text) this.chat(to).giveBack({ text, images: [], notes: [] });
    return { lost };
  }

  private keep({ images, files, errors }: Picked<I>): void {
    const { text = '', images: before = [], files: held = [], notes = [] } = this.draft ?? {};
    const fits = fitting(held, files);
    this.store.set(this.key, text, [...before, ...images], [...held, ...fits.files]);
    const why = [...errors, ...fits.errors];
    if (!this.say) this.store.note(this.key, [...notes, ...why]);
    else if (why.length) this.say(why.join(' '), true);
    void this.store.flush();
  }
}

export class ChatWorks<I = unknown> {
  private readonly works = new Map<string, ChatWork<I>>();
  private readonly store: DraftStore<I>;

  constructor(options: DraftStoreOptions) {
    this.store = new DraftStore<I>(options);
  }

  get loaded(): boolean {
    return this.store.loaded;
  }

  load(): Promise<void> {
    return this.store.load();
  }

  flush(): Promise<void> {
    return this.store.flush();
  }

  chat = (key: string): ChatWork<I> => {
    let work = this.works.get(key);
    if (!work) this.works.set(key, (work = new ChatWork(key, this.store, this.chat)));
    return work;
  };
}
