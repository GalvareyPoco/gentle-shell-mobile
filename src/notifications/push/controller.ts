import type { GentleUnifiedPushModule, PushDistributor } from '../../../modules/gentle-unifiedpush';
import { DEEP_LINK_SCHEME } from '../../discovery/links';
import { t } from '../../i18n';
import type { FleetSnapshot } from '../../machines/fleet';
import type { KeyValueStorage } from '../../machines/store';
import { systemClock, type Clock } from '../../relay/clock';
import { subscribeTheme, themeNow } from '../../theme/store';
import { notificationColor, pillColor } from '../look';
import type { TapTarget } from '../notifier';
import { PushApiError, pushApi, type Http, type PushFailure } from './api';
import { tapOfPushLink } from '../live/link';
import { phoneWebAddress } from './route';

export const PUSH_KEY = 'gentle-shell-mobile/push/v1';

export type PushError =
  | PushFailure
  | { kind: 'no-distributor' }
  | { kind: 'denied' }
  | { kind: 'no-address' }
  | { kind: 'no-endpoint' }
  /** The distributor's endpoint isn't https, which the machine refuses. */
  | { kind: 'not-https' }
  | { kind: 'unregistered' }
  /** Turned off, but the machine couldn't be told: it drops the endpoint at its next send (the push service says it is gone). */
  | { kind: 'left-subscribed' };

export interface PushState {
  supported: boolean;
  distributors: PushDistributor[];
  enabled: boolean;
  busy: boolean;
  machineId: string | null;
  address: string | null;
  distributor: string | null;
  endpoint: string | null;
  error: PushError | null;
}

interface Kept {
  enabled: boolean;
  machineId: string | null;
  address: string | null;
  distributor: string | null;
  endpoint: string | null;
}

export interface PushLinking {
  getInitialURL(): Promise<string | null | undefined>;
  addEventListener(type: 'url', listener: (event: { url: string }) => void): { remove(): void } | undefined;
}

export interface PushOptions {
  native: GentleUnifiedPushModule | null;
  storage: KeyValueStorage;
  http: Http;
  fleet: { snapshot(): FleetSnapshot; subscribe(listener: () => void): () => void };
  permission(): Promise<boolean>;
  linking?: PushLinking;
  onTap?(target: TapTarget): void;
  look?(): { color: string; accent: string; channel: string; channelDescription: string; scheme: string };
  endpointTimeoutMs?: number;
  clock?: Clock;
}

const ENDPOINT_TIMEOUT_MS = 30_000;
const ENDPOINT_LIMIT = 2048;

const OFF: Kept = { enabled: false, machineId: null, address: null, distributor: null, endpoint: null };

function readKept(raw: string | null): Kept | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof Kept, unknown>>;
    const text = (x: unknown) => (typeof x === 'string' && x !== '' ? x : null);
    return { enabled: v.enabled === true, machineId: text(v.machineId), address: text(v.address), distributor: text(v.distributor), endpoint: text(v.endpoint) };
  } catch {
    return null;
  }
}

class Refusal extends Error {
  constructor(readonly error: PushError) {
    super(error.kind);
  }
}

function errorOf(error: unknown): PushError {
  if (error instanceof Refusal) return error.error;
  if (error instanceof PushApiError) return error.failure;
  return { kind: 'failed', why: error instanceof Error ? error.message : String(error) };
}

function defaultLook() {
  const { theme } = themeNow();
  return { color: pillColor(theme), accent: notificationColor(theme), channel: t('native.notify.channel'), channelDescription: t('native.notify.channel_description'), scheme: DEEP_LINK_SCHEME };
}

export class PhonePush {
  private current: PushState;
  private kept: Kept = OFF;
  private readonly listeners = new Set<() => void>();
  private stops: (() => void)[] = [];
  private waiting: ((endpoint: string | null) => void) | null = null;
  /** Turning on or off now: the native events are this app's own doing. */
  private changing = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: PushOptions) {
    this.current = { supported: !!options.native, distributors: [], enabled: false, busy: false, machineId: null, address: null, distributor: null, endpoint: null, error: null };
  }

  state = (): PushState => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async start(): Promise<void> {
    const { native, linking } = this.options;
    if (linking) this.listenLinks(linking);
    if (!native) return;
    this.stops.push(subscribeTheme(() => this.applyLook()));
    const sub = (event: 'onEndpoint' | 'onUnregistered' | 'onFailed', listener: (e: { endpoint?: unknown }) => void) => {
      try {
        const s = native.addListener(event as 'onEndpoint', listener as (e: { endpoint: string }) => void);
        this.stops.push(() => s.remove());
      } catch {
      }
    };
    sub('onEndpoint', (e) => this.endpointGiven(typeof e.endpoint === 'string' ? e.endpoint : null));
    sub('onFailed', () => this.endpointGiven(null));
    sub('onUnregistered', () => this.dropped());
    this.kept = readKept(await this.options.storage.getItem(PUSH_KEY).catch(() => null)) ?? OFF;
    await this.refresh();
    this.applyLook();
    let endpoint: string | null = null;
    try {
      endpoint = (await native.state()).endpoint;
    } catch {
      endpoint = null;
    }
    const { enabled, machineId, address, distributor } = this.kept;
    this.set({ enabled, machineId, address, distributor, endpoint: enabled ? this.kept.endpoint : null });
    if (!enabled) return;
    if (!endpoint) await this.lost();
    else if (endpoint !== this.kept.endpoint) await this.replace(endpoint);
  }

  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
  }

  async refresh(): Promise<void> {
    const { native } = this.options;
    if (!native) return;
    try {
      this.set({ distributors: await native.distributors() });
    } catch {
      this.set({ distributors: [] });
    }
  }

  choose(distributor: string): void {
    if (this.current.enabled || this.current.busy) return;
    if (this.current.distributors.some((d) => d.id === distributor)) this.set({ distributor });
  }

  async enable(choice: { machineId: string; address: string; distributor: string }): Promise<void> {
    const { native } = this.options;
    if (!native || this.current.busy) return;
    const address = phoneWebAddress(choice.address);
    if (!address) return this.set({ error: { kind: 'no-address' } });
    this.set({ busy: true, error: null });
    this.changing = true;
    let registered = false;
    try {
      await this.refresh();
      if (!this.current.distributors.some((d) => d.id === choice.distributor)) throw new Refusal({ kind: 'no-distributor' });
      if (!(await this.options.permission())) throw new Refusal({ kind: 'denied' });
      const api = pushApi(address, this.options.http);
      await api.key();
      const given = this.nextEndpoint();
      registered = true;
      await native.register(choice.distributor, choice.machineId);
      const endpoint = await given;
      if (!endpoint) throw new Refusal({ kind: 'no-endpoint' });
      if (!endpoint.startsWith('https://') || endpoint.length > ENDPOINT_LIMIT) throw new Refusal({ kind: 'not-https' });
      const keys = (await native.state()).keys;
      if (!keys) throw new Refusal({ kind: 'no-endpoint' });
      await api.subscribe({ endpoint, keys });
      this.applyLook();
      await this.keep({ enabled: true, machineId: choice.machineId, address, distributor: choice.distributor, endpoint });
      this.set({ enabled: true, busy: false, machineId: choice.machineId, address, distributor: choice.distributor, endpoint, error: null });
    } catch (error) {
      this.waiting = null;
      if (registered) await native.unregister().catch(() => undefined);
      this.set({ enabled: false, busy: false, endpoint: null, error: errorOf(error) });
    } finally {
      this.changing = false;
    }
  }

  async disable(): Promise<void> {
    const { native } = this.options;
    if (!native || this.current.busy) return;
    this.set({ busy: true, error: null });
    this.changing = true;
    const { address, endpoint } = this.kept;
    let error: PushError | null = null;
    try {
      if (address && endpoint) await pushApi(address, this.options.http).unsubscribe(endpoint);
    } catch {
      error = { kind: 'left-subscribed' };
    }
    try {
      await native.unregister();
    } catch {
    }
    await this.keep({ ...this.kept, enabled: false, endpoint: null });
    this.set({ enabled: false, busy: false, endpoint: null, error });
    this.changing = false;
  }

  seen(key: string): boolean {
    if (!this.current.enabled || !this.options.native) return false;
    try {
      return this.options.native.wasShown(key);
    } catch {
      return false;
    }
  }

  mark(key: string): void {
    if (!this.current.enabled || !this.options.native) return;
    try {
      this.options.native.markShown(key);
    } catch {
      // Without the record, the other side may show it too.
    }
  }

  private nextEndpoint(): Promise<string | null> {
    return new Promise((resolve) => {
      const clock = this.options.clock ?? systemClock;
      const timer = clock.setTimeout(() => done(null), this.options.endpointTimeoutMs ?? ENDPOINT_TIMEOUT_MS);
      const done = (endpoint: string | null) => {
        clock.clearTimeout(timer);
        if (this.waiting === done) this.waiting = null;
        resolve(endpoint);
      };
      this.waiting = done;
    });
  }

  private endpointGiven(endpoint: string | null): void {
    if (this.waiting) {
      this.waiting(endpoint);
      return;
    }
    if (this.changing || !this.current.enabled) return;
    if (endpoint && endpoint !== this.kept.endpoint) void this.serial(() => this.replace(endpoint));
    else if (!endpoint) void this.serial(() => this.lost());
  }

  private dropped(): void {
    if (this.waiting) {
      this.waiting(null);
      return;
    }
    if (this.changing || !this.current.enabled) return;
    void this.serial(() => this.lost());
  }

  private serial(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(task, task);
    return this.queue;
  }

  /** A new endpoint: the old one unsubscribed (when the machine can be told), the new one subscribed. Kept only once taken. */
  private async replace(endpoint: string): Promise<void> {
    const { native } = this.options;
    const { address, endpoint: old } = this.kept;
    if (!native || !address) return;
    const api = pushApi(address, this.options.http);
    if (old) await api.unsubscribe(old).catch(() => undefined);
    try {
      if (!endpoint.startsWith('https://') || endpoint.length > ENDPOINT_LIMIT) throw new Refusal({ kind: 'not-https' });
      const keys = (await native.state()).keys;
      if (!keys) throw new Refusal({ kind: 'no-endpoint' });
      await api.subscribe({ endpoint, keys });
      await this.keep({ ...this.kept, endpoint });
      this.set({ endpoint, error: null });
    } catch (error) {
      this.set({ endpoint, error: errorOf(error) });
    }
  }

  private async lost(): Promise<void> {
    const { address, endpoint } = this.kept;
    if (address && endpoint) await pushApi(address, this.options.http).unsubscribe(endpoint).catch(() => undefined);
    await this.keep({ ...this.kept, enabled: false, endpoint: null });
    this.set({ enabled: false, endpoint: null, error: { kind: 'unregistered' } });
  }

  private listenLinks(linking: PushLinking): void {
    let live = true;
    const take = (url: string | null | undefined) => {
      if (!live || typeof url !== 'string' || !this.options.onTap) return;
      const target = tapOfPushLink(url, this.options.fleet.snapshot().machines);
      if (target) this.options.onTap(target);
    };
    linking.getInitialURL().then(take, () => undefined);
    const sub = linking.addEventListener('url', (event) => take(event?.url));
    this.stops.push(() => {
      live = false;
      sub?.remove();
    });
  }

  private applyLook(): void {
    const { native } = this.options;
    const look = this.options.look ?? defaultLook;
    if (!native) return;
    try {
      const l = look();
      native.setLook(l.color, l.accent, l.channel, l.channelDescription, l.scheme).catch(() => undefined);
    } catch {
    }
  }

  private async keep(kept: Kept): Promise<void> {
    this.kept = kept;
    await this.options.storage.setItem(PUSH_KEY, JSON.stringify(kept)).catch(() => undefined);
  }

  private set(part: Partial<PushState>): void {
    this.current = { ...this.current, ...part };
    for (const listener of [...this.listeners]) listener();
  }
}
