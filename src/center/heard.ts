import { useEffect, useState } from 'react';

import { modelWithoutImages } from '../controls/controls';
import { followConversation } from '../conversation/follow';
import type { ConversationView } from '../conversation/session';
import { liveRun, liveTitle, stepNow } from '../conversation/steps';
import type { Item, UserItem } from '../conversation/types';
import { messageToRetry } from '../conversation/ui/FailureNotice';
import type { RelayClient } from '../relay/client';
import { useStyle } from '../theme/appearance';
import { clean, cut, oneLine } from './text';
import { askCalls } from './told';

const SAID_MOST = 20_000;
const NOW_LETTERS = 160;

export interface Heard {
  said: string | null;
  now: string | null;
  nothing: boolean;
  unseenBy: string | null;
  asks: readonly Record<string, unknown>[];
  again: UserItem | null;
}

function lastSaid(items: readonly Item[]): string | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind !== 'assistant' || item.streaming) continue;
    for (let b = item.blocks.length - 1; b >= 0; b--) {
      const block = item.blocks[b];
      if (block.type === 'text' && block.text.trim()) return block.text;
    }
  }
  return null;
}

function doingNow(items: readonly Item[], thinking: boolean): string | null {
  const run = liveRun(items, thinking, true);
  if (!run) return null;
  for (let i = run.end - 1; i >= run.start; i--) {
    const item = items[i];
    const step = item.kind === 'tool' && item.status === 'running' ? stepNow(item) : null;
    if (step) return step;
  }
  const title = liveTitle(items, run, thinking);
  return title && ('said' in title ? title.said : stepNow(title.step));
}

const bounded = (text: string): string => cut(clean(text.slice(0, 2 * SAID_MOST)).trim(), SAID_MOST);

const ENDED: Heard = { said: null, now: null, nothing: false, unseenBy: null, asks: [], again: null };

function reader(thinking: boolean): (view: ConversationView) => Heard | null {
  let last: { raw: string | null; said: string | null } = { raw: null, said: null };
  return ({ status, transcript, history }) => {
    if (!transcript.loaded) return status === 'ended' ? ENDED : null;
    const raw = lastSaid(transcript.items);
    if (raw !== last.raw) last = { raw, said: raw === null ? null : bounded(raw) || null };
    const { said } = last;
    const working = transcript.agent.working && status !== 'ended';
    const doing = working ? doingNow(transcript.items, thinking) : null;
    const now = doing && oneLine(doing, NOW_LETTERS);
    const { model } = transcript.agent;
    return {
      said,
      now: now && !said?.startsWith(now) ? now : null,
      nothing: raw === null && !working && !history.older && history.status === null,
      unseenBy: modelWithoutImages(model && [model], model),
      asks: working ? askCalls(transcript.items) : [],
      again: working || status === 'ended' || transcript.questions.some(({ state }) => state !== 'answered') ? null : messageToRetry(transcript.items),
    };
  };
}

const same = (a: Heard, b: Heard) => a.said === b.said && a.now === b.now && a.nothing === b.nothing && a.unseenBy === b.unseenBy && a.again?.key === b.again?.key && a.asks.length === b.asks.length && a.asks.every((args, i) => args === b.asks[i]);

export function useHeard(client: RelayClient | undefined, sessionId: string | undefined, sessionKey: string | null, on: boolean): Heard | null {
  const { hideThinking } = useStyle();
  const [told, setTold] = useState<{ of: string; heard: Heard } | null>(null);
  useEffect(() => {
    if (!on || !client || sessionId === undefined || sessionKey === null) return;
    const { session, release } = followConversation(client, sessionId);
    const read = reader(!hideThinking);
    const listen = () => {
      const heard = read(session.view);
      if (heard) setTold((was) => (was?.of === sessionKey && same(was.heard, heard) ? was : { of: sessionKey, heard }));
    };
    const off = session.subscribe(listen);
    listen();
    return () => {
      off();
      release();
    };
  }, [on, client, sessionId, sessionKey, hideThinking]);
  return told && told.of === sessionKey ? told.heard : null;
}
