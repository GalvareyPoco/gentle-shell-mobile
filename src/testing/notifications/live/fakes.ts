import type { GentleLiveModule, LiveLabels, LiveNativeState, LiveNotice, LiveStored } from '../../../../modules/gentle-unifiedpush';

export class FakeLive implements GentleLiveModule {
  current: LiveNativeState = { enabled: true, canPromote: true, promoted: true };
  readonly posted: LiveNotice[] = [];
  readonly ended: string[] = [];
  readonly lapsed: string[] = [];
  readonly calls: string[] = [];
  readonly holds: boolean[] = [];
  readonly wakes: number[] = [];
  readonly order: string[] = [];
  holding: 'takes' | 'refuses' | 'throws' = 'takes';
  liveHold?: (on: boolean) => Promise<boolean>;
  liveWake?: (ms: number) => Promise<void>;
  liveSetBackground?: (on: boolean) => Promise<void>;
  labels: LiveLabels | null = null;
  readonly replies = new Map<string, string>();
  stored: LiveStored[] = [];
  private readonly listeners = new Map<string, Set<(event: never) => void>>();

  static withBackground(): FakeLive {
    const live = new FakeLive();
    live.current = { ...live.current, background: true };
    live.liveHold = async (on) => {
      live.holds.push(on);
      live.order.push(`hold ${on}`);
      if (on && live.holding === 'throws') throw new Error('not allowed');
      return on && live.holding === 'takes';
    };
    live.liveWake = async (ms) => void live.wakes.push(ms);
    live.liveSetBackground = async (on) => {
      live.calls.push(`background ${on}`);
      live.current = { ...live.current, background: on };
    };
    return live;
  }

  async liveState() {
    return this.current;
  }
  async liveSetEnabled(on: boolean) {
    this.calls.push(`enabled ${on}`);
    this.current = { ...this.current, enabled: on };
  }
  async liveSetLabels(labels: LiveLabels) {
    this.labels = labels;
  }
  async liveUpdate(notice: LiveNotice) {
    this.posted.push(notice);
    this.order.push(`post ${notice.key}:${notice.state}`);
  }
  async liveEnd(key: string, lapsed = false) {
    this.ended.push(key);
    if (lapsed) this.lapsed.push(key);
  }
  async liveEntries() {
    return this.stored;
  }
  addListener(event: string, listener: (event: never) => void) {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener);
    this.listeners.set(event, set);
    return { remove: () => void set.delete(listener) };
  }
  emit(event: string, payload: object) {
    for (const l of [...(this.listeners.get(event) ?? [])]) (l as (e: object) => void)(payload);
  }
  push(stored: LiveStored) {
    this.stored = [...this.stored.filter((s) => s.key !== stored.key), stored];
    this.emit('onLivePush', { key: stored.key });
  }
  async liveTakeReply(questionId: string) {
    const text = this.replies.get(questionId) ?? null;
    this.replies.delete(questionId);
    return text;
  }
  async liveOpenSettings() {
    this.calls.push('settings');
  }
  short() {
    return this.posted.map((n) => `${n.key}:${n.state}`);
  }
}
