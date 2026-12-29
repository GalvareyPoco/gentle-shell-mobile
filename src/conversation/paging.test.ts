import type { RelayMessage } from '../relay/protocol';
import { HistoryPaging, NO_HISTORY, type HistoryView } from './paging';
import { snapshot, STATE, userMessage } from '../testing/conversation/testFixtures';
import { applyRecord, emptyTranscript, loadSnapshot } from './transcript';
import type { TranscriptState } from './types';

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const says = (from: number, count: number) => Array.from({ length: count }, (_, i) => userMessage(`m${from + i}`));
const page = (start: number, count: number, total: number, generation = 'g') => ({
  messages: says(start, count),
  historyPage: { generation, total, start, before: start > 0 ? `${generation}:${start}` : null, after: start + count < total ? `${generation}:after` : null },
});
const SUMMARY = { role: 'compactionSummary', summary: 'Done.', tokensBefore: 200_000, timestamp: 5 };
const compacted = (extra: Record<string, unknown> = {}) => snapshot({ messages: [SUMMARY, ...says(100, 2)], state: { ...STATE, sessionFile: '/s/one' }, ...extra });

function reader() {
  const view = { status: 'attaching', transcript: emptyTranscript(), history: NO_HISTORY };
  const asked: { command: Record<string, unknown>; answer(data: unknown): Promise<void>; refuse(): Promise<void> }[] = [];
  const env = { view, asked, busy: false, reloads: 0 };
  const paging = new HistoryPaging({
    view: () => view,
    busy: () => env.busy,
    command: (command) =>
      new Promise((resolve, reject) =>
        asked.push({
          command,
          answer: (data) => (resolve({ type: 'response', data }), flush()),
          refuse: () => (reject(new Error('no')), flush()),
        }),
      ),
    change: (part) => void Object.assign(view, part),
    reload: () => void env.reloads++,
  });
  const load = (message: RelayMessage) => {
    paging.load(message, loadSnapshot(message, { now: 0, previous: view.transcript }), (transcript: TranscriptState, history: HistoryView) => Object.assign(view, { status: 'live', transcript, history }));
  };
  const texts = () => view.transcript.items.map((item) => (item.kind === 'user' ? item.text : item.kind));
  return Object.assign(env, { paging, load, texts });
}

describe('the pages of a history', () => {
  it('go before what is shown, one request at a time, up to the first message', async () => {
    const env = reader();
    expect(env.paging.attaches()).toEqual({ historyPaging: true });
    env.load(snapshot(page(3, 2, 5)));
    env.view.transcript = applyRecord(env.view.transcript, { type: 'message_start', message: userMessage('live') }, 0);
    env.paging.older();
    env.paging.older();
    expect(env.asked.map(({ command }) => command)).toEqual([{ type: 'get_history_page', cursor: 'g:3' }]);
    await env.asked[0]!.answer(page(0, 3, 5));
    expect([env.texts(), env.view.history]).toEqual([['m0', 'm1', 'm2', 'm3', 'm4', 'live'], { older: false, status: null }]);
    env.paging.older();
    expect(env.asked).toHaveLength(1);
  });

  it('one that fails, or is not the one before, changes nothing and is asked for again on retry', async () => {
    const env = reader();
    env.load(snapshot(page(3, 2, 5)));
    env.paging.older();
    await env.asked[0]!.refuse();
    env.paging.retry();
    await env.asked[1]!.answer(page(0, 2, 5));
    expect([env.texts(), env.view.history]).toEqual([['m3', 'm4'], { older: true, status: 'retry' }]);
    env.paging.retry();
    expect(new Set(env.asked.map(({ command }) => JSON.stringify(command))).size).toBe(1);
    await env.asked[2]!.answer(page(0, 3, 5));
    expect(env.texts()).toHaveLength(5);
    env.paging.retry();
    expect(env.asked).toHaveLength(3);
  });

  it('one on its way when a snapshot comes, or that comes with the chat away, is for nothing', async () => {
    const env = reader();
    env.load(snapshot(page(3, 2, 5)));
    env.paging.older();
    env.view.status = 'reconnecting';
    await env.asked[0]!.answer(page(0, 3, 5));
    expect(env.texts()).toEqual(['m3', 'm4']);
    env.load(snapshot(page(4, 2, 6, 'h')));
    env.paging.older();
    env.load(snapshot(page(5, 2, 7, 'i')));
    await env.asked[1]!.answer(page(0, 4, 6, 'h'));
    expect([env.texts(), env.view.history]).toEqual([['m5', 'm6'], { older: true, status: null }]);
  });

  it('nothing is asked for with the chat away, nor a failed page again once a snapshot came', async () => {
    const env = reader();
    env.load(snapshot(page(3, 2, 5)));
    env.view.status = 'reconnecting';
    env.paging.older();
    expect(env.asked).toHaveLength(0);
    env.view.status = 'live';
    env.paging.older();
    await env.asked[0]!.refuse();
    env.view.status = 'reconnecting';
    env.paging.retry();
    env.load(snapshot(page(4, 2, 6, 'h')));
    env.paging.retry();
    expect([env.asked.length, env.view.history]).toEqual([1, { older: true, status: null }]);
  });

  it('a page of one huge message is read from its last chunk, shown or older', async () => {
    const huge = { role: 'user', content: '…', historyRef: 'r', historyBytes: 3, historyLast: 0 };
    const chunk = { text: 'big', start: 0, previous: null, next: null };
    const env = reader();
    env.load(snapshot({ ...page(1, 1, 2), messages: [huge] }));
    expect(env.asked[0]!.command).toEqual({ type: 'get_history_chunk', ref: 'r', offset: 0 });
    await env.asked[0]!.answer(chunk);
    expect(env.texts()).toEqual(['big']);
    env.paging.older();
    await env.asked[1]!.answer({ ...page(0, 1, 2), messages: [huge] });
    await env.asked[2]!.answer(chunk);
    expect([env.texts(), env.view.history]).toEqual([['big', 'big'], { older: false, status: null }]);
  });
});

describe('what is before a compaction', () => {
  it('is asked for by attaching again without pages, once nothing is under way', async () => {
    const env = reader();
    env.load(compacted());
    env.busy = true;
    env.paging.older();
    env.paging.settled();
    expect([env.reloads, env.view.history, env.paging.attaches().historyPaging]).toEqual([0, { older: true, status: 'loading' }, false]);
    const waits = reader();
    waits.load(compacted());
    waits.busy = true;
    waits.paging.older();
    waits.busy = false;
    waits.paging.settled();
    expect(waits.reloads).toBe(1);
    expect(waits.paging.attaches()).toEqual({ historyPaging: false });
    waits.load(compacted({ historyBefore: 'e100' }));
    expect(waits.asked.map(({ command }) => command)).toEqual([{ type: 'get_earlier_history', before: 'e100' }]);
    await waits.asked[0]!.answer({ messages: says(98, 2), historyBefore: 'e98' });
    expect([waits.texts(), waits.view.history]).toEqual([['m98', 'm99', 'notice', 'm100', 'm101'], { older: true, status: null }]);
  });

  it('a page of it that shows nothing is followed by the one before', async () => {
    const env = reader();
    env.load(compacted());
    env.paging.older();
    env.paging.attaches();
    env.load(compacted({ historyBefore: 'e100' }));
    await env.asked[0]!.answer({ messages: [{ role: 'custom', content: 'hidden', display: false }], historyBefore: 'e98' });
    expect([env.asked[1]?.command, env.view.history.status]).toEqual([{ type: 'get_earlier_history', before: 'e98' }, 'loading']);
  });

  it('stays through a snapshot of the same conversation and compaction, and goes with another', async () => {
    for (const [extra, kept] of [
      [{ historyBefore: 'e100' }, true],
      [{ historyBefore: 'e120' }, false],
      [{ historyBefore: 'e100', state: { ...STATE, sessionFile: '/s/two' } }, false],
    ] as const) {
      const env = reader();
      env.load(compacted());
      env.paging.older();
      env.paging.attaches();
      env.load(compacted({ historyBefore: 'e100' }));
      await env.asked[0]!.answer({ messages: says(98, 2), historyBefore: null });
      env.load(compacted(extra));
      expect([env.texts().includes('m98'), env.view.history.older]).toEqual([kept, !kept]);
    }
  });

  it('a server that names no place is asked once, and pages are asked for again', () => {
    const env = reader();
    env.load(compacted());
    env.paging.older();
    env.paging.attaches();
    env.load(compacted());
    expect([env.view.history, env.paging.attaches(), env.asked]).toEqual([{ older: false, status: null }, { historyPaging: true }, []]);
  });
});
