import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import type { RelayMessage } from '../relay/protocol';
import type { AgentState, QueuedMessage } from './types';

export function parseQueue(value: unknown): QueuedMessage[] {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((t): t is string => typeof t === 'string') : []);
  return [...list(v.steering).map((text) => ({ kind: 'steering' as const, text })), ...list(v.followUp).map((text) => ({ kind: 'followUp' as const, text }))];
}

/**
 * The queue after an event record: a `queue_update` lists it; a settled turn leaves nothing queued;
 * anything else keeps it.
 */
export function queueOn(queue: QueuedMessage[], record: Readonly<Record<string, unknown>>): QueuedMessage[] {
  if (record.type === 'queue_update') return parseQueue(record);
  if (record.type === 'agent_settled') return [];
  return queue;
}

/**
 * The queue a `snapshot` (a reattach) keeps: the snapshot does not list it, the next `queue_update`
 * does; a turn that settled meanwhile took it in.
 */
export function queueOnSnapshot(queue: QueuedMessage[], streaming: boolean): QueuedMessage[] {
  return streaming ? queue : [];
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
  composer: string[];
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
  const edited = position == null ? [] : [returned[position].text];
  const others = returned.filter((_, i) => i !== position);
  if (running) return { composer: edited, requeue: others, found: position != null };
  return { composer: [...edited, ...others.map((m) => m.text)], requeue: [], found: position != null };
}

export const GONE_MS = 5000;

export interface QueueSession {
  readonly view: { readonly status: string; readonly transcript: { readonly agent: AgentState } };
  subscribe(listener: () => void): () => void;
  command(command: Record<string, unknown>): Promise<RelayMessage>;
  abort(): Promise<unknown>;
  prompt(text: string): Promise<unknown>;
  requeue(message: QueuedMessage): Promise<unknown>;
}

export interface QueueState {
  rows: readonly string[];
  /** An edit waits for `clear_queue`: the composer holds Send and the rows are disabled. */
  editing: boolean;
  stopping: boolean;
  gone: boolean;
  putBack: { id: number; text: string } | null;
}

export interface PromptQueueOptions {
  goneMs?: number;
  clock?: Clock;
}

const queuedOf = (response: RelayMessage | null) => (response ? parseQueue((response as { data?: unknown }).data) : null);

export class PromptQueue {
  private readonly listeners = new Set<() => void>();
  private detach: (() => void) | null = null;
  private editingNow = false;
  private stopFor: number | null = null;
  private gone = false;
  private goneTimer: TimerHandle | null = null;
  private putBackNow: { id: number; text: string } | null = null;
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

  /**
   * Edit the row at `position`: `clear_queue` takes them all; the picked one goes ahead of the
   * draft and the others are queued again in their order and queue (`splitForEdit`).
   */
  edit = async (position: number): Promise<boolean> => {
    const target = editTargetAt(this.session.view.transcript.agent.queue, position);
    if (!target || this.editingNow) return false;
    let putBack = false;
    this.editingNow = true;
    this.setGone(false);
    this.changed();
    const returned = queuedOf(await this.session.command({ type: 'clear_queue' }).catch(() => null));
    if (returned) {
      // A stop on its way ends the turn: re-sent messages would outlive it.
      const now = this.session.view.transcript.agent;
      const running = now.working && !(this.stopFor != null && this.stopFor === now.startedAt);
      const edit = splitForEdit(returned, target, running);
      // Sent in their order before Send is free again, so nothing lands ahead of them.
      for (const message of edit.requeue) this.session.requeue(message).catch(() => this.putBack(message.text));
      if (!edit.found) this.setGone(true);
      if (edit.composer.length) {
        this.putBack(edit.composer.join('\n\n'));
        putBack = true;
      }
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

  /** Pi's Esc: take the queued messages out first so abort does not resume them, then `abort`. */
  private async stopThen(sendQueued: boolean): Promise<void> {
    this.stopFor = this.session.view.transcript.agent.startedAt;
    this.changed();
    const queued = (queuedOf(await this.session.command({ type: 'clear_queue' }).catch(() => null)) ?? []).map((q) => q.text).join('\n\n');
    let stopped = true;
    try {
      await this.session.abort();
    } catch {
      stopped = false;
    }
    if (!queued) return;
    if (stopped && sendQueued) await this.session.prompt(queued).catch(() => this.putBack(queued));
    else this.putBack(queued);
  }

  private putBack(text: string): void {
    if (!text.trim()) return;
    this.putBackNow = { id: (this.putBackNow?.id ?? 0) + 1, text };
    this.changed();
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
