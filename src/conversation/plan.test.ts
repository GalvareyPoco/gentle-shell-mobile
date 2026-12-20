import { planProgress, selectPlan } from './plan';
import { loadSnapshot } from './transcript';
import { assistantMessage, SESSION, toolCall } from './testFixtures';
import type { Item, ToolItem } from './types';

const tool = (callId: string, name: string, details: unknown, status: ToolItem['status'] = 'done'): ToolItem => ({
  kind: 'tool',
  key: `tool-${callId}`,
  callId,
  name,
  args: {},
  status,
  output: '',
  images: [],
  details,
  durationMs: null,
});
const todo = (callId: string, tasks: unknown[], status: ToolItem['status'] = 'done') => tool(callId, 'todo', { gentleTodo: { tasks } });
const user: Item = { kind: 'user', key: 'user-0', text: 'go', images: [] };

describe('selectPlan', () => {
  it('is null without a todo call', () => {
    expect(selectPlan([user, tool('c1', 'bash', { gentleTodo: { tasks: [{ title: 'x', status: 'done' }] } })])).toBeNull();
  });

  it('takes the latest todo call that carries tasks', () => {
    const items: Item[] = [
      todo('c1', [{ title: 'Old', status: 'pending' }]),
      user,
      todo('c2', [{ title: 'Read', status: 'done' }, { title: 'Write', status: 'in_progress' }]),
      tool('c3', 'todo', null, 'running'), // still running: no plan of its own yet
    ];
    expect(selectPlan(items)?.map((t) => t.title)).toEqual(['Read', 'Write']);
  });

  it('keeps each task’s title, status and note as sent: no status is pending, an unknown one stays (tools.rs todo_tasks)', () => {
    const plan = selectPlan([
      todo('c1', [
        { title: 'A', status: 'done' },
        { title: 'B', status: 'in_progress', note: 'halfway' },
        { title: 'C', status: 'blocked' },
        { title: 'D', status: 'dropped' },
        { title: 'E', status: 'weird' },
        { status: 'done' },
        { title: 'G' },
        null,
      ]),
    ]);
    expect(plan).toEqual([
      { title: 'A', status: 'done', note: '' },
      { title: 'B', status: 'in_progress', note: 'halfway' },
      { title: 'C', status: 'blocked', note: '' },
      { title: 'D', status: 'dropped', note: '' },
      { title: 'E', status: 'weird', note: '' },
      { title: '', status: 'done', note: '' },
      { title: 'G', status: 'pending', note: '' },
      { title: '', status: 'pending', note: '' },
    ]);
  });

  it('reads the plan from a snapshot’s todo result details', () => {
    const state = loadSnapshot(
      {
        type: 'snapshot',
        session: SESSION,
        messages: [
          assistantMessage([toolCall('t1', 'todo', { action: 'set' })], { stopReason: 'toolUse' }),
          { role: 'toolResult', toolCallId: 't1', toolName: 'todo', content: [{ type: 'text', text: 'ok' }], isError: false, details: { gentleTodo: { tasks: [{ title: 'Plan it', status: 'in_progress' }] } } },
        ],
        state: { isStreaming: false },
      },
      { now: 0 },
    );
    expect(selectPlan(state.items)).toEqual([{ title: 'Plan it', status: 'in_progress', note: '' }]);
  });
});

describe('planProgress (todo_view.rs Progress::of, current)', () => {
  const tasks = (list: [string, string][]) => list.map(([title, status]) => ({ title, status, note: '' }));
  const all = tasks([
    ['a', 'done'],
    ['b', 'dropped'],
    ['c', 'pending'],
    ['d', 'blocked'],
    ['e', 'in_progress'],
  ]);

  it('counts dropped tasks as settled, of every task, and the blocked ones', () => {
    expect(planProgress(all)).toMatchObject({ done: 2, total: 5, blocked: 1 });
    expect(planProgress(all.slice(0, 2))).toMatchObject({ done: 2, total: 2, current: null });
  });

  it('the task in hand: the one in progress, else the first blocked one, else the next pending one', () => {
    expect(planProgress(all).current?.title).toBe('e');
    expect(planProgress(all.slice(0, 4)).current?.title).toBe('d');
    expect(planProgress(all.slice(0, 3)).current?.title).toBe('c');
    expect(planProgress(tasks([['x', 'pending'], ['y', 'blocked']])).current?.title).toBe('y');
  });
});
