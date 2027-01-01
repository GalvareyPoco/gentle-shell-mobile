import type { MachineView } from '../../../machines/fleet';
import { resetLanguageForTest, setLanguageForTest } from '../../../i18n/store';
import { NO_CAPABILITIES } from '../../../relay/capabilities';
import type { SessionEntry } from '../../../relay/protocol';
import { askOfQuestions, endsAt, expired, KEEP_MS, lineOf, noticeOf, ranked, stepLive, SUMMARY_LINES, summaryOf, type LiveEntry, type OpenAsk } from '../model';

afterEach(() => resetLanguageForTest());

function entry(key: string, state: LiveEntry['state'], since = 0, part: Partial<LiveEntry> = {}): LiveEntry {
  return { key, machineId: 'm1', sessionId: key.split('/')[1] ?? key, title: key, machineName: 'mac', state, since, progress: null, question: null, ask: null, ...part };
}

describe('summaryOf', () => {
  it('is none unless two or more are ongoing; finished ones do not count', () => {
    expect(summaryOf([])).toBeNull();
    expect(summaryOf([entry('m1/a', 'working'), entry('m1/b', 'done'), entry('m1/c', 'failed')])).toBeNull();
    expect(summaryOf([entry('m1/a', 'working'), entry('m1/b', 'needs')])).not.toBeNull();
  });

  it('leads with what needs you, then working, failed, done; the newest state first, then by key', () => {
    const s = summaryOf([entry('m1/d', 'done', 9), entry('m1/w2', 'working', 5), entry('m1/f', 'failed', 1), entry('m1/w1', 'working', 5), entry('m1/n', 'needs', 3), entry('m1/w0', 'working', 7)])!;
    expect(s.rows.map((r) => r.key)).toEqual(['m1/n', 'm1/w0', 'm1/w1', 'm1/w2', 'm1/f', 'm1/d']);
    expect(s.more).toBe(0);
    expect(s.lead.key).toBe('m1/n');
    expect(s.target?.key).toBe('m1/n');
    expect(s).toMatchObject({ active: 4, needs: 1, title: '6 agents · 1 needs you · 3 working · 1 failed · 1 done' });
  });

  it(`caps its lines at ${SUMMARY_LINES} and counts the rest`, () => {
    const many = Array.from({ length: 10 }, (_, i) => entry(`m1/s${i}`, 'working'));
    const s = summaryOf(many)!;
    expect(s.lines).toHaveLength(SUMMARY_LINES);
    expect(s.lines[0]).toBe('mac · 10 working');
    expect(s.lines.at(-1)).toBe('+3 more');
    expect(s.more).toBe(3);
    expect(s.rows.map((r) => r.key)).toEqual(['m1/s0', 'm1/s1', 'm1/s2', 'm1/s3', 'm1/s4', 'm1/s5', 'm1/s6']);
  });

  it('with nobody needing you it has no target and only says how many', () => {
    const s = summaryOf([entry('m1/a', 'working'), entry('m1/b', 'working')])!;
    expect(s.target).toBeNull();
    expect(s.title).toBe('2 agents · 2 working');
    expect(s.lead.state).toBe('working');
  });

  it('takes the plan of the first ongoing one that has one, never a finished one`s', () => {
    const plan = { done: 2, total: 5 };
    const s = summaryOf([entry('m1/a', 'working', 1), entry('m1/b', 'needs', 1), entry('m1/c', 'done', 9, { progress: { done: 9, total: 9 } }), entry('m1/d', 'working', 0, { progress: plan })])!;
    expect(s.progress?.key).toBe('m1/d');
  });

  it('counts several needing you, in Spanish too', () => {
    setLanguageForTest('es');
    expect(summaryOf([entry('m1/a', 'needs'), entry('m1/b', 'needs'), entry('m1/c', 'working')])?.title).toBe('3 agentes · 2 te necesitan · 1 trabajando');
  });

  it('a row as text is its chip, its title and its plan, the same one the notice carries', () => {
    const e = entry('m1/a', 'needs', 0, { title: 'Fix login', progress: { done: 1, total: 8 } });
    expect(lineOf(e)).toBe('Needs you · Fix login · 1/8');
    expect(noticeOf(e, 1, []).line).toBe('Needs you · Fix login · 1/8');
    expect(lineOf(entry('m1/b', 'done', 0, { title: 'Deploy' }))).toBe('Done · Deploy');
  });

  it('ranks the same entries the same way whatever their order', () => {
    const list = [entry('m1/b', 'working', 2), entry('m1/a', 'working', 2), entry('m1/c', 'needs', 1)];
    expect(ranked(list).map((e) => e.key)).toEqual(ranked([...list].reverse()).map((e) => e.key));
  });
});

describe('the keep', () => {
  it('a finished or failed entry ends its keep after it ended; an ongoing one never', () => {
    expect(endsAt(entry('m1/a', 'working', 10))).toBeNull();
    expect(endsAt(entry('m1/a', 'done', 10))).toBe(10 + KEEP_MS);
    expect(expired(entry('m1/a', 'failed', 10), 10 + KEEP_MS - 1)).toBe(false);
    expect(expired(entry('m1/a', 'failed', 10), 10 + KEEP_MS)).toBe(true);
    expect(expired(entry('m1/a', 'needs', 0), KEEP_MS * 10)).toBe(false);
  });
});

describe('what a question asks for', () => {
  function view(sessions: SessionEntry[]): MachineView {
    return { machine: { id: 'm1', name: 'mac', host: 'm1.tail1.ts.net', port: 47471 }, state: 'connected', sessions, listed: true, reason: null, capabilities: NO_CAPABILITIES, via: null, unreachable: [] };
  }
  const step = (state: string, asks: Map<string, OpenAsk>, prev = new Map<string, LiveEntry>(), at = 1) => stepLive(prev, [view([{ id: 's1', title: 'Fix login', state }])], new Map(), at, asks);
  const unnamed = (kind: OpenAsk['kind']) => new Map([['m1/s1', { questionId: null, kind }]]);

  it('a conversation`s open questions: a confirm when one is open, else the first open one`s kind', () => {
    expect(askOfQuestions([{ kind: 'select', state: 'open' }, { kind: 'confirm', state: 'open' }])).toBe('confirm');
    expect(askOfQuestions([{ kind: 'confirm', state: 'answered' }, { kind: 'input', state: 'open' }])).toBe('text');
    expect(askOfQuestions([{ kind: 'select', state: 'open' }])).toBe('choice');
    expect(askOfQuestions([{ kind: 'confirm', state: 'sending' }])).toBeNull();
  });

  it('an unnamed ask says what a waiting session`s question asks for, without a question to act on', () => {
    const e = step('waiting', unnamed('confirm')).get('m1/s1')!;
    expect(e).toMatchObject({ state: 'needs', question: null, ask: 'confirm' });
    expect(noticeOf(e, 1, []).actions).toEqual(['open', 'answer']);
  });

  it('an unnamed ask never makes a working session need you, and is not kept once gone', () => {
    expect(step('working', unnamed('confirm')).get('m1/s1')?.state).toBe('working');
    const waiting = step('waiting', unnamed('confirm'));
    expect(step('waiting', new Map(), waiting, 2).get('m1/s1')).toMatchObject({ state: 'needs', ask: null });
  });

  it('a named one makes a working session need you and is kept while it still does', () => {
    const named = step('working', new Map([['m1/s1', { questionId: 'q1', kind: 'confirm' as const }]]));
    expect(named.get('m1/s1')).toMatchObject({ state: 'needs', question: 'q1', ask: 'confirm' });
    expect(step('waiting', new Map(), named, 2).get('m1/s1')).toMatchObject({ state: 'needs', question: 'q1', ask: 'confirm' });
  });
});
