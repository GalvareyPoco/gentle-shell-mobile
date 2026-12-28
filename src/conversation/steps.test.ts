import { resetLanguageForTest, setLanguageForTest } from '../i18n/store';
import { itemVisible, liveRun, liveTitle, runLabel, runSummary, stepKindOf, stepNow, stepRuns, type StepKind } from './steps';
import type { AssistantItem, Item, ToolItem, ToolStatus, UserItem } from './types';
import { layoutRows } from './ui/layout';

let n = 0;
function tool(name: string, status: ToolStatus, extra: Partial<ToolItem> = {}): ToolItem {
  n += 1;
  return { kind: 'tool', key: `tool-${n}`, callId: `c${n}`, name, args: {}, status, output: '', images: [], details: null, durationMs: null, ...extra };
}
const done = (name: string) => tool(name, 'done');
const calls = (): AssistantItem => ({ kind: 'assistant', key: `a-${++n}`, blocks: [{ type: 'toolCall', callId: 'x', name: 'read' }], streaming: false, error: null });
const answer = (text: string): AssistantItem => ({ kind: 'assistant', key: `a-${++n}`, blocks: [{ type: 'text', text }], streaming: false, error: null });
const noted = (text: string): AssistantItem => ({ ...calls(), blocks: [{ type: 'text', text }, { type: 'toolCall', callId: 'x', name: 'read' }] });
const thought = (text: string): AssistantItem => ({ ...calls(), blocks: [{ type: 'thinking', text }, { type: 'toolCall', callId: 'x', name: 'read' }] });
const writing = (blocks: AssistantItem['blocks']): AssistantItem => ({ ...calls(), blocks, streaming: true });
const runs = (items: Item[], thinking = true, running = false) => stepRuns(items, thinking, running).map((r) => [r.start, r.end]);

describe('step runs (steps.rs step_run)', () => {
  it('a run covers the steps, the short notes between them and what shows nothing, thoughts shown or hidden', () => {
    const items: Item[] = [answer('looking'), calls(), done('read'), noted('Now the tests.'), done('read'), thought('which file next?'), done('bash'), answer('done')];
    for (const thinking of [true, false]) expect(runs(items, thinking)).toEqual([[1, 7]]);
  });

  it('what must stay in view breaks a run: an answer, a long note, an error, a message of yours, pictures, generative UI, a card, a failed step', () => {
    const user: UserItem = { kind: 'user', key: 'u', text: 'hi', images: [] };
    const breakers: Item[] = [
      answer('so far so good'),
      noted('a long answer '.repeat(30)),
      { ...noted('Trying.'), error: 'overloaded' },
      user,
      tool('browser', 'done', { images: [{ mimeType: 'image/png', data: 'AA==' }] }),
      done('gentle_ui'),
      tool('gentle_ui', 'running'),
      { kind: 'custom', key: 'card', customType: 'gentle-agents.result', text: 'found it', details: null },
      { kind: 'notice', key: 'n', tone: 'warn', text: 'Retrying' },
      tool('bash', 'failed'),
    ];
    for (const breaker of breakers) {
      const items: Item[] = [done('read'), done('grep'), breaker, done('edit'), done('ls')];
      expect(runs(items)).toEqual([[0, 2], [3, 5]]);
      expect(runs(items, true, true)).toEqual([[0, 2], [3, 5]]);
    }
  });

  it('a note is at most 300 characters', () => {
    expect(runs([noted('a'.repeat(300)), done('read')])).toEqual([[0, 2]]);
    expect(runs([noted('a'.repeat(301)), done('read')])).toEqual([]);
    expect(runs([noted('😀'.repeat(300)), done('read')])).toEqual([[0, 2]]);
  });

  it('a finished run needs a step and more than one row', () => {
    expect(runs([answer('a'), calls(), done('read'), calls(), answer('b')])).toEqual([]);
    expect(runs([noted('Reading it.'), done('read'), answer('b')])).toEqual([[0, 2]]);
    expect(runs([noted('Reading it.'), tool('read', 'failed'), answer('b')])).toEqual([]);
  });

  it('the turn works on the last run, from its first row; settled, a step alone goes back to its own line', () => {
    expect(runs([answer('a'), writing([])], true, true)).toEqual([[1, 2]]);
    const step: Item[] = [answer('a'), calls(), tool('read', 'running')];
    expect(runs(step, true, true)).toEqual([[1, 3]]);
    expect(runs(step.slice(0, 2), true, true)).toEqual([]);
    expect(runs([answer('a'), calls(), done('read')])).toEqual([]);
    expect(liveRun(step, true, true)).toEqual({ start: 1, end: 3 });
    expect(liveRun(step, true, false)).toBeNull();
    expect(liveRun([done('read'), done('read'), answer('b')], true, true)).toBeNull();
  });
});

describe('the live title (steps.rs live_title)', () => {
  const title = (items: Item[], thinking = true) => liveTitle(items, { start: 0, end: items.length }, thinking);

  it('is the latest note, else the heading of the latest thought while thoughts show, else the latest step', () => {
    const bash = tool('bash', 'running');
    const items: Item[] = [calls(), done('read'), bash];
    expect(title(items)).toEqual({ step: bash });
    items.push(thought('**Reading**\n\nhmm\n\n**Checking the scroll**\n\nso'));
    expect(title(items)).toEqual({ said: 'Checking the scroll' });
    expect(title(items, false)).toEqual({ step: bash });
    items.push(noted('Voy a mirar `view.rs`. Después sigo.'), done('read'), thought('**Something else**'));
    expect(title(items)).toEqual({ said: 'Voy a mirar view.rs' });
  });

  it('a note being written takes over only once its first sentence is over', () => {
    const items: Item[] = [noted('First.'), done('read')];
    expect(title([...items, writing([{ type: 'text', text: 'Now the te' }])])).toEqual({ said: 'First' });
    expect(title([...items, writing([{ type: 'text', text: 'Now the tests: ' }])])).toEqual({ said: 'Now the tests' });
    expect(title([writing([])])).toBeNull();
  });

  it('reads plain: no Markdown marks, no closing stop', () => {
    expect(title([noted('**Fix** the wheel\nThen')])).toEqual({ said: 'Fix the wheel' });
    expect(title([noted('\n## Bump to 1.2.3!')])).toEqual({ said: 'Bump to 1.2.3!' });
    expect(title([noted(' \n ')])).toBeNull();
  });

  it('says what each kind of step does now, in the present and in the active language', () => {
    const now = (name: string, args: Record<string, unknown>) => stepNow(tool(name, 'running', { args }));
    expect(now('read', { path: 'src/deep/view.rs' })).toBe('Reading view.rs');
    expect(now('edit', { path: 'src/view.rs' })).toBe('Editing view.rs');
    expect(now('grep', { pattern: 'TODO' })).toBe('Searching TODO');
    expect(now('bash', { command: 'pnpm test' })).toBe('Running pnpm test');
    expect(now('bash', { command: 'pnpm test', description: ' Run the tests ' })).toBe('Run the tests');
    expect(now('web_fetch', { url: 'https://a.dev' })).toBe('Fetching https://a.dev');
    expect(now('subagent_run', {})).toBe('Delegating a task');
    expect(now('my_tool', {})).toBe('Using My tool');
    expect(now('read', {})).toBeNull();
    setLanguageForTest('es');
    expect(now('read', { path: 'src/deep/view.rs' })).toBe('Leyendo view.rs');
    expect(now('subagent_run', {})).toBe('Delegando una tarea');
    resetLanguageForTest();
  });
});

describe('run summaries (steps.rs run_summary, label_key)', () => {
  it('counts steps by kind in first-seen order', () => {
    const items: Item[] = [
      done('read'),
      calls(),
      done('bash'),
      done('read'),
      done('web_search'),
      done('grep'),
      done('subagent_run'),
      done('web_fetch'),
      done('write'),
      done('todo'),
    ];
    expect(runSummary(items, { start: 0, end: items.length })).toEqual([
      ['read', 2],
      ['command', 1],
      ['search', 2],
      ['delegate', 1],
      ['web', 1],
      ['edit', 1],
      ['other', 1],
    ]);
  });

  it('labels read as sentences, singular and plural (en.json session.steps.*)', () => {
    const label = (kind: StepKind, count: number) => runLabel(kind, count);
    expect(label('read', 2)).toBe('Read 2 files');
    expect(label('read', 1)).toBe('Read 1 file');
    expect(label('search', 3)).toBe('Searched 3 times');
    expect(label('search', 1)).toBe('Searched 1 time');
    expect(label('edit', 1)).toBe('Edited 1 file');
    expect(label('edit', 2)).toBe('Edited 2 files');
    expect(label('command', 4)).toBe('Ran 4 commands');
    expect(label('command', 1)).toBe('Ran 1 command');
    expect(label('delegate', 2)).toBe('Delegated 2 tasks');
    expect(label('delegate', 1)).toBe('Delegated 1 task');
    expect(label('web', 1)).toBe('Fetched 1 page');
    expect(label('web', 3)).toBe('Fetched 3 pages');
    expect(label('other', 2)).toBe('Used 2 tools');
    expect(label('other', 1)).toBe('Used 1 tool');
  });

  it('kinds come from tool names', () => {
    expect(stepKindOf('ls')).toBe('search');
    expect(stepKindOf('web_search')).toBe('search');
    expect(stepKindOf('browser')).toBe('web');
    expect(stepKindOf('fetch_url')).toBe('web');
    expect(stepKindOf('subagent_spawn')).toBe('delegate');
    expect(stepKindOf('monitor')).toBe('command');
    expect(stepKindOf('codemode')).toBe('command');
    expect(stepKindOf('screen')).toBe('other');
  });
});

describe('hide thinking (thinking_view.rs)', () => {
  const said = (blocks: AssistantItem['blocks'], extra: Partial<AssistantItem> = {}): AssistantItem => ({ kind: 'assistant', key: `a-${++n}`, blocks, streaming: false, error: null, ...extra });

  it('hides a finished message that only thought, never one with anything else in it', () => {
    expect(itemVisible(said([{ type: 'thinking', text: 'hm' }]), false)).toBe(false);
    expect(itemVisible(said([{ type: 'thinking', text: 'hm' }, { type: 'text', text: 'hi' }]), false)).toBe(true);
    expect(itemVisible(said([{ type: 'thinking', text: 'hm' }], { streaming: true }), false)).toBe(true);
    expect(itemVisible(said([{ type: 'thinking', text: 'hm' }], { error: 'boom' as never }), false)).toBe(true);
    expect(layoutRows([said([{ type: 'thinking', text: 'hm' }, { type: 'text', text: 'hi' }])], () => false, false)).toHaveLength(1);
  });
});
