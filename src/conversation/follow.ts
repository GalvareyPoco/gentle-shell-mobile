// One follower per session per relay connection: the host refuses a second attach on the same
// connection.

import type { ConversationRelay } from './relayPort';
import { ConversationSession } from './session';

interface Entry {
  session: ConversationSession;
  users: number;
}

const followed = new WeakMap<ConversationRelay, Map<string, Entry>>();

function entries(relay: ConversationRelay): Map<string, Entry> {
  let map = followed.get(relay);
  if (!map) followed.set(relay, (map = new Map()));
  return map;
}

export function sharedConversation(relay: ConversationRelay, id: string): ConversationSession {
  const map = entries(relay);
  let entry = map.get(id);
  if (!entry) map.set(id, (entry = { session: new ConversationSession({ relay, session: id }), users: 0 }));
  return entry.session;
}

/**
 * Follow `session` (from `sharedConversation`): it starts with its first follower; `release` stops
 * it (detaches) once the last one leaves.
 */
export function retainConversation(relay: ConversationRelay, session: ConversationSession): () => void {
  const map = entries(relay);
  let entry = map.get(session.session);
  if (!entry || entry.session !== session) {
    if (entry && entry.users > 0) {
      return retainConversation(relay, entry.session);
    }
    map.set(session.session, (entry = { session, users: 0 }));
  }
  const held = entry;
  held.users++;
  held.session.start();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    held.users--;
    if (held.users > 0) return;
    held.session.stop();
    if (map.get(session.session) === held) map.delete(session.session);
  };
}

export function followConversation(relay: ConversationRelay, id: string): { session: ConversationSession; release(): void } {
  const session = sharedConversation(relay, id);
  return { session, release: retainConversation(relay, session) };
}
