import type { GentleLiveModule, LiveLabels } from '../../../modules/gentle-unifiedpush';
import { t } from '../../i18n';
import type { FleetSnapshot } from '../../machines/fleet';
import { systemClock, type Clock, type TimerHandle } from '../../relay/clock';
import type { TapTarget } from '../notifier';
import type { PushLinking } from '../push/controller';
import { replyOfLiveLink, tapOfLiveLink } from './link';
import { aliasesOf, ANSWER_TTL_MS, endsAt, KEEP_MS, noticeOf, stepLive, SUMMARY_LINES, type LiveMap, type LiveProgress, type OpenAsk } from './model';

export interface LiveState {
  supported: boolean;
  enabled: boolean;
  canPromote: boolean;
  promoted: boolean;
  busy: boolean;
  denied: boolean;
}

export interface LiveOptions {
  native: GentleLiveModule | null;
  fleet: { snapshot(): FleetSnapshot; subscribe(listener: () => void): () => void };
  progress?: { snapshot(): ReadonlyMap<string, LiveProgress>; subscribe(listener: () => void): () => void };
  asks?: { snapshot(): ReadonlyMap<string, OpenAsk>; subscribe(listener: () => void): () => void };
  pushVia?: () => string | null;
  permission(): Promise<boolean>;
  linking?: PushLinking;
  onTap?(target: TapTarget): void;
  labels?(): LiveLabels;
  clock?: Clock;
}

const NO_PROGRESS: ReadonlyMap<string, LiveProgress> = new Map();
const NO_ASKS: ReadonlyMap<string, OpenAsk> = new Map();

export function liveLabels(): LiveLabels {
  return {
    working: t('native.live.chip.working'),
    needs: t('native.live.chip.needs'),
    done: t('native.live.chip.done'),
    failed: t('native.live.chip.failed'),
    needsLine: t('settings.notifications.alert_needs_you'),
    doneLine: t('native.notify.finished'),
    failedLine: t('native.notify.failed'),
    open: t('native.live.action.open'),
    approve: t('native.live.action.approve'),
    deny: t('native.live.action.deny'),
    answer: t('native.live.action.answer'),
    replyHint: t('native.live.reply_hint'),
    summaryAgents: t('native.live.summary.agents'),
    summaryNeedsOne: t('native.live.summary.needs_one'),
    summaryNeedsMany: t('native.live.summary.needs_many'),
    summaryWorking: t('native.live.summary.working'),
    summaryFailed: t('native.live.summary.failed'),
    summaryDoneOne: t('native.live.summary.done_one'),
    summaryDoneMany: t('native.live.summary.done_many'),
    summaryMore: t('native.live.summary.more'),
    channel: t('native.live.channel'),
    channelDescription: t('native.live.channel_description'),
    keepMs: KEEP_MS,
    replyTtlMs: ANSWER_TTL_MS,
    summaryLines: SUMMARY_LINES,
  };
}

export class LiveUpdates {
  private current: LiveState;
  private readonly listeners = new Set<() => void>();
  private stops: (() => void)[] = [];
  private entries: LiveMap = new Map();
  private posted = new Map<string, string>();
  private timer: TimerHandle | null = null;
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
    await this.read();
    try {
      await native.liveSetLabels((this.options.labels ?? liveLabels)());
    } catch {
    }
    this.stops.push(fleet.subscribe(() => this.sync()));
    if (progress) this.stops.push(progress.subscribe(() => this.sync()));
    if (asks) this.stops.push(asks.subscribe(() => this.sync()));
    this.sync();
  }

  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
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
      }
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
      this.set({ enabled: s.enabled, canPromote: s.canPromote, promoted: s.promoted });
    } catch {
    }
  }

  private sync(): void {
    const { native, fleet, progress, asks } = this.options;
    if (!native) return;
    const now = this.clock.now();
    const machines = fleet.snapshot().machines;
    this.entries = stepLive(this.entries, machines, progress?.snapshot() ?? NO_PROGRESS, now, asks?.snapshot() ?? NO_ASKS);
    const via = this.options.pushVia?.() ?? null;
    for (const key of [...this.posted.keys()]) {
      if (this.entries.has(key)) continue;
      this.posted.delete(key);
      native.liveEnd(key).catch(() => undefined);
    }
    for (const [key, entry] of this.entries) {
      const machine = machines.find((m) => m.machine.id === entry.machineId)?.machine;
      const notice = noticeOf(entry, now, machine ? aliasesOf(machine, via) : []);
      const shown = JSON.stringify({ ...notice, at: 0, keepMs: notice.ongoing ? 0 : entry.since });
      if (this.posted.get(key) === shown) continue;
      this.posted.set(key, shown);
      native.liveUpdate(notice).catch(() => undefined);
    }
    this.schedule(now);
  }

  private schedule(now: number): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    let due = Infinity;
    for (const entry of this.entries.values()) due = Math.min(due, endsAt(entry) ?? Infinity);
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
