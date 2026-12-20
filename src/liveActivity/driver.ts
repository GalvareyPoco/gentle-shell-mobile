import { DEEP_LINK_SCHEME } from '../discovery/links';
import type { FleetSnapshot } from '../machines/fleet';
import { sessionPushLink, tapOfLiveLink, tapOfPushLink } from '../notifications/live/link';
import { actionsOf, expired, KEEP_MS, ongoing, stepLive, SUMMARY_ROWS, summaryOf, type LiveEntry, type LiveMap, type LiveProgress, type LiveSummary, type OpenAsk } from '../notifications/live/model';
import type { TapTarget } from '../notifications/notifier';
import type { GentleLiveActivityModule, LiveContent, LiveState } from '../../modules/gentle-live-activity';
import { detailOf, labelsFor } from './labels';

export const FINAL_MS = KEEP_MS;
/** Without news for this long, iOS marks a card stale ("not updated"). */
export const STALE_AFTER_SECONDS = 10 * 60;
export const MAX_LIVE = SUMMARY_ROWS;
export const SUMMARY_KEY = 'summary';

export type LiveTasks = LiveProgress;

export const liveLink = sessionPushLink;

/** The card's state for an entry: needing you is an approval where the module offers Approve (`actionsOf`), else an answer. */
function cardStateOf(entry: Pick<LiveEntry, 'state' | 'question' | 'ask'>): LiveState {
  if (entry.state === 'needs') return actionsOf(entry.state, entry.question, entry.ask).includes('approve') ? 'needsApproval' : 'needsInput';
  return entry.state;
}

const NO_ASKS: ReadonlyMap<string, OpenAsk> = new Map();

const shown = (c: LiveContent) => JSON.stringify({ ...c, updatedAt: 0 });
const sameContent = (a: LiveContent | null, b: LiveContent) => !!a && shown(a) === shown(b);

export interface LiveTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface LiveLinks {
  initial(): Promise<string | null | undefined>;
  subscribe(listener: (url: string) => void): () => void;
}

export interface LiveActivitiesOptions {
  native: GentleLiveActivityModule;
  fleet: { snapshot(): FleetSnapshot; subscribe(listener: () => void): () => void };
  asks?: { snapshot(): ReadonlyMap<string, OpenAsk>; subscribe(listener: () => void): () => void };
  now?: () => number;
  timers?: LiveTimers;
  foreground?: (listener: () => void) => () => void;
  links?: LiveLinks;
  onTap?: (target: TapTarget) => void;
  tint?: () => string;
}

interface Card {
  key: string;
  id: string | null;
  content: LiveContent | null;
}

const defaultTimers: LiveTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class LiveActivities {
  private entries: LiveMap = new Map();
  private readonly live = new Map<string, Card>();
  private summary: Card | null = null;
  private readonly finals = new Map<string, { card: Card; timer: unknown }>();
  private readonly tasks = new Map<string, LiveTasks>();
  private queue: Promise<void> = Promise.resolve();
  private stops: (() => void)[] = [];
  private readonly now: () => number;
  private readonly timers: LiveTimers;

  constructor(private readonly options: LiveActivitiesOptions) {
    this.now = options.now ?? Date.now;
    this.timers = options.timers ?? defaultTimers;
  }

  async start(): Promise<void> {
    const { fleet, asks, foreground, links } = this.options;
    this.cleanup();
    this.stops.push(fleet.subscribe(() => this.sync()));
    if (asks) this.stops.push(asks.subscribe(() => this.sync()));
    if (foreground) this.stops.push(foreground(() => this.cleanup()));
    if (links) {
      this.stops.push(links.subscribe((url) => this.tapped(url)));
      await links.initial().then(
        (url) => this.tapped(url),
        () => undefined,
      );
    }
    this.sync();
    await this.settled();
  }

  /** Stop following; the cards are left to iOS (stale, then ended by it). */
  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
    for (const { timer } of this.finals.values()) this.timers.clearTimeout(timer);
    this.finals.clear();
  }

  reportTasks(key: string, tasks: LiveTasks | null): void {
    const was = this.tasks.get(key);
    if (tasks && was?.done === tasks.done && was.total === tasks.total) return;
    if (!tasks && !was) return;
    if (tasks) this.tasks.set(key, { done: Math.max(0, tasks.done), total: Math.max(0, tasks.total) });
    else this.tasks.delete(key);
    this.sync();
  }

  async settled(): Promise<void> {
    let seen: Promise<void>;
    do {
      seen = this.queue;
      await seen;
    } while (seen !== this.queue);
  }

  private enqueue(step: () => Promise<unknown>): void {
    this.queue = this.queue.then(step).then(
      () => undefined,
      () => undefined,
    );
  }

  private sync(): void {
    const prev = this.entries;
    const next = stepLive(prev, this.options.fleet.snapshot().machines, this.tasks, this.now(), this.options.asks?.snapshot() ?? NO_ASKS);
    this.entries = next;
    const finished: LiveEntry[] = [];
    for (const [key, was] of prev) {
      const now = next.get(key);
      if (ongoing(was.state) && now && !ongoing(now.state)) finished.push(now);
    }
    const summary = summaryOf(next.values());
    if (summary) this.showCombined(summary);
    else this.showEach(finished);
  }

  private showCombined(summary: LiveSummary): void {
    for (const card of [...this.live.values()]) this.endNow(card);
    const content = this.combinedContent(summary);
    if (this.summary) this.show(this.summary, content);
    else this.openSummary(content);
  }

  private showEach(finished: LiveEntry[]): void {
    const summary = this.summary;
    if (summary) {
      this.summary = null;
      const active = [...this.entries.values()].some((e) => ongoing(e.state));
      if (!active && finished.length) {
        const state = finished.some((f) => f.state === 'failed') ? 'failed' : 'done';
        this.finish(summary, { ...this.contentOf(state, null), title: summary.content?.title ?? '', lines: summary.content?.lines ?? [], more: summary.content?.more ?? 0, url: '' });
      } else {
        this.endNow(summary);
      }
    }
    for (const entry of finished) {
      const card = this.live.get(entry.key);
      if (card) this.finish(card, this.contentOf(cardStateOf(entry), entry.progress));
    }
    for (const entry of this.entries.values()) {
      if (!ongoing(entry.state)) continue;
      const card = this.live.get(entry.key);
      const content = this.contentOf(cardStateOf(entry), entry.progress);
      if (card) this.show(card, content);
      else this.open(entry, content);
    }
    for (const card of [...this.live.values()]) {
      const entry = this.entries.get(card.key);
      if (!entry || !ongoing(entry.state)) this.drop(card);
    }
  }

  private combinedContent(summary: LiveSummary): LiveContent {
    const { target } = summary;
    const plan = summary.progress?.progress;
    const rows = summary.rows.slice(0, MAX_LIVE);
    return {
      state: cardStateOf(summary.lead),
      detail: summary.title,
      done: plan?.done ?? 0,
      total: plan?.total ?? 0,
      updatedAt: this.now(),
      title: summary.title,
      lines: rows.map((r) => ({ title: r.title, machine: r.machineName, project: r.projectName || r.machineName, state: cardStateOf(r) })),
      more: summary.more + summary.rows.length - rows.length,
      url: target ? sessionPushLink(target.machineId, target.sessionId, target.title) : '',
    };
  }

  private openSummary(content: LiveContent): void {
    const final = this.finals.get(SUMMARY_KEY);
    if (final) {
      this.timers.clearTimeout(final.timer);
      this.finals.delete(SUMMARY_KEY);
      this.enqueue(async () => {
        if (final.card.id) await this.options.native.end(final.card.id, null, 0);
      });
    }
    const card: Card = { key: SUMMARY_KEY, id: null, content };
    this.summary = card;
    const attributes = {
      machine: '',
      sessionTitle: '',
      key: SUMMARY_KEY,
      url: `${DEEP_LINK_SCHEME}://live`,
      tint: this.options.tint?.() ?? '',
      labels: labelsFor(),
    };
    this.enqueue(async () => {
      card.id = await this.options.native.start(attributes, content, STALE_AFTER_SECONDS);
    });
  }

  private endNow(card: Card): void {
    this.live.delete(card.key);
    this.enqueue(async () => {
      if (card.id) await this.options.native.end(card.id, null, 0);
    });
  }

  private contentOf(state: LiveState, plan: LiveProgress | null): LiveContent {
    return { state, detail: detailOf(state), done: plan?.done ?? 0, total: plan?.total ?? 0, updatedAt: this.now() };
  }

  private open(entry: LiveEntry, content: LiveContent): void {
    if (this.live.size >= MAX_LIVE) return;
    const { key } = entry;
    const final = this.finals.get(key);
    if (final) {
      this.timers.clearTimeout(final.timer);
      this.finals.delete(key);
      this.enqueue(async () => {
        if (final.card.id) await this.options.native.end(final.card.id, null, 0);
      });
    }
    const card: Card = { key, id: null, content };
    this.live.set(key, card);
    const attributes = {
      machine: entry.machineName,
      sessionTitle: entry.title,
      key,
      url: sessionPushLink(entry.machineId, entry.sessionId, entry.title),
      tint: this.options.tint?.() ?? '',
      labels: labelsFor(),
    };
    this.enqueue(async () => {
      card.id = await this.options.native.start(attributes, content, STALE_AFTER_SECONDS);
    });
  }

  private show(card: Card, content: LiveContent): void {
    if (sameContent(card.content, content)) return;
    card.content = content;
    this.enqueue(async () => {
      if (card.id) await this.options.native.update(card.id, content, STALE_AFTER_SECONDS);
    });
  }

  private finish(card: Card, content: LiveContent): void {
    this.live.delete(card.key);
    card.content = content;
    this.enqueue(async () => {
      if (card.id) await this.options.native.end(card.id, content, KEEP_MS / 1000);
    });
    const timer = this.timers.setTimeout(() => {
      if (this.finals.get(card.key)?.card === card) this.finals.delete(card.key);
    }, KEEP_MS);
    this.finals.set(card.key, { card, timer });
  }

  private drop(card: Card): void {
    this.live.delete(card.key);
    this.tasks.delete(card.key);
    this.enqueue(async () => {
      if (card.id) await this.options.native.end(card.id, null, 0);
    });
  }

  private cleanup(): void {
    this.enqueue(async () => {
      const { native } = this.options;
      const records = await native.list().catch(() => []);
      const keep = new Set<string>();
      for (const card of this.live.values()) if (card.id) keep.add(card.id);
      if (this.summary?.id) keep.add(this.summary.id);
      for (const { card } of this.finals.values()) if (card.id) keep.add(card.id);
      const now = this.now();
      for (const record of records) {
        const state = record.content?.state;
        if (record.status === 'ended' && record.content && (state === 'done' || state === 'failed') && !expired({ state, since: record.content.updatedAt }, now)) keep.add(record.id);
      }
      await native.endStale([...keep]);
    });
  }

  private tapped(url: string | null | undefined): void {
    if (typeof url !== 'string' || !this.options.onTap) return;
    // The cards write push links; a live link is the form Android's notifications and shared
    // links use, and must open the same session here.
    const machines = this.options.fleet.snapshot().machines;
    const target = tapOfPushLink(url, machines) ?? tapOfLiveLink(url, machines);
    if (target) this.options.onTap(target);
  }
}
