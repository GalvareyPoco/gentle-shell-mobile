import { fireEvent, render, screen } from '@testing-library/react-native';
import Svg, { Path } from 'react-native-svg';

import { alpha, colors } from '../../theme';
import { Surface } from '../Surface';
import { timelineDetails } from '../testing/fixtures';
import { drag, finger, tap } from '../testing/gesture';
import { canvasScroll, drawnScale, lastEvent, onlyPrompt } from '../testing/surface';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

const withTasks = (tasks: unknown[]) => ({ ...timelineDetails, spec: { tasks } });

const design = { id: 'design', label: 'Design', start: '2026-01-05', end: '2026-01-09', progress: 100, group: 'Phase 1' };
const build = { id: 'build', label: 'Build', start: '2026-01-12', end: '2026-01-21', progress: 40, group: 'Phase 1', dependsOn: ['design'] };
const ship = { id: 'ship', label: 'Ship', start: '2026-01-23', end: '2026-01-23', group: 'Phase 2', dependsOn: ['build'], milestone: true };

const send = () => fireEvent.press(screen.getByTestId('genui-send'));

fakeTimeHere();

describe('timeline: drag bars', () => {
  it('moves a bar by whole days: set_dates', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={onEvent} />);
    await drag(screen.getByTestId('genui-tl-bar-build'), 52, 0);
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt).toMatchObject({ id: 'plan', version: 1 });
    expect(lastEvent(onEvent).kind).toBe('timeline');
    expect(prompt.changes).toEqual([{ op: 'set_dates', task: 'build', start: '2026-01-14', end: '2026-01-23' }]);
    expect(prompt.summary).toEqual(['moved “Build” 2 days later (Jan 14 – Jan 23)']);
    expect(prompt.spec).toEqual({ tasks: [design, { ...build, start: '2026-01-14', end: '2026-01-23' }, ship] });
  });

  it('resizes from the end grip and from the start grip', async () => {
    const first = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={first} />);
    await drag(screen.getByTestId('genui-tl-end-design'), 26, 0);
    await send();
    expect(onlyPrompt(first)).toMatchObject({
      changes: [{ op: 'set_dates', task: 'design', start: '2026-01-05', end: '2026-01-10' }],
      summary: ['made “Design” 6 days (Jan 5 – Jan 10)'],
    });
    // Sent: the surface waits for the agent's next version; a new one starts over.
    const second = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={second} />);
    await drag(screen.getByTestId('genui-tl-start-build'), -52, 0);
    await send();
    expect(onlyPrompt(second)).toMatchObject({
      changes: [{ op: 'set_dates', task: 'build', start: '2026-01-10', end: '2026-01-21' }],
      summary: ['made “Build” 12 days (Jan 10 – Jan 21)'],
    });
  });

  it('sends nothing for less than half a day', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={onEvent} />);
    await drag(screen.getByTestId('genui-tl-bar-build'), 12, 0);
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('genui-changes')).toBeNull();
  });
});

describe('timeline on the fitted canvas', () => {
  it('inline, the drawing fills the card’s width, up to 2×', async () => {
    await render(<Surface surface={timelineDetails} onEvent={jest.fn()} />);
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: 200, height: 400 });
    expect(drawnScale()).toBeLessThan(1);
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: 5000, height: 400 });
    expect(drawnScale()).toBe(2);
  });

  it('stops the scroll once a long-press drag of a bar starts, and scrolls again after the drop', async () => {
    await render(<Surface surface={timelineDetails} onEvent={jest.fn()} />);
    expect(canvasScroll().props.scrollEnabled).toBe(true);
    const f = finger(screen.getByTestId('genui-tl-bar-design'));
    await f.down();
    await f.rest();
    expect(canvasScroll().props.scrollEnabled).toBe(false);
    await f.up();
    expect(canvasScroll().props.scrollEnabled).toBe(true);
  });
});

describe('timeline: dependencies', () => {
  it('drags a task’s ● onto another task: add_dependency', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={onEvent} />);
    // Design's row is centered at 48, Ship's (under the Phase 2 heading) at 150.
    await drag(screen.getByTestId('genui-tl-link-design'), 0, 102);
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'add_dependency', task: 'ship', on: 'design' }]);
    expect(prompt.summary).toEqual(['made “Ship” wait for “Design”']);
    expect(prompt.spec.tasks[2].dependsOn).toEqual(['build', 'design']);
  });

  it('refuses a link that would make a loop', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={onEvent} />);
    // Ship onto Design: Design would wait for Ship, which waits for it.
    await drag(screen.getByTestId('genui-tl-link-ship'), -400, -102);
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('genui-changes')).toBeNull();
  });

  it('taps a dependency: Remove sends remove_dependency, Ask asks about it', async () => {
    const onEvent = jest.fn();
    const onAsk = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={onEvent} onAsk={onAsk} />);
    await fireEvent.press(screen.getByTestId('genui-tl-dep-build-design'));
    expect(screen.getByTestId('genui-tl-details')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('genui-tl-ask'));
    expect(onAsk).toHaveBeenCalledWith('About the dependency “Build waits for Design” in the “Plan” timeline (plan): ');
    await fireEvent.press(screen.getByTestId('genui-tl-unlink'));
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'remove_dependency', task: 'build', on: 'design' }]);
    expect(prompt.summary).toEqual(['“Build” no longer waits for “Design”']);
  });

  it('draws dependencies in the desktop’s colors, not all red', async () => {
    // The svg host keeps a color processed: compare with a path drawn in the expected one.
    const stroke = async (id: string, expected: string) => {
      const drawn = screen.getByTestId(id).props.stroke;
      await render(
        <Svg>
          <Path testID="expected" d="M0,0" stroke={expected} />
        </Svg>,
      );
      expect(drawn).toEqual(screen.getByTestId('expected').props.stroke);
    };
    // The fixture's chain ends last: both links are on the critical path.
    await render(<Surface surface={timelineDetails} />);
    await stroke('genui-tl-path-build-design', alpha(colors.accent, 0.8));
    // Off the critical path: the line color; a task that starts before its dependency ends: danger.
    const side = { id: 'side', label: 'Side', start: '2026-01-12', end: '2026-01-13', dependsOn: ['design'] };
    const late = { id: 'late', label: 'Late', start: '2026-01-08', end: '2026-01-30', dependsOn: ['design'] };
    const tasks = withTasks([timelineDetails.spec.tasks[0], side, late]);
    await render(<Surface surface={tasks} />);
    await stroke('genui-tl-path-side-design', alpha(colors.muted, 0.85));
    await render(<Surface surface={tasks} />);
    await stroke('genui-tl-path-late-design', colors.danger);
  });
});

describe('timeline: tasks', () => {
  it('taps a task: its details, Ask about it, Delete removes it and its links', async () => {
    const onEvent = jest.fn();
    const onAsk = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={onEvent} onAsk={onAsk} />);
    await tap(screen.getByTestId('genui-tl-bar-design'));
    expect(screen.getByTestId('genui-tl-details')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('genui-tl-ask'));
    expect(onAsk).toHaveBeenCalledWith('About task “Design” in the “Plan” timeline (plan): ');
    await fireEvent.press(screen.getByTestId('genui-tl-delete'));
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'remove_task', task: 'design' }]);
    expect(prompt.summary).toEqual(['removed “Design” (“Build” no longer waits for it)']);
    const { dependsOn: _gone, ...unlinked } = build;
    expect(prompt.spec).toEqual({ tasks: [unlinked, ship] });
  });

  it('selects a task from its name too', async () => {
    await render(<Surface surface={timelineDetails} />);
    await fireEvent.press(screen.getByTestId('genui-tl-label-ship'));
    expect(screen.getByTestId('genui-tl-details')).toBeTruthy();
    expect(screen.queryByTestId('genui-tl-delete')).toBeNull();
  });

  it('adds a five-day task after the last one: add_task', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('genui-tl-add'));
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    const added = { id: 'task-4', label: 'Task 4', start: '2026-01-24', end: '2026-01-28' };
    expect(prompt.changes).toEqual([{ op: 'add_task', task: added }]);
    expect(prompt.summary).toEqual(['added task “Task 4” (Jan 24 – Jan 28)']);
    expect(prompt.spec).toEqual({ tasks: [design, build, ship, added] });
  });

  it('is read-only without onEvent: no add, no grips, no link handles', async () => {
    await render(<Surface surface={timelineDetails} />);
    expect(screen.queryByTestId('genui-tl-add')).toBeNull();
    expect(screen.queryByTestId('genui-tl-end-design')).toBeNull();
    expect(screen.queryByTestId('genui-tl-link-design')).toBeNull();
    for (const label of ['Design', 'Build', 'Ship', 'Phase 1', 'Phase 2']) expect(screen.getByText(label)).toBeTruthy();
  });
});

describe('timeline: edits gathered until Send', () => {
  it('a move and an added task wait as “2 changes”; Send sends them in the desktop order', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={onEvent} />);
    await drag(screen.getByTestId('genui-tl-bar-build'), 52, 0);
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.getByText('1 change')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('genui-tl-add'));
    expect(screen.getByText('2 changes')).toBeTruthy();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([
      { op: 'set_dates', task: 'build', start: '2026-01-14', end: '2026-01-23' },
      { op: 'add_task', task: { id: 'task-4', label: 'Task 4', start: '2026-01-24', end: '2026-01-28' } },
    ]);
    expect(prompt.summary).toEqual(['moved “Build” 2 days later (Jan 14 – Jan 23)', 'added task “Task 4” (Jan 24 – Jan 28)']);
  });

  it('Discard puts the bars back', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={timelineDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('genui-tl-add'));
    expect(screen.getByText('Task 4')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('genui-discard'));
    expect(screen.queryByText('Task 4')).toBeNull();
    expect(screen.queryByTestId('genui-changes')).toBeNull();
    expect(onEvent).not.toHaveBeenCalled();
  });
});

describe('timeline: the date header', () => {
  const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86400000;

  it('the numbers under the Today chip are not drawn; the others are', async () => {
    jest.setSystemTime(new Date('2026-01-06T12:00:00Z'));
    await render(<Surface surface={timelineDetails} />);
    expect(screen.getByText('Today')).toBeTruthy();
    const drawn = (d: number) => screen.queryByTestId(`genui-tl-tick-${d}`);
    expect(drawn(day(2026, 1, 3))).toBeTruthy();
    expect(drawn(day(2026, 1, 8))).toBeTruthy();
    expect(drawn(day(2026, 1, 6))).toBeNull();
    expect(drawn(day(2026, 1, 7))).toBeNull();
    expect(drawn(day(2026, 1, 9))).toBeTruthy();
  });
});
