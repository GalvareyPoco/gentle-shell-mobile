import { followConversation } from '../conversation/follow';
import { LinkDownError, whenLive } from '../conversation/liveWait';
import type { ConversationSession } from '../conversation/session';
import type { RelayClient } from '../relay/client';
import type { Clock } from '../relay/clock';
import { notDone } from '../relay/errors';

export const READY_MS = 30_000;

export type Delivery = { kind: 'sent' } | { kind: 'notSent' | 'unsure'; reason: string };

export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function shownTimes({ view }: ConversationSession, text: string): number {
  const { items, agent } = view.transcript;
  return items.filter((item) => item.kind === 'user' && item.text === text).length + agent.queue.filter((queued) => queued.text === text).length;
}

export async function deliver(relay: RelayClient, sessionId: string, text: string, clock: Clock): Promise<Delivery> {
  const { session, release } = followConversation(relay, sessionId);
  const wait = { clock, limitMs: READY_MS };
  let before = 0;
  try {
    await whenLive(
      session,
      () => {
        before = shownTimes(session, text);
        return session.send(text);
      },
      wait,
    );
    return { kind: 'sent' };
  } catch (error) {
    if (notDone(error) || error instanceof LinkDownError) return { kind: 'notSent', reason: reasonOf(error) };
    const arrived = await whenLive(session, async () => shownTimes(session, text) > before, wait).catch(() => false);
    return arrived ? { kind: 'sent' } : { kind: 'unsure', reason: reasonOf(error) };
  } finally {
    release();
  }
}
