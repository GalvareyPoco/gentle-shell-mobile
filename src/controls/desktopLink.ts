import { t } from '../i18n';
import { retainConversation, sharedConversation } from '../conversation/follow';
import { systemClock, type Clock } from '../relay/clock';
import type { ConversationRelay } from '../conversation/relayPort';
import type { ConversationSession } from '../conversation/session';
import { LinkDownError, WRITE_LIVE_LIMIT_MS, WriteCancel, whenLive } from '../conversation/liveWait';
import { RelayRequestError } from '../relay/client';
import { checkDesktopMethod, DesktopRequestError, type ConfigWriteCapability, type DesktopMethod, type DesktopWriteMethod } from '../relay/desktop';
import type { RelayMessage } from '../relay/protocol';

export type LinkFailure = { kind: 'down' } | { kind: 'unserved' } | { kind: 'failed'; message: string };

export { LinkDownError, LinkNotLiveError, WriteCancel, WriteCancelledError, WRITE_LIVE_LIMIT_MS } from '../conversation/liveWait';

export interface DesktopLinkOptions {
  clock?: Clock;
}

export interface LinkWriteOptions {
  cancel?: WriteCancel;
}

export class DesktopLink {
  readonly conversation: ConversationSession;
  private release: (() => void) | null = null;
  private stopped = false;
  private readonly clock: Clock;
  /** Cancelled by `stop`: every wait still pending settles, and nothing it guarded is sent. */
  private readonly stopping = new WriteCancel();

  constructor(
    readonly relay: ConversationRelay,
    readonly session: string,
    options: DesktopLinkOptions = {},
  ) {
    this.conversation = sharedConversation(relay, session);
    this.clock = options.clock ?? systemClock;
  }

  get connected(): boolean {
    return this.relay.state === 'connected';
  }

  /** One Desktop request (a read, or a named write with no bound), once the session is followed and its snapshot came. */
  async request(method: DesktopMethod, params: Record<string, unknown> = {}): Promise<unknown> {
    checkDesktopMethod(method);
    return this.live(() => this.conversation.desktopRequest(method, params));
  }

  async write(method: DesktopWriteMethod, params: Record<string, unknown> = {}, options: LinkWriteOptions = {}): Promise<unknown> {
    checkDesktopMethod(method, 'writes');
    return this.live(() => this.conversation.desktopRequest(method, params), WRITE_LIVE_LIMIT_MS, options.cancel);
  }

  async configWrite(capability: ConfigWriteCapability, params: Record<string, unknown>, options: LinkWriteOptions & { confirm?(): void } = {}): Promise<unknown> {
    return this.live(
      () => {
        options.confirm?.();
        return this.conversation.desktopConfigWrite(capability, params);
      },
      WRITE_LIVE_LIMIT_MS,
      options.cancel,
    );
  }

  async command(command: Record<string, unknown>): Promise<RelayMessage> {
    return this.live(() => this.conversation.command(command));
  }

  async commandWrite(command: Record<string, unknown>, options: LinkWriteOptions & { timeout?: boolean } = {}): Promise<RelayMessage> {
    return this.live(() => (options.timeout === false ? this.conversation.command(command, { timeout: false }) : this.conversation.command(command)), WRITE_LIVE_LIMIT_MS, options.cancel);
  }

  reload(): void {
    this.conversation.reload();
  }

  /** Stop following the session (it stays attached while its tab follows it); every wait still pending is cancelled, unsent. */
  stop(): void {
    this.stopped = true;
    this.stopping.cancel();
    this.release?.();
    this.release = null;
  }

  /** `send` once the session is live (with `limitMs`, only within it), never after `stop` or `cancel`. */
  private live<T>(send: () => Promise<T>, limitMs?: number, cancel?: WriteCancel): Promise<T> {
    if (this.stopped) return Promise.reject(new LinkDownError('stopped'));
    if (!this.connected) return Promise.reject(new LinkDownError(t('native.write.not_connected')));
    this.release ??= retainConversation(this.relay, this.conversation);
    return whenLive(this.conversation, send, { clock: this.clock, limitMs, cancels: [this.stopping, cancel] });
  }
}

export function linkFailure(error: unknown, link: Pick<DesktopLink, 'connected'>): LinkFailure {
  if (error instanceof LinkDownError || !link.connected) return { kind: 'down' };
  if (error instanceof DesktopRequestError && error.code === 'unsupported_method') return { kind: 'unserved' };
  if (error instanceof RelayRequestError && error.kind === 'host' && /unknown message type/.test(error.message)) return { kind: 'unserved' };
  if (error instanceof RelayRequestError && error.kind === 'closed') return { kind: 'down' };
  return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
}
