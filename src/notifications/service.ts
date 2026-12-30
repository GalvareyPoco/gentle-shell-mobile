import { AppState } from 'react-native';

import type { FleetSnapshot } from '../machines/fleet';
import type { KeyValueStorage } from '../machines/store';
import type { TabsState } from '../state/tabs';
import { keepPendingAnswer } from './answers';
import type { Notifier, TapTarget } from './notifier';
import { changeState, dedupeKey } from './push/route';
import { changes, KINDS, notificationOf, statesOf, type Change, type States } from './transitions';

export const NOTIFICATIONS_KEY = 'gentle-shell-mobile/notifications/v1';

export interface NotificationsState {
  enabled: boolean;
  denied: boolean;
  busy: boolean;
  error: string | null;
  kinds: Readonly<Record<Change, boolean>>;
}

export const ALL_KINDS: NotificationsState['kinds'] = { 'needs-you': true, failed: true, finished: true };

export interface PhoneNotificationsOptions {
  fleet: { snapshot(): FleetSnapshot; subscribe(listener: () => void): () => void };
  tabs: { snapshot(): TabsState };
  storage: KeyValueStorage;
  notifier: Notifier;
  foreground?: () => boolean;
}

export interface ShownLedger {
  seen(key: string): boolean;
  mark(key: string): void;
}

const appActive = () => AppState.currentState === 'active';

export class PhoneNotifications {
  private current: NotificationsState = { enabled: false, denied: false, busy: false, error: null, kinds: ALL_KINDS };
  private readonly listeners = new Set<() => void>();
  private before: States = new Map();
  private stops: (() => void)[] = [];
  private handler: ((target: TapTarget) => void) | null = null;
  private pendingTap: TapTarget | null = null;
  private readonly foreground: () => boolean;
  private ledger: ShownLedger | null = null;

  constructor(readonly options: PhoneNotificationsOptions) {
    this.foreground = options.foreground ?? appActive;
  }

  async start(): Promise<void> {
    const { fleet, notifier } = this.options;
    this.before = statesOf(fleet.snapshot().machines);
    this.stops.push(fleet.subscribe(() => this.fleetChanged()));
    if (!(await this.readKept())) return;
    this.listenTaps();
    try {
      const permission = await notifier.permission();
      if (permission === 'granted') {
        await notifier.prepare();
        this.set({ enabled: true, denied: false });
      } else {
        this.set({ enabled: false, denied: permission === 'denied' });
        await this.keep(false);
      }
    } catch {
      this.set({ enabled: false });
    }
  }

  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.listeningTaps = false;
    this.handler = null;
  }

  state = (): NotificationsState => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async setEnabled(on: boolean): Promise<void> {
    if (!on) {
      this.set({ enabled: false, error: null });
      await this.keep(false);
      return;
    }
    const { notifier } = this.options;
    this.set({ busy: true, error: null });
    this.listenTaps();
    try {
      await notifier.prepare();
      const permission = await notifier.request();
      const granted = permission === 'granted';
      this.set({ enabled: granted, denied: !granted, busy: false });
      await this.keep(granted);
    } catch (error) {
      this.set({ enabled: false, busy: false, error: error instanceof Error ? error.message : String(error) });
      await this.keep(false);
    }
  }

  async setKind(kind: Change, on: boolean): Promise<void> {
    this.set({ kinds: { ...this.current.kinds, [kind]: on } });
    await this.keep(this.current.enabled);
  }

  routeTaps(handler: (target: TapTarget) => void): () => void {
    this.handler = handler;
    const waiting = this.pendingTap;
    this.pendingTap = null;
    if (waiting) handler(waiting);
    return () => {
      if (this.handler === handler) this.handler = null;
    };
  }

  setDedupe(ledger: ShownLedger | null): void {
    this.ledger = ledger;
  }

  tap(target: TapTarget): void {
    this.tapped(target);
  }

  private listeningTaps = false;

  private listenTaps(): void {
    if (this.listeningTaps) return;
    this.listeningTaps = true;
    try {
      this.stops.push(this.options.notifier.onTap((target) => this.tapped(target)));
    } catch {
    }
  }

  private tapped(target: TapTarget): void {
    if (!this.options.fleet.snapshot().machines.some((m) => m.machine.id === target.machineId)) return;
    if (target.answer) keepPendingAnswer(target.machineId, target.sessionId, target.answer);
    if (this.handler) this.handler(target);
    else this.pendingTap = target;
  }

  private fleetChanged(): void {
    const after = statesOf(this.options.fleet.snapshot().machines, this.before);
    const found = changes(this.before, after);
    this.before = after;
    if (!this.current.enabled) return;
    const shown = this.foreground() ? this.options.tabs.snapshot().active : null;
    for (const { key, seen, change } of found) {
      if (!this.current.kinds[change]) continue;
      const once = dedupeKey(seen.sessionId, changeState(change));
      if (this.ledger?.seen(once)) continue;
      this.ledger?.mark(once);
      if (key === shown) continue;
      this.options.notifier.present(notificationOf(seen, change)).catch(() => undefined);
    }
  }

  private async readKept(): Promise<boolean> {
    try {
      const raw = await this.options.storage.getItem(NOTIFICATIONS_KEY);
      if (!raw) return false;
      const { enabled, off } = JSON.parse(raw) as { enabled?: unknown; off?: unknown };
      if (Array.isArray(off)) this.set({ kinds: { ...ALL_KINDS, ...Object.fromEntries(KINDS.filter((kind) => off.includes(kind)).map((kind) => [kind, false])) } });
      return enabled === true;
    } catch {
      return false;
    }
  }

  private async keep(enabled: boolean): Promise<void> {
    const off = KINDS.filter((kind) => !this.current.kinds[kind]);
    await this.options.storage.setItem(NOTIFICATIONS_KEY, JSON.stringify(off.length ? { enabled, off } : { enabled })).catch(() => undefined);
  }

  private set(part: Partial<NotificationsState>): void {
    this.current = { ...this.current, ...part };
    for (const listener of [...this.listeners]) listener();
  }
}
