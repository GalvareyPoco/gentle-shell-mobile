import type { GentleLiveModule, LiveLabels, LiveNativeState, LiveNotice, LiveStored } from '../../../../modules/gentle-unifiedpush';

export class FakeLive implements GentleLiveModule {
  current: LiveNativeState = { enabled: true, canPromote: true, promoted: true };
  readonly posted: LiveNotice[] = [];
  readonly ended: string[] = [];
  readonly calls: string[] = [];
  labels: LiveLabels | null = null;
  readonly replies = new Map<string, string>();
  stored: LiveStored[] = [];
  private readonly pushListeners = new Set<(event: { key: string }) => void>();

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
  }
  async liveEnd(key: string) {
    this.ended.push(key);
  }
  async liveEntries() {
    return this.stored;
  }
  addListener(_event: 'onLivePush', listener: (event: { key: string }) => void) {
    this.pushListeners.add(listener);
    return { remove: () => this.pushListeners.delete(listener) };
  }
  push(stored: LiveStored) {
    this.stored = [...this.stored.filter((s) => s.key !== stored.key), stored];
    for (const l of [...this.pushListeners]) l({ key: stored.key });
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
