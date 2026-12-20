import type { RelayClient } from '../relay/client';
import type { TerminalSession } from './session';

const followed = new WeakMap<RelayClient, Map<string, TerminalSession>>();
const opening = new WeakMap<RelayClient, Map<string, { session: TerminalSession; stop(): void }>>();

function openingOf(client: RelayClient): Map<string, { session: TerminalSession; stop(): void }> {
  let map = opening.get(client);
  if (!map) opening.set(client, (map = new Map()));
  return map;
}

/** Hold a shell still opening under `slot`, its screen gone. */
export function holdOpening(client: RelayClient, slot: string, session: TerminalSession, onTerminal: (terminal: string) => void): void {
  const map = openingOf(client);
  const settle = () => {
    if (session.state === 'opening' || map.get(slot)?.session !== session) return;
    stop();
    map.delete(slot);
    const live = session.state === 'attached' || session.state === 'detached' || session.state === 'attaching';
    if (live && session.terminal) {
      follow(client, session);
      onTerminal(session.terminal);
    } else {
      session.dispose();
    }
  };
  const stop = session.onChange(settle);
  map.set(slot, { session, stop });
}

/** The shell held under `slot` while it opens, taken back by a screen shown again. */
export function takeOpening(client: RelayClient, slot: string): TerminalSession | undefined {
  const map = openingOf(client);
  const held = map.get(slot);
  if (!held) return undefined;
  held.stop();
  map.delete(slot);
  return held.session;
}

function of(client: RelayClient): Map<string, TerminalSession> {
  let map = followed.get(client);
  if (!map) followed.set(client, (map = new Map()));
  return map;
}

/** A followed shell still worth showing (attached, or waiting to re-attach). */
export function followedSession(client: RelayClient, terminal: string): TerminalSession | undefined {
  const session = of(client).get(terminal);
  if (session && (session.state === 'attached' || session.state === 'detached' || session.state === 'attaching')) return session;
  if (session) forget(client, terminal);
  return undefined;
}

export function follow(client: RelayClient, session: TerminalSession): void {
  if (session.terminal) of(client).set(session.terminal, session);
}

/** Stop following a shell (it ended, or was closed). */
export function forget(client: RelayClient, terminal: string): void {
  const session = of(client).get(terminal);
  session?.dispose();
  of(client).delete(terminal);
}
