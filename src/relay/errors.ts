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

export function unanswered(error: unknown): boolean {
  return error instanceof RelayRequestError && error.kind !== 'host';
}

export function notDone(error: unknown): boolean {
  return error instanceof RelayRequestError && (error.kind === 'host' || error.kind === 'unsupported' || error.kind === 'not-connected');
}
