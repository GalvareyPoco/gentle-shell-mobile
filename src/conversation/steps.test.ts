import { itemVisible, runLabel, runSummary, stepKindOf, groupable, stepRun, type StepKind } from './steps';
import type { AssistantItem, Item, ToolItem, ToolStatus, UserItem } from './types';
import { layoutRows } from './ui/layout';

let n = 0;
function tool(name: string, status: ToolStatus, extra: Partial<ToolItem> = {}): ToolItem {
  n += 1;
  return { kind: 'tool', key: `tool-${n}`, callId: `c${n}`, name, args: {}, status, output: '', images: [], details: null, durationMs: null, ...extra };
}
const done = (name: string) => tool(name, 'done');
/** A finished assistant message that only called tools: shows nothing. */
const calls = (): AssistantItem => ({ kind: 'assistant', key: `a-${++n}`, blocks: [{ type: 'toolCall', callId: 'x', name: 'read' }], streaming: false, error: null });
const answer = (text: string): AssistantItem => ({ kind: 'assistant', key: `a-${++n}`, blocks: [{ type: 'text', text }], streaming: false, error: null });
const range = (r: { start: number; end: number } | null) => (r ? [r.start, r.end] : null);

describe('step runs (steps.rs step_run)', () => {
  it('a run flows across messages that show nothing', () => {
    const items: Item[] = [answer('looking'), calls(), done('read'), calls(), done('read'), done('bash'), calls(), answer('done')];
    for (let ix = 2; ix < 6; ix++) expect(range(stepRun(items, ix))).toEqual([2, 6]);
    for (const ix of [0, 1, 6, 7, 8]) expect(stepRun(items, ix)).toBeNull();
  });

  it('two done reads group', () => {
    const items: Item[] = [done('read'), done('read')];
    expect(range(stepRun(items, 0))).toEqual([0, 2]);
    expect(range(stepRun(items, 1))).toEqual([0, 2]);
  });

  it('a visible item, a failed step or a running step breaks a run; a failed or running step never groups', () => {
    const user: UserItem = { kind: 'user', key: 'u', text: 'hi', images: [] };
    for (const breaker of [answer('so far so good'), user, tool('bash', 'failed'), tool('bash', 'running')] as Item[]) {
      const items: Item[] = [done('read'), done('grep'), breaker, done('edit'), done('ls')];
      expect(range(stepRun(items, 0))).toEqual([0, 2]);
      expect(range(stepRun(items, 1))).toEqual([0, 2]);
      expect(stepRun(items, 2)).toBeNull();
      expect(range(stepRun(items, 3))).toEqual([3, 5]);
    }
    expect(groupable(tool('read', 'running'))).toBe(false);
    expect(groupable(tool('read', 'failed'))).toBe(false);
  });

  it('steps that show more than a line (images, generative UI) never group', () => {
    const shot = tool('browser', 'done', { images: [{ mimeType: 'image/png', data: 'AA==' }] });
    for (const item of [shot, done('gentle_ui')]) {
      expect(groupable(item)).toBe(false);
      expect(stepRun([done('read'), item, done('read')], 0)).toBeNull();
    }
  });

  it('a single step is not grouped', () => {
    const items: Item[] = [answer('a'), done('read'), calls(), answer('b')];
    expect(stepRun(items, 1)).toBeNull();
    expect(stepRun(items, 2)).toBeNull();
  });

  it('a streaming assistant message is visible: it breaks a run', () => {
    const live: AssistantItem = { ...calls(), streaming: true };
    expect(stepRun([done('read'), live, done('read')], 0)).toBeNull();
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
