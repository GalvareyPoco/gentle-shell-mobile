import { failureReason } from '../shell/sidebar';
import type { SessionEntry } from '../relay/protocol';
import type { ConversationRelay } from './relayPort';

interface Sent {
  why: string | undefined;
  since: number | undefined;
  ran: boolean;
}

export class RetryOnce {
  private sent: Sent | null = null;
  private stopWatching: () => void = () => undefined;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly relay: ConversationRelay,
    private readonly session: string,
  ) {}

  spent = (): boolean => this.sent !== null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  spend(): void {
    if (this.sent) return;
    const entry = this.entry();
    this.sent = { why: entry && failureReason(entry), since: entry?.since, ran: false };
    this.stopWatching = this.relay.subscribe((message) => {
      if (message.type === 'sessions') this.look();
    });
    this.tell();
  }

  rearm(): void {
    this.stopWatching();
    this.stopWatching = () => undefined;
    this.sent = null;
    this.tell();
  }

  private entry(): SessionEntry | undefined {
    return this.relay.sessions?.find(({ id }) => id === this.session);
  }

  private look(): void {
    const { sent } = this;
    const entry = this.entry();
    if (!sent || !entry) return;
    const why = failureReason(entry);
    if (why === undefined) sent.ran = true;
    else if (sent.ran || why !== sent.why || (entry.since ?? 0) > (sent.since ?? 0)) this.rearm();
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

const bySession = new WeakMap<ConversationRelay, Map<string, RetryOnce>>();

export function retryOf(relay: ConversationRelay, session: string): RetryOnce {
  let map = bySession.get(relay);
  if (!map) bySession.set(relay, (map = new Map()));
  let retry = map.get(session);
  if (!retry) map.set(session, (retry = new RetryOnce(relay, session)));
  return retry;
}
