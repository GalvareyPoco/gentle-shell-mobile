// Approve and Deny on a notification never answer by themselves: they open the session with the
// choice prefilled for the person to send.

import { createHandoff } from '../state/handoff';
import { ANSWER_TTL_MS } from './live/model';
import type { TapAnswer } from './notifier';

export { ANSWER_TTL_MS };

const pending = createHandoff<TapAnswer>({ ttlMs: ANSWER_TTL_MS });

const keyOf = (machineId: string, sessionId: string) => `${machineId}/${sessionId}`;

export function keepPendingAnswer(machineId: string, sessionId: string, answer: TapAnswer, now = Date.now()): void {
  pending.set(keyOf(machineId, sessionId), answer, now);
}

export function takePendingAnswer(machineId: string, sessionId: string, now = Date.now()): TapAnswer | null {
  return pending.take(keyOf(machineId, sessionId), now);
}

export function takePendingAnswerFor(machineId: string, sessionId: string, questionId: string, now = Date.now()): TapAnswer | null {
  return pending.take(keyOf(machineId, sessionId), now, (answer) => answer.questionId === questionId);
}
