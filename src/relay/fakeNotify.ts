import { NOTIFY_WORDS } from './fakeTools';
import type { RelayMessage } from './protocol';

export interface FakeNotifyOptions {
  owner?: boolean;
  paired?: boolean;
  ntfy?: { url: string; token?: string | null } | null;
  pushPhones?: number;
  testError?: string | null;
}

export class FakeNotify {
  owner: boolean;
  paired: boolean;
  ntfy: { url: string; token: string | null } | null;
  pushPhones: number;
  testError: string | null;
  readonly tests: string[] = [];

  constructor(options: FakeNotifyOptions = {}) {
    this.owner = options.owner ?? true;
    this.paired = options.paired ?? false;
    this.ntfy = options.ntfy ? { url: options.ntfy.url, token: options.ntfy.token ?? null } : null;
    this.pushPhones = options.pushPhones ?? 0;
    this.testError = options.testError ?? null;
  }

  status(): RelayMessage {
    return { type: 'notify', ntfy: this.ntfy ? { url: this.ntfy.url, tokenSet: this.ntfy.token !== null } : null, pushPhones: this.pushPhones };
  }

  handle(message: RelayMessage, deliver: (answer: RelayMessage) => void): void {
    if (this.paired) return deliver({ type: 'error', message: NOTIFY_WORDS.paired });
    if (!this.owner) return deliver({ type: 'error', message: NOTIFY_WORDS.notOwner });
    if (message.type === 'notify_test') {
      const channel = String(message.channel);
      if (channel !== 'ntfy' && channel !== 'push') return deliver({ type: 'error', message: NOTIFY_WORDS.badChannel });
      this.tests.push(channel);
      const error = channel === 'ntfy' && !this.ntfy ? NOTIFY_WORDS.noNtfy : this.testError;
      setTimeout(() => deliver({ type: 'notify_tested', channel, ok: error === null, error }), 0);
      return;
    }
    if ('ntfy' in message) {
      const ntfy = message.ntfy as RelayMessage | null;
      if (ntfy === null) this.ntfy = null;
      else {
        const url = String(ntfy.url);
        const token = 'token' in ntfy ? ((ntfy.token as string | null) || null) : this.ntfy?.url === url ? this.ntfy.token : null;
        this.ntfy = { url, token };
      }
    }
    deliver(this.status());
  }
}
