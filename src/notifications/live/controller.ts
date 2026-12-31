import type { GentleLiveModule, LiveLabels, LiveStored } from '../../../modules/gentle-unifiedpush';
import { t } from '../../i18n';
import { stateTitle, workCount, workWordIn, type WorkState } from '../../ui/states';
import type { FleetSnapshot, MachineView } from '../../machines/fleet';
import { systemClock, type Clock, type TimerHandle } from '../../relay/clock';
import { subscribeTheme, themeNow } from '../../theme/store';
import { liveColors } from '../look';
import type { TapTarget } from '../notifier';
import type { PushLinking } from '../push/controller';
import { LiveBackground, type LiveBackgroundOptions } from './background';
import { knownFromLists } from './listed';
import { replyOfLiveLink, tapOfLiveLink } from './link';
import { aliasesOf, ANSWER_TTL_MS, awayFrom, endsAt, KEEP_MS, noticeOf, ongoing, reached, REPOST_MS, stepLive, SUMMARY_LINES, type LiveEntry, type LiveMap, type LiveProgress, type OpenAsk } from './model';

export interface LiveState {
  supported: boolean;
  enabled: boolean;
  canPromote: boolean;
  promoted: boolean;
  busy: boolean;
  denied: boolean;
  background?: boolean;
}

export interface LiveOptions {
  native: GentleLiveModule | null;
  fleet: { snapshot(): FleetSnapshot; subscribe(listener: () => void): () => void; refresh?(): Promise<void> };
  progress?: { snapshot(): ReadonlyMap<string, LiveProgress>; subscribe(listener: () => void): () => void };
  asks?: { snapshot(): ReadonlyMap<string, OpenAsk>; subscribe(listener: () => void): () => void };
  pushVia?: () => string | null;
  permission(): Promise<boolean>;
  linking?: PushLinking;
  onTap?(target: TapTarget): void;
  labels?(): LiveLabels;
  background?: LiveBackgroundOptions;
  clock?: Clock;
}

interface Unsettled {
  stored: LiveStored;
  before: MachineView['sessions'] | null;
  awaySince?: number;
}

const NO_PROGRESS: ReadonlyMap<string, LiveProgress> = new Map();
const NO_ASKS: ReadonlyMap<string, OpenAsk> = new Map();

export function liveLabels(): LiveLabels {
  const [working, needs, done, failed] = (['working', 'needs', 'done', 'failed'] as const).map((state) => stateTitle(t, state));
  const many = (state: WorkState) => `{count} ${workWordIn(t.language, state, 2)}`;
  return {
    working,
    needs,
    done,
    failed,
    needsLine: needs,
    doneLine: done,
    failedLine: failed,
    open: t('native.live.action.open'),
    approve: t('native.live.action.approve'),
    deny: t('native.live.action.deny'),
    answer: t('native.live.action.answer'),
    replyHint: t('native.live.reply_hint'),
    summaryAgents: t('native.live.summary.agents'),
    summaryNeedsOne: workCount(t, 'needs', 1),
    summaryNeedsMany: many('needs'),
    summaryWorking: many('working'),
    summaryFailed: many('failed'),
    summaryDoneOne: workCount(t, 'done', 1),
    summaryDoneMany: many('done'),
    summaryMore: t('native.live.summary.more'),
    resting: t('native.live.resting'),
    channel: t('native.live.channel'),
    channelDescription: t('native.live.channel_description'),
    keepMs: KEEP_MS,
    replyTtlMs: ANSWER_TTL_MS,
    summaryLines: SUMMARY_LINES,
    ...liveColors(themeNow().theme),
  };
}

function machineOf(stored: LiveStored, machines: readonly MachineView[]): MachineView | undefined {
  if (stored.machineId) return machines.find((m) => m.machine.id === stored.machineId);
  const hub = stored.hub?.toLowerCase();
  return machines.find((m) => aliasesOf(m.machine, stored.via).some((alias) => alias.toLowerCase() === hub));
}

function repostAt(entry: LiveEntry, postedAt: number): number {
  return ongoing(entry.state) && entry.awaySince === undefined ? postedAt + REPOST_MS : Infinity;
}

export class LiveUpdates {
  private current: LiveState;
  private readonly listeners = new Set<() => void>();
  private stops: (() => void)[] = [];
  private entries: LiveMap = new Map();
  private posted = new Map<string, { shown: string; at: number }>();
  private readonly unsettled = new Map<string, Unsettled>();
  private timer: TimerHandle | null = null;
  private stopped = false;
  private background: LiveBackground | null = null;
  private readonly clock: Clock;

  constructor(private readonly options: LiveOptions) {
    this.clock = options.clock ?? systemClock;
    this.current = { supported: !!options.native, enabled: false, canPromote: false, promoted: false, busy: false, denied: false };
  }

  state = (): LiveState => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async start(): Promise<void> {
    const { native, fleet, progress, asks, linking } = this.options;
    if (linking) this.listenLinks(linking);
    if (!native) return;
    this.stopped = false;
    if (native.liveHold && this.options.background) this.background = new LiveBackground(native, this.options.background, () => this.repost());
    this.stops.push(subscribeTheme(() => void this.label()));
    await this.read();
    await this.label();
    this.stops.push(fleet.subscribe(() => this.sync()));
    if (progress) this.stops.push(progress.subscribe(() => this.sync()));
    if (asks) this.stops.push(asks.subscribe(() => this.sync()));
    if (native.liveEntries && native.addListener) {
      const sub = native.addListener('onLivePush', ({ key }) => void this.pushed(key));
      this.stops.push(() => sub.remove());
    }
    this.sync();
    const kept = await this.stored();
    if (this.stopped) return;
    for (const stored of kept) {
      if (ongoing(stored.state) && !this.unsettled.has(stored.key)) this.unsettled.set(stored.key, { stored, before: null });
    }
    if (this.unsettled.size) this.sync();
  }

  stop(): void {
    this.stopped = true;
    for (const stop of this.stops.splice(0)) stop();
    this.background?.stop();
    this.background = null;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  async setEnabled(on: boolean): Promise<void> {
    const { native } = this.options;
    if (!native || this.current.busy) return;
    this.set({ busy: true });
    try {
      if (on && !(await this.options.permission())) {
        this.set({ busy: false, enabled: false, denied: true });
        return;
      }
      await native.liveSetEnabled(on);
      this.set({ busy: false, enabled: on, denied: false });
      if (on) {
        this.posted.clear();
        this.sync();
      } else this.keepAwake();
    } catch {
      this.set({ busy: false });
    }
  }

  async setBackground(on: boolean): Promise<void> {
    const { native } = this.options;
    if (!native?.liveSetBackground || this.current.busy) return;
    this.set({ busy: true });
    try {
      await native.liveSetBackground(on);
      this.set({ busy: false, background: on });
      this.keepAwake();
    } catch {
      this.set({ busy: false });
    }
  }

  async openSettings(): Promise<void> {
    await this.options.native?.liveOpenSettings().catch(() => undefined);
  }

  async read(): Promise<void> {
    const { native } = this.options;
    if (!native) return;
    try {
      const s = await native.liveState();
      this.set({ enabled: s.enabled, canPromote: s.canPromote, promoted: s.promoted, background: s.background });
      this.keepAwake();
    } catch {
    }
  }

  private async label(): Promise<void> {
    try {
      await this.options.native?.liveSetLabels((this.options.labels ?? liveLabels)());
    } catch {
    }
  }

  private async stored(): Promise<LiveStored[]> {
    try {
      return (await this.options.native?.liveEntries?.()) ?? [];
    } catch {
      return [];
    }
  }

  private async pushed(key: string): Promise<void> {
    const { fleet } = this.options;
    const machines = fleet.snapshot().machines;
    fleet.refresh?.().catch(() => undefined);
    const stored = (await this.stored()).find((s) => s.key === key);
    if (!stored || this.stopped) return;
    const entry = this.entries.get(key);
    if (entry?.awaySince !== undefined) this.entries = new Map(this.entries).set(key, { ...entry, awaySince: this.clock.now() });
    this.unsettled.set(key, { stored, before: machineOf(stored, machines)?.sessions ?? null });
    this.sync();
  }

  private settle(machines: readonly MachineView[], now: number): Map<string, boolean> {
    const ended = new Map<string, boolean>();
    for (const [key, item] of this.unsettled) {
      const { stored } = item;
      const machine = machineOf(stored, machines);
      const entry = this.entries.get(key);
      if (machine && !reached(machine)) {
        item.awaySince = awayFrom(item.awaySince ?? now, now);
        if (entry || now < item.awaySince + KEEP_MS) continue;
      } else if (machine && machine.sessions === item.before) {
        delete item.awaySince;
        continue;
      }
      this.unsettled.delete(key);
      if (!entry) {
        if (ongoing(stored.state)) ended.set(key, !!machine && !reached(machine));
      } else if (entry.state !== stored.state) this.posted.delete(key);
    }
    return ended;
  }

  private repost(): void {
    for (const [key, entry] of this.entries) if (ongoing(entry.state)) this.posted.delete(key);
    this.sync();
  }

  private sync(): void {
    const { native, fleet, progress, asks } = this.options;
    if (!native) return;
    const now = this.clock.now();
    const machines = fleet.snapshot().machines;
    const open = { progress: progress?.snapshot() ?? NO_PROGRESS, asks: asks?.snapshot() ?? NO_ASKS };
    const known = this.background?.away ? knownFromLists(machines, open) : open;
    const before = this.entries;
    this.entries = stepLive(this.entries, machines, known.progress, now, known.asks);
    const via = this.options.pushVia?.() ?? null;
    const away = new Set(machines.filter((m) => !reached(m)).map((m) => m.machine.id));
    const gone = new Map([...this.posted.keys()].filter((key) => !this.entries.has(key)).map((key) => [key, away.has(before.get(key)?.machineId ?? '')]));
    for (const [key, lapsed] of this.settle(machines, now)) gone.set(key, lapsed);
    for (const [key, lapsed] of gone) {
      this.posted.delete(key);
      native.liveEnd(key, lapsed).catch(() => undefined);
    }
    for (const [key, entry] of this.entries) {
      const machine = machines.find((m) => m.machine.id === entry.machineId)?.machine;
      const notice = noticeOf(entry, now, machine ? aliasesOf(machine, via) : []);
      const shown = JSON.stringify({ ...notice, at: 0, keepMs: notice.ongoing ? 0 : entry.since });
      const last = this.posted.get(key);
      if (last?.shown === shown && now < repostAt(entry, last.at)) continue;
      this.posted.set(key, { shown, at: now });
      native.liveUpdate(notice).catch(() => undefined);
    }
    this.schedule(now);
    this.keepAwake();
  }

  private keepAwake(): void {
    const { enabled, background } = this.current;
    this.background?.need({ allowed: enabled && background === true, active: [...this.entries.values()].some((entry) => ongoing(entry.state)) });
  }

  private schedule(now: number): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    let due = Infinity;
    for (const [key, entry] of this.entries) due = Math.min(due, endsAt(entry) ?? Infinity, repostAt(entry, this.posted.get(key)?.at ?? now));
    for (const [key, { awaySince }] of this.unsettled) if (awaySince !== undefined && !this.entries.has(key)) due = Math.min(due, awaySince + KEEP_MS);
    if (due === Infinity) return;
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.sync();
    }, Math.max(0, due - now));
  }

  private listenLinks(linking: PushLinking): void {
    let live = true;
    const take = (url: string | null | undefined) => {
      if (!live || typeof url !== 'string' || !this.options.onTap) return;
      const target = tapOfLiveLink(url, this.options.fleet.snapshot().machines);
      if (!target) return;
      const question = replyOfLiveLink(url);
      const native = this.options.native;
      if (!question || !native) {
        this.options.onTap(target);
        return;
      }
      const open = (text: string | null) => {
        if (live) this.options.onTap?.(text ? { ...target, answer: { questionId: question, text } } : target);
      };
      native.liveTakeReply(question).then(
        (text) => open(typeof text === 'string' && text.trim() !== '' ? text : null),
        () => open(null),
      );
    };
    linking.getInitialURL().then(take, () => undefined);
    const sub = linking.addEventListener('url', (event) => take(event?.url));
    this.stops.push(() => {
      live = false;
      sub?.remove();
    });
  }

  private set(part: Partial<LiveState>): void {
    this.current = { ...this.current, ...part };
    for (const listener of [...this.listeners]) listener();
  }
}
