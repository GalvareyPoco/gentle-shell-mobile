import { t } from '../i18n';
import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import { notDone } from '../relay/errors';
import type { RelayMessage } from '../relay/protocol';
import { joinTexts } from './files';
import { deliveredAs, type QueuedPhotos } from './queuedPhotos';
import type { AgentState, Item, OutgoingImage, QueuedMessage, UserItem } from './types';

export function parseQueue(value: unknown): QueuedMessage[] {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((t): t is string => typeof t === 'string') : []);
  return [...list(v.steering).map((text) => ({ kind: 'steering' as const, text })), ...list(v.followUp).map((text) => ({ kind: 'followUp' as const, text }))];
}

export function queueOn(queue: QueuedMessage[], record: Readonly<Record<string, unknown>>): QueuedMessage[] {
  if (record.type === 'queue_update') return parseQueue(record);
  if (record.type === 'agent_settled') return [];
  return queue;
}

function deliveredSince(queue: readonly QueuedMessage[], items: readonly Item[]): number {
  const users = items.filter((item): item is UserItem => item.kind === 'user');
  for (let count = Math.min(queue.length, users.length); count > 0; count--) {
    if (users.slice(-count).every((item, i) => deliveredAs(item, queue[i]))) return count;
  }
  return 0;
}

export function queueOnSnapshot(queue: QueuedMessage[], streaming: boolean, items: readonly Item[] = [], pending: number | null = null): QueuedMessage[] {
  if (!streaming) return [];
  const delivered = pending === null ? deliveredSince(queue, items) : queue.length - pending;
  return delivered > 0 ? queue.slice(delivered) : queue;
}

export function oneLine(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(' ');
}

export interface EditTarget {
  kind: QueuedMessage['kind'];
  index: number;
  shown: string[];
}

export function editTargetAt(queue: readonly QueuedMessage[], position: number): EditTarget | null {
  const picked = queue[position];
  if (!picked) return null;
  const index = queue.slice(0, position).filter((m) => m.kind === picked.kind).length;
  const shown = queue.filter((m) => m.kind === picked.kind).map((m) => m.text);
  return { kind: picked.kind, index, shown };
}

export interface QueueEdit {
  composer: QueuedMessage[];
  requeue: QueuedMessage[];
  found: boolean;
}

export function splitForEdit(returned: readonly QueuedMessage[], target: EditTarget, running: boolean): QueueEdit {
  const sameKind = returned.map((m, i) => (m.kind === target.kind ? i : -1)).filter((i) => i >= 0);
  let delivered = target.shown.length;
  for (let d = 0; d <= target.shown.length; d++) {
    const left = target.shown.slice(d);
    if (left.length <= sameKind.length && left.every((text, i) => returned[sameKind[i]].text === text)) {
      delivered = d;
      break;
    }
  }
  const at = target.index - delivered;
  const position = at >= 0 && at < sameKind.length ? sameKind[at] : null;
  const edited = position == null ? [] : [returned[position]];
  const others = returned.filter((_, i) => i !== position);
  if (running) return { composer: edited, requeue: others, found: position != null };
  return { composer: [...edited, ...others], requeue: [], found: position != null };
}

export const GONE_MS = 5000;

export interface QueueSession {
  readonly view: { readonly status: string; readonly transcript: { readonly agent: AgentState; readonly items: readonly Item[] } };
  readonly photos: QueuedPhotos;
  subscribe(listener: () => void): () => void;
  command(command: Record<string, unknown>): Promise<RelayMessage>;
  abort(): Promise<unknown>;
  prompt(text: string, images?: readonly OutgoingImage[]): Promise<unknown>;
  requeue(message: QueuedMessage): Promise<unknown>;
}

export interface PutBack {
  text: string;
  images: readonly OutgoingImage[];
  notes: readonly string[];
}

export interface QueueState {
  rows: readonly string[];
  editing: boolean;
  stopping: boolean;
  gone: boolean;
  putBack: ({ id: number } & PutBack) | null;
}

export interface PromptQueueOptions {
  goneMs?: number;
  clock?: Clock;
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const failureNote = (error: unknown): string => t(notDone(error) ? 'native.conversation.queue_not_sent' : 'native.conversation.queue_unsure', { reason: reason(error) });
const photoNotes = (messages: readonly QueuedMessage[]): string[] => (messages.some((m) => !m.images) ? [t('native.conversation.queue_photos_unknown')] : []);

export class PromptQueue {
  private readonly listeners = new Set<() => void>();
  private detach: (() => void) | null = null;
  private editingNow = false;
  private stopFor: number | null = null;
  private gone = false;
  private goneTimer: TimerHandle | null = null;
  private putBackNow: QueueState['putBack'] = null;
  private putBacks = 0;
  private keep: ((back: PutBack) => void) | null = null;
  private cached: { agent: AgentState; status: string; state: QueueState } | null = null;

  constructor(
    private readonly session: QueueSession,
    private readonly options: PromptQueueOptions = {},
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.detach ??= this.session.subscribe(() => this.emit());
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size || !this.detach) return;
      this.detach();
      this.detach = null;
    };
  };

  get state(): QueueState {
    const { status, transcript } = this.session.view;
    const agent = transcript.agent;
    if (this.cached && this.cached.agent === agent && this.cached.status === status) return this.cached.state;
    const working = agent.working && status !== 'ended';
    const state: QueueState = {
      rows: this.editingNow ? [] : agent.queue.map((m) => m.text),
      editing: this.editingNow,
      stopping: working && this.stopFor != null && this.stopFor === agent.startedAt,
      gone: this.gone,
      putBack: this.putBackNow,
    };
    this.cached = { agent, status, state };
    return state;
  }

  getState = (): QueueState => this.state;

  edit = async (position: number): Promise<boolean> => {
    const target = editTargetAt(this.session.view.transcript.agent.queue, position);
    if (!target || this.editingNow) return false;
    let putBack = false;
    this.editingNow = true;
    this.setGone(false);
    this.changed();
    const returned = await this.takeOut();
    if (returned) {
      const now = this.session.view.transcript.agent;
      const running = now.working && !(this.stopFor != null && this.stopFor === now.startedAt);
      const edit = splitForEdit(returned, target, running);
      const arrived = this.watch();
      for (const message of edit.requeue) void this.sendOnce(message, () => this.session.requeue(message), arrived);
      if (!edit.found) this.setGone(true);
      this.putBack(edit.composer, photoNotes(returned));
      putBack = edit.composer.length > 0;
    }
    this.editingNow = false;
    this.changed();
    return putBack;
  };

  stop = (): Promise<void> => this.stopThen(false);

  sendNow = (): Promise<void> => this.stopThen(true);

  dismissGone = (): void => {
    this.setGone(false);
    this.changed();
  };

  dispose(): void {
    this.setGone(false);
  }

  take = (): PutBack | null => {
    const back = this.putBackNow;
    if (!back) return null;
    this.putBackNow = null;
    this.changed();
    return back;
  };

  private giveBack(back: PutBack): void {
    if (!back.text.trim() && !back.images.length && !back.notes.length) return;
    if (this.keep) return this.keep(back);
    const now = this.putBackNow;
    this.putBackNow = {
      id: ++this.putBacks,
      text: joinTexts(now?.text ?? '', back.text),
      images: [...(now?.images ?? []), ...back.images],
      notes: [...new Set([...(now?.notes ?? []), ...back.notes])],
    }
    this.changed();
  };

  enter(): void {
    this.keep = null;
  }

  leave(keep: (back: PutBack) => void): void {
    this.keep = keep;
    const back = this.take();
    if (back) keep(back);
  }

  private async stopThen(sendQueued: boolean): Promise<void> {
    this.stopFor = this.session.view.transcript.agent.startedAt;
    this.changed();
    const queued = (await this.takeOut()) ?? [];
    const notes = photoNotes(queued);
    let stopped = true;
    try {
      await this.session.abort();
    } catch (error) {
      stopped = false;
      const refused = notDone(error);
      if (refused) this.stopFor = null;
      notes.push(t(refused ? 'native.composer.stop_failed' : 'native.composer.stop_unsure', { error: reason(error) }));
      this.changed();
    }
    if (!queued.length) return stopped ? undefined : this.putBack([], notes);
    const text = joinTexts(...queued.map((m) => m.text));
    const images = queued.flatMap((m) => m.images ?? []);
    if (!stopped || !sendQueued || (!text && !images.length)) return this.putBack(queued, notes);
    await this.sendOnce({ kind: 'steering', text, images }, () => this.session.prompt(text, images), this.watch());
    this.putBack([], notes);
  }

  private async takeOut(): Promise<QueuedMessage[] | null> {
    const { photos } = this.session;
    const before = this.session.view.transcript.agent.queue;
    const delivered = this.usersSince();
    try {
      const response = await this.session.command({ type: 'clear_queue' });
      return photos.claim(parseQueue((response as { data?: unknown }).data));
    } catch (error) {
      if (notDone(error)) return null;
      const { status, transcript } = this.session.view;
      const shown = [...delivered(), ...(status === 'live' ? transcript.agent.queue : [])].map((m) => m.text);
      const missing = photos.claim(
        before.filter(({ text }) => {
          const at = shown.indexOf(text);
          if (at >= 0) shown.splice(at, 1);
          return at < 0;
        }),
      );
      if (missing.length) this.putBack(missing, [...photoNotes(missing), failureNote(error)]);
      return null;
    }
  }

  private async sendOnce(message: QueuedMessage, send: () => Promise<unknown>, arrived: (message: QueuedMessage) => boolean): Promise<void> {
    try {
      await send();
      arrived(message);
    } catch (error) {
      if (!notDone(error) && arrived(message)) return;
      this.putBack([message], [failureNote(error)]);
    }
  }

  private watch(): (message: QueuedMessage) => boolean {
    const delivered = this.usersSince();
    const counted = new Map<string, number>();
    return (message) => {
      const { queue } = this.session.view.transcript.agent;
      const shown = queue.filter((m) => m.text === message.text).length + delivered().filter((item) => deliveredAs(item, message)).length;
      const before = counted.get(message.text) ?? 0;
      counted.set(message.text, before + 1);
      return shown > before;
    };
  }

  private usersSince(): () => UserItem[] {
    const last = this.session.view.transcript.items.at(-1)?.key;
    return () => {
      const { items } = this.session.view.transcript;
      const from = last === undefined ? 0 : items.findIndex((item) => item.key === last) + 1;
      if (last !== undefined && from === 0) return [];
      return items.slice(from).filter((item): item is UserItem => item.kind === 'user');
    };
  }

  private putBack(messages: readonly QueuedMessage[], notes: readonly string[]): void {
    this.giveBack({ text: joinTexts(...messages.map((m) => m.text)), images: messages.flatMap((m) => m.images ?? []), notes });
  }

  private setGone(gone: boolean): void {
    const clock = this.options.clock ?? systemClock;
    if (this.goneTimer) clock.clearTimeout(this.goneTimer);
    this.goneTimer = null;
    this.gone = gone;
    if (!gone) return;
    this.goneTimer = clock.setTimeout(() => {
      this.goneTimer = null;
      this.gone = false;
      this.changed();
    }, this.options.goneMs ?? GONE_MS);
  }

  private changed(): void {
    this.cached = null;
    this.emit();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
