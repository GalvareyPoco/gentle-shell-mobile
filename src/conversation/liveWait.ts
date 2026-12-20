import { t } from '../i18n';
import type { Clock } from '../relay/clock';

export const WRITE_LIVE_LIMIT_MS = 5000;

export class LinkDownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LinkDownError';
  }
}

/** A write that was not sent: the session was not live within `WRITE_LIVE_LIMIT_MS`. Certain: nothing went out. */
export class LinkNotLiveError extends LinkDownError {
  constructor(readonly limitMs: number) {
    super(t('native.write.not_live', { seconds: Math.round(limitMs / 1000) }));
    this.name = 'LinkNotLiveError';
  }
}

export class WriteCancelledError extends LinkDownError {
  constructor() {
    super(t('native.write.cancelled'));
    this.name = 'WriteCancelledError';
  }
}

/** A cancel for the writes of one sheet or screen: once cancelled, a write still waiting is never sent. */
export class WriteCancel {
  private done = false;
  private readonly listeners = new Set<() => void>();

  get cancelled(): boolean {
    return this.done;
  }

  cancel(): void {
    if (this.done) return;
    this.done = true;
    for (const listener of [...this.listeners]) listener();
    this.listeners.clear();
  }

  onCancel(listener: () => void): () => void {
    if (this.done) {
      listener();
      return () => undefined;
    }
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}

export interface LiveSource {
  readonly view: { status: string; endedReason: string | null };
  subscribe(listener: () => void): () => void;
}

export interface LiveWaitOptions {
  clock: Clock;
  limitMs?: number;
  cancels?: readonly (WriteCancel | undefined)[];
}

export function whenLive<T>(source: LiveSource, send: () => Promise<T>, options: LiveWaitOptions): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: unknown = null;
    const offs: (() => void)[] = [];
    const finish = () => {
      settled = true;
      for (const off of offs.splice(0)) off();
      if (timer !== null) options.clock.clearTimeout(timer);
      timer = null;
    };
    const fail = (error: Error) => {
      if (settled) return;
      finish();
      reject(error);
    };
    const go = () => {
      if (settled) return;
      finish();
      let sent: Promise<T>;
      try {
        sent = send();
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      sent.then(resolve, reject);
    };
    const check = () => {
      const { status, endedReason } = source.view;
      if (status === 'live') go();
      else if (status === 'ended') fail(new LinkDownError(endedReason ?? t('native.write.session_ended')));
    };
    for (const cancel of options.cancels ?? []) {
      if (!cancel) continue;
      if (cancel.cancelled) return fail(new WriteCancelledError());
      offs.push(cancel.onCancel(() => fail(new WriteCancelledError())));
    }
    check();
    if (settled) return;
    offs.push(source.subscribe(check));
    if (options.limitMs !== undefined) {
      const limit = options.limitMs;
      timer = options.clock.setTimeout(() => fail(new LinkNotLiveError(limit)), limit);
    }
  });
}
