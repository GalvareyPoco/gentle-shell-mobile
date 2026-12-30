import { saveIn, sendWithFiles, type AttachedFile } from '../conversation/files';
import { followConversation } from '../conversation/follow';
import { LinkDownError, whenLive } from '../conversation/liveWait';
import { deliveredAs } from '../conversation/queuedPhotos';
import type { ConversationSession } from '../conversation/session';
import type { OutgoingImage } from '../conversation/types';
import type { RelayClient } from '../relay/client';
import type { Clock } from '../relay/clock';
import { notDone } from '../relay/errors';

export const READY_MS = 30_000;

export type Delivery = { kind: 'sent'; message: string } | { kind: 'notSent' | 'unsure'; reason: string };

export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export interface Goes {
  text: string;
  images: readonly OutgoingImage[];
  files: readonly AttachedFile[];
}

function shownTimes({ view }: ConversationSession, text: string, images: readonly OutgoingImage[]): number {
  const { items, agent } = view.transcript;
  return items.filter((item) => item.kind === 'user' && deliveredAs(item, { text, images: [...images] })).length + agent.queue.filter((queued) => queued.text === text).length;
}

export async function deliver(relay: RelayClient, sessionId: string, { text, images, files }: Goes, machine: string, clock: Clock): Promise<Delivery> {
  const { session, release } = followConversation(relay, sessionId);
  const wait = { clock, limitMs: READY_MS };
  let before = 0;
  let asked: string | null = null;
  const send = (message: string) =>
    whenLive(
      session,
      () => {
        before = shownTimes(session, message, images);
        asked = message;
        return images.length ? session.send(message, [...images]) : session.send(message);
      },
      wait,
    );
  const post = () => sendWithFiles(text, files, { save: saveIn(session, machine), send, left: () => false, clock, more: images.length > 0 });
  try {
    await whenLive(session, post, wait);
    return { kind: 'sent', message: asked ?? text };
  } catch (error) {
    const message = asked;
    if (message === null || notDone(error) || error instanceof LinkDownError) return { kind: 'notSent', reason: reasonOf(error) };
    const arrived = await whenLive(session, async () => shownTimes(session, message, images) > before, wait).catch(() => false);
    return arrived ? { kind: 'sent', message } : { kind: 'unsure', reason: reasonOf(error) };
  } finally {
    release();
  }
}
