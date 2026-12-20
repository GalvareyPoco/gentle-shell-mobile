import type { GentleLiveModule, LiveLabels, LiveNativeState, LiveNotice } from '../../../../modules/gentle-unifiedpush';

export class FakeLive implements GentleLiveModule {
  current: LiveNativeState = { enabled: true, canPromote: true, promoted: true };
  readonly posted: LiveNotice[] = [];
  readonly ended: string[] = [];
  readonly calls: string[] = [];
  labels: LiveLabels | null = null;
  readonly replies = new Map<string, string>();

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
