import type { MachineView } from '../../../machines/fleet';
import { NO_CAPABILITIES } from '../../../relay/capabilities';
import type { SessionEntry } from '../../../relay/protocol';
import { askKindOf, asksNow, setOpenAsk, subscribeAsks, type OpenAsk } from '../asks';
import { actionsOf, noticeOf, stepLive, type LiveMap } from '../model';

function view(sessions: SessionEntry[]): MachineView {
  return { machine: { id: 'm1', name: 'Desktop', host: 'm1.tail1.ts.net', port: 47471 }, state: 'connected', sessions, listed: true, reason: null, capabilities: NO_CAPABILITIES, via: null, unreachable: [] };
}

const NONE = new Map<string, { done: number; total: number }>();

function step(state: string, asks: ReadonlyMap<string, OpenAsk> = new Map(), prev: LiveMap = new Map(), at = 1) {
  return stepLive(prev, [view([{ id: 's1', title: 'Fix login', state }])], NONE, at, asks);
}

const ask = (kind: OpenAsk['kind'], questionId = 'q1') => new Map([['m1/s1', { questionId, kind }]]);

describe('waiting on ask_user_question (a choice)', () => {
  it('the sessions list says waiting: the update needs you and offers Answer, not just Open', () => {
    const entry = step('waiting').get('m1/s1')!;
    expect(entry.state).toBe('needs');
    expect(noticeOf(entry, 1, []).actions).toEqual(['open', 'answer']);
  });

  it('the open conversation shows the choice while the list still says working: it needs you, naming the question', () => {
    const entry = step('working', ask('choice')).get('m1/s1')!;
    expect(entry).toMatchObject({ state: 'needs', question: 'q1', ask: 'choice' });
    const notice = noticeOf(entry, 1, []);
    expect(notice).toMatchObject({ state: 'needs', chip: 'Review', question: 'q1', ask: 'choice', actions: ['open', 'answer'] });
  });
});

describe('actions per question kind', () => {
  it('a confirm: Approve and Deny for that question, Open', () => {
    const entry = step('waiting', ask('confirm', 'q7')).get('m1/s1')!;
    expect(noticeOf(entry, 1, [])).toMatchObject({ question: 'q7', ask: 'confirm', actions: ['open', 'approve', 'deny'] });
  });

  it('free text: Answer with a reply typed in the notification, Open', () => {
    const entry = step('waiting', ask('text')).get('m1/s1')!;
    expect(noticeOf(entry, 1, [])).toMatchObject({ question: 'q1', ask: 'text', actions: ['open', 'reply'] });
  });

  it('a question it cannot name (no conversation open): Answer opens the session, Open', () => {
    expect(actionsOf('needs', null, null)).toEqual(['open', 'answer']);
    expect(actionsOf('needs', 'q1', 'choice')).toEqual(['open', 'answer']);
    // A reply needs a named question to go to.
    expect(actionsOf('needs', null, 'text')).toEqual(['open', 'answer']);
    expect(actionsOf('needs', null, 'confirm')).toEqual(['open', 'answer']);
  });

  it('no question action unless it needs you', () => {
    for (const state of ['working', 'done', 'failed'] as const) expect(actionsOf(state, 'q1', 'confirm')).toEqual(['open']);
  });

  it('once the dialog closes it keeps the question while the session still waits, and drops it when it works again', () => {
    const named = step('waiting', ask('confirm'));
    const still = step('waiting', new Map(), named, 2).get('m1/s1')!;
    expect(still).toMatchObject({ state: 'needs', question: 'q1', ask: 'confirm' });
    const working = step('working', new Map(), named, 3).get('m1/s1')!;
    expect(working).toMatchObject({ state: 'working', question: null, ask: null });
  });

  it('a question shown for an idle or failed session does not make it need you', () => {
    expect(step('idle', ask('choice')).size).toBe(0);
  });
});

describe('the open questions the dialogs report', () => {
  it('maps the dialog kinds: confirm, select is a choice, input and editor are free text', () => {
    expect(askKindOf('confirm')).toBe('confirm');
    expect(askKindOf('select')).toBe('choice');
    expect(askKindOf('input')).toBe('text');
    expect(askKindOf('editor')).toBe('text');
  });

  it('keeps one per session, tells its listeners, and forgets it', () => {
    const heard: number[] = [];
    const stop = subscribeAsks(() => heard.push(asksNow().size));
    setOpenAsk('m1/s1', { questionId: 'q1', kind: 'choice' });
    setOpenAsk('m1/s1', { questionId: 'q1', kind: 'choice' });
    setOpenAsk('m1/s1', null);
    stop();
    setOpenAsk('m1/s2', { questionId: 'q2', kind: 'text' });
    expect(heard).toEqual([1, 0]);
    setOpenAsk('m1/s2', null);
  });
});
