import type { ConversationRelay } from './relayPort';
import { QueuedPhotos } from './queuedPhotos';
import { ConversationSession } from './session';

interface Entry {
  session: ConversationSession;
  users: number;
}

const followed = new WeakMap<ConversationRelay, Map<string, Entry>>();

const photos = new WeakMap<ConversationRelay, Map<string, QueuedPhotos>>();

function photosOf(relay: ConversationRelay, id: string): QueuedPhotos {
  let map = photos.get(relay);
  if (!map) photos.set(relay, (map = new Map()));
  let kept = map.get(id);
  if (!kept) map.set(id, (kept = new QueuedPhotos()));
  return kept;
}

function entries(relay: ConversationRelay): Map<string, Entry> {
  let map = followed.get(relay);
  if (!map) followed.set(relay, (map = new Map()));
  return map;
}

export function sharedConversation(relay: ConversationRelay, id: string): ConversationSession {
  const map = entries(relay);
  let entry = map.get(id);
  if (!entry) map.set(id, (entry = { session: new ConversationSession({ relay, session: id, photos: photosOf(relay, id) }), users: 0 }));
  return entry.session;
}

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
