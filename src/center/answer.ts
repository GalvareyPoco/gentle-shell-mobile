import { followConversation } from '../conversation/follow';
import { LinkDownError, whenLive } from '../conversation/liveWait';
import type { ConversationSession } from '../conversation/session';
import type { AnswerPayload } from '../conversation/types';
import type { RelayClient } from '../relay/client';
import type { Clock } from '../relay/clock';
import { READY_MS, reasonOf } from './deliver';

export type Reply = { kind: 'sent' } | { kind: 'over' | 'unconfirmed' } | { kind: 'failed' | 'unsure'; reason: string };

export type WordsReply = (Reply | { kind: 'again' | 'lost' | 'kept' }) & {
  line?: string;
};

class QuestionOver extends Error {}

const waits = ({ view }: ConversationSession, id: string): boolean => view.transcript.questions.some((question) => question.id === id && question.state === 'open');

async function reply(session: ConversationSession, id: string, payload: AnswerPayload, clock: Clock): Promise<Reply> {
  const wait = { clock, limitMs: READY_MS };
  try {
    await whenLive(
      session,
      () => {
        if (!waits(session, id)) throw new QuestionOver();
        return session.answer(id, payload);
      },
      wait,
    );
    return { kind: 'sent' };
  } catch (error) {
    if (error instanceof QuestionOver) return { kind: 'over' };
    const reason = reasonOf(error);
    if (error instanceof LinkDownError) return { kind: 'failed', reason };
    const still = await whenLive(session, async () => waits(session, id), wait).catch(() => null);
    if (still === null) return { kind: 'unconfirmed' };
    return { kind: still ? 'failed' : 'unsure', reason };
  }
}

export async function answerQuestion(relay: RelayClient, sessionId: string, id: string, payload: AnswerPayload, clock: Clock): Promise<Reply> {
  const { session, release } = followConversation(relay, sessionId);
  try {
    return await reply(session, id, payload, clock);
  } finally {
    release();
  }
}

export interface WordsWait {
  onWaiting(stop: (why: 'kept' | 'lost') => void): void;
}

type Asked = { id: string } | { kind: 'again' | 'lost' | 'kept' };

function lineAsked(session: ConversationSession, list: { id: string; title: string }, wait: WordsWait): Promise<Asked> {
  return new Promise((resolve) => {
    let ran = false;
    let off = () => {};
    const end = (asked: Asked) => {
      off();
      resolve(asked);
    };
    const look = () => {
      const { status, transcript } = session.view;
      if (status === 'ended') return end({ kind: 'lost' });
      if (status !== 'live') return;
      const asks = transcript.questions.find((question) => question.state !== 'answered');
      if (!asks) {
        if (ran && !transcript.agent.working) return end({ kind: 'lost' });
        ran ||= transcript.agent.working;
      } else if (asks.id === list.id) end({ kind: 'again' });
      else end(asks.kind === 'input' && asks.title === list.title ? { id: asks.id } : { kind: 'lost' });
    };
    off = session.subscribe(look);
    wait.onWaiting((why) => end({ kind: why }));
    look();
  });
}

export async function answerInWords(relay: RelayClient, sessionId: string, id: string, own: string, text: string, clock: Clock, wait: WordsWait): Promise<WordsReply> {
  const { session, release } = followConversation(relay, sessionId);
  let title = '';
  const keepTitle = () => {
    title = session.view.transcript.questions.find((question) => question.id === id)?.title ?? title;
  };
  const off = session.subscribe(keepTitle);
  keepTitle();
  try {
    const chose = await reply(session, id, { value: own }, clock);
    if (chose.kind !== 'sent' && chose.kind !== 'unsure') return chose;
    const asked = await lineAsked(session, { id, title }, wait);
    if ('kind' in asked) return asked;
    const gave = await reply(session, asked.id, { value: text }, clock);
    return gave.kind === 'over' ? { kind: 'lost' } : { ...gave, line: asked.id };
  } finally {
    off();
    release();
  }
}
