import { createHandoff } from '../../state/handoff';
import type { OpenAsk } from './model';

export { askKindOf, type AskKind, type OpenAsk } from './model';

const asks = createHandoff<OpenAsk>({ same: (was, next) => was.questionId === next.questionId && was.kind === next.kind });

export function setOpenAsk(key: string, ask: { questionId: string; kind: OpenAsk['kind'] } | null): void {
  if (ask) asks.set(key, { questionId: ask.questionId, kind: ask.kind });
  else asks.clear(key);
}

export function asksNow(): ReadonlyMap<string, OpenAsk> {
  return asks.snapshot();
}

export function subscribeAsks(listener: () => void): () => void {
  return asks.subscribe(listener);
}
