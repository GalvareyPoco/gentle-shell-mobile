import { notDone } from '../relay/errors';
import type { RelayMessage } from '../relay/protocol';
import type { ConversationRelay } from './relayPort';
import type { OutgoingImage, QueuedMessage, UserItem } from './types';

interface Sent {
  text: string;
  images: readonly OutgoingImage[];
}

const MAX_SENT = 50;

export function deliveredAs(item: Pick<UserItem, 'text' | 'images'>, { text, images }: Pick<QueuedMessage, 'text' | 'images'>): boolean {
  return item.text === text || (!!images?.length && item.images.length > 0 && item.text.startsWith(`${text}\n\n`));
}

export class QueuedPhotos {
  listed: QueuedMessage[] = [];
  private sent: Sent[] = [];
  private settled = false;

  add(text: string, images: readonly OutgoingImage[]): () => void {
    const entry = { text, images };
    this.sent = [...this.sent, entry].slice(-MAX_SENT);
    return () => {
      this.sent = this.sent.filter((s) => s !== entry);
    };
  }

  queueing(text: string, images: readonly OutgoingImage[], send: () => Promise<RelayMessage>): Promise<RelayMessage> {
    const forget = this.add(text, images);
    const sent = send();
    sent.then(
      (record) => {
        if ((record.data as { disposition?: unknown } | undefined)?.disposition === 'handled') forget();
      },
      (error: unknown) => {
        if (notDone(error)) forget();
      },
    );
    return sent;
  }

  delivered(item: Pick<UserItem, 'text' | 'images'>): void {
    const at = this.sent.findIndex((s) => deliveredAs(item, s));
    if (at >= 0) this.sent.splice(at, 1);
  }

  settle(): void {
    this.settled = true;
  }

  begin(): void {
    if (this.settled) this.clear();
  }

  clear(): void {
    this.sent = [];
    this.settled = false;
  }

  claim(messages: readonly QueuedMessage[]): QueuedMessage[] {
    const out = [...messages];
    for (let i = out.length - 1; i >= 0; i--) {
      const at = this.sent.map((s) => s.text).lastIndexOf(out[i].text);
      if (at >= 0) out[i] = { ...out[i], images: this.sent.splice(at, 1)[0].images };
    }
    return out;
  }
}

const byRelay = new WeakMap<ConversationRelay, Map<string, QueuedPhotos>>();
const byPlace = new Map<string, Map<string, QueuedPhotos>>();

function sessionsOf(relay: ConversationRelay): Map<string, QueuedPhotos> {
  const place = relay.host === undefined ? null : `${relay.host}:${relay.port}`;
  const known = place === null ? byRelay.get(relay) : byPlace.get(place);
  if (known) return known;
  const map = new Map<string, QueuedPhotos>();
  if (place === null) byRelay.set(relay, map);
  else byPlace.set(place, map);
  return map;
}

export function queuedPhotosOf(relay: ConversationRelay, session: string): QueuedPhotos {
  const map = sessionsOf(relay);
  let photos = map.get(session);
  if (!photos) map.set(session, (photos = new QueuedPhotos()));
  return photos;
}
