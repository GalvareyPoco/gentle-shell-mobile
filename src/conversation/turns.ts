import type { ConversationRelay } from './relayPort';

export interface LeftTurn {
  startedAt: number;
  awayAt: number;
  watched: boolean;
}

export function turnBegan(messages: unknown): number | null {
  const all = (Array.isArray(messages) ? messages : []) as ({ role?: unknown; stopReason?: unknown; timestamp?: unknown } | null)[];
  const ends = (at: number) => all[at]?.role === 'assistant' && all[at]?.stopReason !== 'toolUse';
  let first = all.length - 1;
  while (first > 0 && !ends(first - 1)) first--;
  const began = all[first]?.timestamp;
  return typeof began === 'number' && began > 0 ? began : null;
}

export class TurnKeeper {
  private left: LeftTurn | null = null;
  private stopWatching: () => void = () => undefined;

  get kept(): LeftTurn | null {
    return this.left;
  }

  keep(relay: ConversationRelay, session: string, startedAt: number, awayAt: number): void {
    this.forget();
    const left: LeftTurn = { startedAt, awayAt, watched: relay.state === 'connected' };
    const offs = [
      relay.subscribe((message) => {
        if (message.type !== 'sessions') return;
        const state = relay.sessions?.find(({ id }) => id === session)?.state;
        if (state !== 'working' && state !== 'waiting') this.forget();
      }),
      relay.onState((state) => {
        if (state !== 'connected') left.watched = false;
      }),
    ];
    this.left = left;
    this.stopWatching = () => offs.forEach((off) => off());
  }

  forget(): void {
    this.stopWatching();
    this.stopWatching = () => undefined;
    this.left = null;
  }
}

const bySession = new WeakMap<ConversationRelay, Map<string, TurnKeeper>>();

export function turnKeeperOf(relay: ConversationRelay, session: string): TurnKeeper {
  let map = bySession.get(relay);
  if (!map) bySession.set(relay, (map = new Map()));
  let keeper = map.get(session);
  if (!keeper) map.set(session, (keeper = new TurnKeeper()));
  return keeper;
}
