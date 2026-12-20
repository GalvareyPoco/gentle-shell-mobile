import type { RelayMessage } from './protocol';

export type RequestErrorKind = 'host' | 'timeout' | 'closed' | 'not-connected' | 'unsupported';

export class RelayRequestError extends Error {
  readonly reply?: RelayMessage;

  constructor(
    message: string,
    readonly kind: RequestErrorKind,
    reply?: RelayMessage,
  ) {
    super(message);
    this.name = 'RelayRequestError';
    if (reply) this.reply = reply;
  }
}
