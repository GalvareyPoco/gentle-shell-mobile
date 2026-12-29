import type { GentleUnifiedPushModule, PushDistributor, PushLook, PushNativeState, PushSubscriptionRemove } from '../../../../modules/gentle-unifiedpush';
import type { FleetSnapshot, MachineView } from '../../../machines/fleet';
import { NO_CAPABILITIES } from '../../../relay/capabilities';
import type { Http, HttpRequest } from '../../../notifications/push/api';

export const NTFY: PushDistributor = { id: 'io.heckel.ntfy', label: 'ntfy' };
export const KEYS = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
export const ENDPOINT = 'https://ntfy.sh/upAbC123?up=1';

type Listener = (event: never) => void;

export class FakeUnifiedPush implements GentleUnifiedPushModule {
  list: PushDistributor[] = [NTFY];
  current: PushNativeState = { distributor: null, endpoint: null, keys: null };
  answer: { endpoint: string } | 'failed' | 'silent' = { endpoint: ENDPOINT };
  readonly calls: string[] = [];
  readonly shown = new Set<string>();
  look: PushLook | null = null;
  private readonly listeners = new Map<string, Set<Listener>>();

  async distributors() {
    return this.list;
  }
  async state() {
    return this.current;
  }
  async register(distributor: string, via: string) {
    this.calls.push(`register ${distributor} ${via}`);
    this.current = { ...this.current, distributor, keys: this.current.keys ?? KEYS };
    const answer = this.answer;
    if (answer === 'silent') return;
    queueMicrotask(() => {
      if (answer === 'failed') this.emit('onFailed', {});
      else this.newEndpoint(answer.endpoint);
    });
  }
  async unregister() {
    this.calls.push('unregister');
    this.current = { ...this.current, endpoint: null, keys: null };
  }
  async setLook(color: string, accent: string, channel: string, channelDescription: string, scheme: string) {
    this.look = { color, accent, channel, channelDescription, scheme };
  }
  wasShown(key: string) {
    return this.shown.has(key);
  }
  markShown(key: string) {
    this.shown.add(key);
  }
  addListener(event: string, listener: Listener): PushSubscriptionRemove {
    const set = this.listeners.get(event) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(event, set);
    return { remove: () => set.delete(listener) };
  }
  newEndpoint(endpoint: string) {
    this.current = { ...this.current, endpoint };
    this.emit('onEndpoint', { endpoint });
  }
  dropped() {
    this.current = { ...this.current, endpoint: null };
    this.emit('onUnregistered', {});
  }
  emit(event: string, payload: object) {
    for (const l of [...(this.listeners.get(event) ?? [])]) (l as (e: object) => void)(payload);
  }
  listening(event: string) {
    return this.listeners.get(event)?.size ?? 0;
  }
}

export interface Seen {
  method: string;
  url: string;
  body: unknown;
  headers: Record<string, string>;
}

export function fakeHttp(respond: (req: Seen) => { status: number; body?: unknown } | 'network' = defaultRespond) {
  const requests: Seen[] = [];
  const http: Http = async (req: HttpRequest) => {
    const seen: Seen = { method: req.method, url: req.url, headers: req.headers, body: req.body === undefined ? undefined : JSON.parse(req.body) };
    requests.push(seen);
    const answer = respond(seen);
    if (answer === 'network') throw new TypeError('Network request failed');
    return { status: answer.status, text: async () => (answer.body === undefined ? '' : JSON.stringify(answer.body)) };
  };
  return { http, requests, short: () => requests.map((r) => [r.method, r.url, r.body]) };
}

export function defaultRespond(req: Seen): { status: number; body?: unknown } {
  if (req.method === 'GET') return { status: 200, body: { key: 'B'.repeat(87), subscribed: false } };
  return { status: 200, body: { ok: true } };
}

export function machineView(id: string, host: string, extra: Partial<MachineView> = {}): MachineView {
  return { machine: { id, name: id, host, port: 47471 }, state: 'connected', sessions: [], listed: true, reason: null, capabilities: NO_CAPABILITIES, via: null, unreachable: [], ...extra };
}

export function fakeFleet(machines: MachineView[]) {
  let snapshot: FleetSnapshot = { machines };
  const listeners = new Set<() => void>();
  return {
    snapshot: () => snapshot,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    set(next: MachineView[]) {
      snapshot = { machines: next };
      for (const l of [...listeners]) l();
    },
  };
}

export function fakeLinking(initial: string | null = null) {
  const listeners = new Set<(event: { url: string }) => void>();
  return {
    getInitialURL: async () => initial,
    addEventListener: (_type: 'url', listener: (event: { url: string }) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
    open(url: string) {
      for (const l of [...listeners]) l({ url });
    },
  };
}
