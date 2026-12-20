import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { DesktopLink } from '../../controls/desktopLink';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { FakeClock } from '../../testing/fakeClock';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { activityFromWidget, AGENTS_WIDGET, AgentActivity, elapsedText, retainFinished, type ActivityTask } from '../activity';
import { AgentsDock, type Ticker } from '../AgentsDock';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);

const task = (over: Partial<ActivityTask> & { id: string }): Record<string, unknown> => ({ agent: 'scout', status: 'running', ...over });
const widget = (tasks: Record<string, unknown>[], schema = 'gentle-agents.activity/v1') => ({
  type: 'extension_ui_request',
  id: 'w1',
  method: 'setWidget',
  widgetKey: AGENTS_WIDGET,
  widgetLines: [JSON.stringify({ schema, summary: {}, tasks: tasks.map((summary) => ({ summary, thread: { items: [] } })) })],
});

afterEach(() => {
  resetLanguageForTest();
  jest.restoreAllMocks();
});

describe('the gentle-agents widget (core activity.rs)', () => {
  it('reads its tasks’ label and times, and nothing of another schema or widget', () => {
    const read = activityFromWidget(widget([task({ id: 'a', label: 'checkout form', startedAt: NOW - 25_000 })]));
    expect(read).toEqual([{ id: 'a', agent: 'scout', label: 'checkout form', status: 'running', startedAt: NOW - 25_000, endedAt: null, lastActivityAt: null }]);
    expect(activityFromWidget(widget([task({ id: 'a' })], 'other/v1'))).toBeNull();
    expect(activityFromWidget({ ...widget([task({ id: 'a' })]), widgetKey: 'gentle-todo' })).toBeUndefined();
    // A cleared widget (no lines) is a document with no tasks.
    expect(activityFromWidget({ ...widget([]), widgetLines: undefined })).toBeNull();
  });

  it('keeps the tasks a new document drops, an active one as completed at its last activity', () => {
    const before = [
      { id: 'a', agent: 'scout', label: null, status: 'running', startedAt: 1, endedAt: null, lastActivityAt: 9 },
      { id: 'b', agent: 'reviewer', label: null, status: 'completed', startedAt: 1, endedAt: 5, lastActivityAt: 5 },
    ];
    const next = [{ id: 'b', agent: 'reviewer', label: 'x', status: 'completed', startedAt: 1, endedAt: 6, lastActivityAt: 6 }];
    expect(retainFinished(before, next)).toEqual([next[0], { ...before[0], status: 'completed', endedAt: 9 }]);
    expect(retainFinished(before, null).map((t) => t.status)).toEqual(['completed', 'completed']);
  });

  it('times a run to now while it runs and to its end once ended (ui.rs format_duration)', () => {
    const base = { id: 'a', agent: 'scout', label: null, status: 'running', lastActivityAt: null };
    expect(elapsedText({ ...base, startedAt: NOW - 25_000, endedAt: null }, NOW)).toBe('25.0s');
    expect(elapsedText({ ...base, startedAt: NOW - 200_000, endedAt: NOW - 135_000 }, NOW)).toBe('1m5s');
    expect(elapsedText({ ...base, startedAt: null, endedAt: null }, NOW)).toBeNull();
  });

  it('follows the session’s events only', async () => {
    const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
    await pump();
    const live = new AgentActivity(relay.client, 's1');
    relay.conn().deliver({ type: 'event', session: 's2', record: widget([task({ id: 'x' })]) });
    relay.conn().deliver({ type: 'event', session: 's1', record: widget([task({ id: 'a', label: 'L' })]) });
    await pump();
    expect(live.snapshot().map((t) => [t.id, t.label])).toEqual([['a', 'L']]);
    live.stop();
    relay.conn().deliver({ type: 'event', session: 's1', record: widget([task({ id: 'b' })]) });
    await pump();
    expect(live.snapshot().map((t) => t.id)).toEqual(['a']);
    relay.client.close();
  });
});

/** A ticker on a manual clock that reads `NOW` at its start. */
function fakeTicker(clock: FakeClock): Ticker {
  return {
    now: () => NOW + clock.now(),
    every(fn, ms) {
      let timer = clock.setTimeout(function tick() {
        fn();
        timer = clock.setTimeout(tick, ms);
      }, ms);
      return () => clock.clearTimeout(timer);
    },
  };
}

async function dock(ticker?: Ticker) {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
  await pump();
  const link = new DesktopLink(relay.client, 's1');
  await render(<AgentsDock link={link} ticker={ticker} />);
  await pump();
  const push = async (tasks: Record<string, unknown>[]) => {
    await act(async () => relay.conn().deliver({ type: 'event', session: 's1', record: widget(tasks) }));
    await pump();
  };
  const done = () => {
    link.stop();
    relay.client.close();
  };
  return { relay, push, done };
}

describe('AgentsDock label and time', () => {
  it('shows each helper’s label after its agent and its run time after tokens and cost', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    const { push, done } = await dock();
    // Before the widget: no label, no time (only what the Desktop channel carries).
    expect(screen.getByText('34k · $0.0420')).toBeTruthy();
    await push([
      task({ id: 'sa-1', label: 'checkout form', startedAt: NOW - 25_000 }),
      task({ id: 'sa-2', agent: 'reviewer', status: 'completed', label: 'review the diff', startedAt: NOW - 200_000, endedAt: NOW - 135_000 }),
    ]);
    const scout = screen.getByRole('button', { name: 'scout checkout form' });
    expect(within(scout).getByText('checkout form')).toBeTruthy();
    expect(within(scout).getByText('34k · $0.0420 · 25.0s')).toBeTruthy();
    const reviewer = screen.getByRole('button', { name: 'reviewer review the diff' });
    expect(within(reviewer).getByText('120k · $0.3100 · 1m5s')).toBeTruthy();
    // A helper the widget doesn't name keeps its agent alone.
    expect(screen.getByRole('button', { name: 'planner' })).toBeTruthy();

    // Its activity: the label under the head, the same figures.
    await act(async () => fireEvent.press(scout));
    await pump();
    expect(screen.getByText('checkout form')).toBeTruthy();
    expect(screen.getByText('34k · $0.0420 · 25.0s')).toBeTruthy();
    done();
  });

  it('keeps a running helper’s time going, and a finished one’s still', async () => {
    const clock = new FakeClock();
    const { push, done } = await dock(fakeTicker(clock));
    await push([
      task({ id: 'sa-1', startedAt: NOW - 25_000 }),
      task({ id: 'sa-2', agent: 'reviewer', status: 'completed', startedAt: NOW - 200_000, endedAt: NOW - 135_000 }),
    ]);
    expect(screen.getByText('34k · $0.0420 · 25.0s')).toBeTruthy();
    await act(async () => clock.advance(2_000));
    expect(screen.getByText('34k · $0.0420 · 27.0s')).toBeTruthy();
    expect(screen.getByText('120k · $0.3100 · 1m5s')).toBeTruthy();
    done();
  });

  it('without a ticker, ticks each second on the system’s setInterval and Date.now', async () => {
    const every = jest.spyOn(globalThis, 'setInterval');
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    const { push, done } = await dock();
    await push([task({ id: 'sa-1', startedAt: NOW - 25_000 })]);
    expect(screen.getByText('34k · $0.0420 · 25.0s')).toBeTruthy();
    expect(every).toHaveBeenCalledWith(expect.any(Function), 1000);
    done();
  });

  it('words a helper whose activity is gone as the desktop does, in English and Spanish', async () => {
    const { relay, done } = await dock();
    relay.host.desktop.agents = relay.host.desktop.agents.filter((a) => a.id !== 'sa-1');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'scout' })));
    await pump();
    expect(screen.getByText('Gentle Shell no longer keeps this helper\'s activity.')).toBeTruthy();
    await act(async () => setLanguageForTest('es'));
    expect(screen.getByText('Gentle Shell ya no guarda la actividad de este ayudante.')).toBeTruthy();
    done();
  });
});
