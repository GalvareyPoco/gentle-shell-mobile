import { fireEvent, render, screen } from '@testing-library/react-native';

import { Surface } from '../Surface';
import { checklistDetails, runPlanDetails } from '../testing/fixtures';
import { finger } from '../testing/gesture';
import { clone, lastEvent, onlyPrompt, sentPrompt } from '../testing/surface';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

/** The pending footer's Send to agent. */
const sendAll = () => fireEvent.press(screen.getByTestId('genui-send'));
const select = (id: string) => fireEvent.press(screen.getByTestId(`checklist-item-${id}`));
const labels = (items: { label: string; items?: { label: string }[] }[]): string[] =>
  items.flatMap((i) => [i.label, ...(i.items ?? []).map((s) => `  ${s.label}`)]);

fakeTimeHere();

describe('the list', () => {
  it('counts items with one level of sub-items and shows each status; read-only, nothing to check', async () => {
    await render(<Surface surface={checklistDetails} />);
    expect(screen.getByText('1 of 5 done')).toBeTruthy();
    expect(screen.getByText('Unit')).toBeTruthy();
    expect(screen.getByLabelText('failed')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('plain labels get the desktop’s ids', async () => {
    const onEvent = jest.fn();
    const surface = { id: 'p', version: 1, kind: 'checklist', title: 'Plain', spec: { items: ['Write tests', { text: 'Ship' }] } };
    await render(<Surface surface={surface} onEvent={onEvent} />);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Ship' }));
    await sendAll();
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'toggle', item: 'ship', done: true }]);
  });

  it('an empty list says so and still offers Add item', async () => {
    await render(<Surface surface={{ id: 'e', version: 1, kind: 'checklist', title: 'Empty', spec: { items: [] } }} onEvent={jest.fn()} />);
    expect(screen.getByTestId('checklist-empty')).toBeTruthy();
    expect(screen.getByTestId('checklist-add')).toBeTruthy();
  });
});

describe('checking', () => {
  it('gathers a toggle until Send to agent, then waits for the next version', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Ship it' }));
    expect(onEvent).not.toHaveBeenCalled();
    await sendAll();
    expect(onlyPrompt(onEvent)).toMatchObject({
      id: 'steps',
      version: 4,
      changes: [{ op: 'toggle', item: 'c', done: true }],
      summary: ['checked “Ship it”'],
    });
    expect(lastEvent(onEvent).kind).toBe('checklist');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Read the code' }));
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it('unchecks a done item', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Read the code' }));
    await sendAll();
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'toggle', item: 'a', done: false }]);
  });

  it('a check and a rename wait as “2 changes”; Send sends them in the desktop order (edits, then checks)', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Ship it' }));
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.getByText('1 change')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Ship it' }).props.accessibilityState).toMatchObject({ checked: true });
    await select('a');
    await fireEvent.press(screen.getByTestId('checklist-rename-a'));
    await fireEvent.changeText(screen.getByTestId('checklist-rename-input'), 'Read it');
    await fireEvent(screen.getByTestId('checklist-rename-input'), 'submitEditing');
    expect(screen.getByText('2 changes')).toBeTruthy();
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([
      { op: 'edit', item: 'a', label: 'Read it' },
      { op: 'toggle', item: 'c', done: true },
    ]);
    expect(prompt.summary).toEqual(['renamed “Read the code” to “Read it”', 'checked “Ship it”']);
  });
});

describe('renaming', () => {
  it('a selected row’s Rename edits its label: edit op, “renamed … to …”', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await select('c');
    await fireEvent.press(screen.getByTestId('checklist-rename-c'));
    const input = screen.getByTestId('checklist-rename-input');
    expect(input.props.value).toBe('Ship it');
    await fireEvent.changeText(input, ' Ship on Friday ');
    await fireEvent(input, 'submitEditing');
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'edit', item: 'c', label: 'Ship on Friday' }]);
    expect(prompt.summary).toEqual(['renamed “Ship it” to “Ship on Friday”']);
    expect(prompt.spec.items[2].label).toBe('Ship on Friday');
  });

  it('an unchanged or empty label sends nothing', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await select('c');
    await fireEvent.press(screen.getByTestId('checklist-rename-c'));
    await fireEvent(screen.getByTestId('checklist-rename-input'), 'submitEditing');
    await select('a');
    await fireEvent.press(screen.getByTestId('checklist-rename-a'));
    await fireEvent.changeText(screen.getByTestId('checklist-rename-input'), '   ');
    await fireEvent(screen.getByTestId('checklist-rename-input'), 'submitEditing');
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('genui-changes')).toBeNull();
  });
});

describe('adding', () => {
  it('“Add item” appends one at the top level with a fresh id', async () => {
    const onEvent = jest.fn(() => new Promise(() => undefined));
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('checklist-add'));
    await fireEvent.changeText(screen.getByTestId('checklist-add-input'), 'Ship it');
    await fireEvent(screen.getByTestId('checklist-add-input'), 'submitEditing');
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'add', item: { id: 'ship-it', label: 'Ship it', done: false }, parent: null }]);
    expect(prompt.summary).toEqual(['added “Ship it”']);
    // Shown at once while the agent answers.
    expect(screen.getAllByText('Ship it')).toHaveLength(2);
  });

  it('a top-level row’s “Add a sub-item” adds under it', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await select('b');
    await fireEvent.press(screen.getByTestId('checklist-sub-b'));
    await fireEvent.changeText(screen.getByTestId('checklist-add-input'), 'E2E');
    await fireEvent(screen.getByTestId('checklist-add-input'), 'submitEditing');
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'add', item: { id: 'e2e', label: 'E2E', done: false }, parent: 'b' }]);
    expect(prompt.summary).toEqual(['added “E2E” under “Write tests”']);
    expect(labels(prompt.spec.items)).toEqual(['Read the code', 'Write tests', '  Unit', '  UI', '  E2E', 'Ship it']);
  });

  it('a sub-item has no “Add a sub-item” (one level, as the desktop)', async () => {
    await render(<Surface surface={checklistDetails} onEvent={jest.fn()} />);
    await select('b1');
    expect(screen.queryByTestId('checklist-sub-b1')).toBeNull();
  });
});

describe('removing', () => {
  it('removes an item and its sub-items: “removed … (and its 2 sub-items)”', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await select('b');
    await fireEvent.press(screen.getByTestId('checklist-remove-b'));
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'remove', item: 'b' }]);
    expect(prompt.summary).toEqual(['removed “Write tests” (and its 2 sub-items)']);
    expect(labels(prompt.spec.items)).toEqual(['Read the code', 'Ship it']);
  });
});

describe('reordering by the grip', () => {
  it('drags a top-level item to the top: order op, “reordered the list”', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await finger(screen.getByTestId('checklist-grip-c')).drag(0, -180);
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'order', parent: null, items: ['c', 'a', 'b'] }]);
    expect(prompt.summary).toEqual(['reordered the list']);
    expect(labels(prompt.spec.items)).toEqual(['Ship it', 'Read the code', 'Write tests', '  Unit', '  UI']);
  });

  it('drags a sub-item among its siblings', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await finger(screen.getByTestId('checklist-grip-b2')).drag(0, -50);
    await sendAll();
    expect(onlyPrompt(onEvent)).toMatchObject({
      changes: [{ op: 'order', parent: 'b', items: ['b2', 'b1'] }],
      summary: ['reordered the items under “Write tests”'],
    });
  });

  it('lifts the row while it is held and sends nothing until it drops; back in place sends nothing', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    const f = finger(screen.getByTestId('checklist-grip-c'));
    await f.down();
    await f.rest();
    await f.moveTo(0, -40);
    expect(screen.getByTestId('checklist-lifted')).toBeTruthy();
    expect(onEvent).not.toHaveBeenCalled();
    await f.moveTo(0, 0);
    await f.up();
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('genui-changes')).toBeNull();
  });

  it('a read-only list has no grip', async () => {
    await render(<Surface surface={checklistDetails} />);
    expect(screen.queryByTestId('checklist-grip-c')).toBeNull();
  });
});

describe('indenting', () => {
  it('Indent puts an item last under the item above it', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await select('c');
    await fireEvent.press(screen.getByTestId('checklist-indent-c'));
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'order', parent: 'b', items: ['b1', 'b2', 'c'] }]);
    expect(prompt.summary).toEqual(['moved “Ship it” under “Write tests”']);
    expect(labels(prompt.spec.items)).toEqual(['Read the code', 'Write tests', '  Unit', '  UI', '  Ship it']);
  });

  it('Outdent puts a sub-item back at the top level, right after its parent', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await select('b1');
    await fireEvent.press(screen.getByTestId('checklist-outdent-b1'));
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'order', parent: null, items: ['a', 'b', 'b1', 'c'] }]);
    expect(prompt.summary).toEqual(['moved “Unit” to the top level']);
  });

  it('the first item, and one with sub-items, cannot be indented; a top-level item cannot be outdented', async () => {
    await render(<Surface surface={checklistDetails} onEvent={jest.fn()} />);
    await select('a');
    expect(screen.getByTestId('checklist-indent-a').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByTestId('checklist-outdent-a')).toBeNull();
    await select('b');
    expect(screen.getByTestId('checklist-indent-b').props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('Ask about an item', () => {
  it('every row has its Ask; it fills the composer with the desktop’s reference and sends nothing', async () => {
    const onAsk = jest.fn();
    const onEvent = jest.fn();
    await render(<Surface surface={checklistDetails} onEvent={onEvent} onAsk={onAsk} />);
    expect(screen.getAllByTestId(/^checklist-ask-/)).toHaveLength(5);
    await fireEvent.press(screen.getByTestId('checklist-ask-b2'));
    expect(onAsk).toHaveBeenCalledWith('About the item “UI” (b2) in the “Steps” checklist (steps): ');
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('a closed list still takes questions', async () => {
    const onAsk = jest.fn();
    await render(<Surface surface={{ ...checklistDetails, closed: true }} onAsk={onAsk} />);
    await fireEvent.press(screen.getByTestId('checklist-ask-a'));
    expect(onAsk).toHaveBeenCalledWith('About the item “Read the code” (a) in the “Steps” checklist (steps): ');
  });
});

describe('Run plan on and off', () => {
  it('turns a checklist into a run plan: run_mode on', async () => {
    const onEvent = jest.fn(() => new Promise(() => undefined));
    await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('checklist-run-plan'));
    expect(onEvent).not.toHaveBeenCalled();
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'run_mode', on: true }]);
    expect(prompt.summary).toEqual(['turned on Run plan']);
    expect(prompt.spec.run).toBe('idle');
    // The run bar shows at once.
    expect(screen.getByText('Run next')).toBeTruthy();
  });

  it('turns it off: run_mode off', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={runPlanDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('checklist-run-plan'));
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'run_mode', on: false }]);
    expect(prompt.summary).toEqual(['turned off Run plan']);
    expect(prompt.spec.run).toBeUndefined();
  });

  it('a read-only list has no Run plan toggle', async () => {
    await render(<Surface surface={checklistDetails} />);
    expect(screen.queryByTestId('checklist-run-plan')).toBeNull();
  });
});

describe('running a plan', () => {
  it('Run next and Run send the next pending step at once; Skip skips one on Send', async () => {
    for (const [button, mode] of [
      ['Run next', 'step'],
      ['Run', 'all'],
    ] as const) {
      const onEvent = jest.fn();
      await render(<Surface surface={runPlanDetails} onEvent={onEvent} />);
      await fireEvent.press(screen.getByText(button));
      expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'run', mode, item: 's2' }]);
    }
    const onEvent = jest.fn();
    await render(<Surface surface={runPlanDetails} onEvent={onEvent} />);
    expect(screen.queryByLabelText('Skip Install')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Skip Deploy'));
    await sendAll();
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'status', item: 's3', status: 'skipped' }]);
  });

  it('Run goes at once, with a skip made before it', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={runPlanDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByLabelText('Skip Deploy'));
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.getByText('1 change')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Run'));
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([
      { op: 'status', item: 's3', status: 'skipped' },
      { op: 'run', mode: 'all', item: 's2' },
    ]);
    expect(prompt.summary).toEqual(['skipped “Deploy”', 'ran the plan from step 2 “Migrate”']);
  });

  it('offers Stop while a step runs, and Stop goes at once', async () => {
    const running = clone(runPlanDetails);
    Object.assign(running.spec, { run: 'all' });
    Object.assign(running.spec.items[1], { status: 'running' });
    const onEvent = jest.fn();
    await render(<Surface surface={running} onEvent={onEvent} />);
    expect(screen.queryByText('Run next')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Stop'));
    expect(onlyPrompt(onEvent)).toMatchObject({ changes: [{ op: 'stop' }], summary: ['stopped the plan'] });
  });

  it('a failed step can be skipped, and a skipped one put back', async () => {
    const failed = clone(runPlanDetails);
    Object.assign(failed.spec.items[1], { status: 'failed' });
    Object.assign(failed.spec.items[2], { status: 'skipped' });
    const onEvent = jest.fn();
    await render(<Surface surface={failed} onEvent={onEvent} />);
    await fireEvent.press(screen.getByLabelText('Skip Migrate'));
    await sendAll();
    expect(sentPrompt(onEvent)).toMatchObject({ changes: [{ op: 'status', item: 's2', status: 'skipped' }], summary: ['skipped “Migrate”'] });
    await render(<Surface surface={failed} onEvent={onEvent} />);
    await fireEvent.press(screen.getByLabelText('Unskip Deploy'));
    await sendAll();
    expect(sentPrompt(onEvent)).toMatchObject({ changes: [{ op: 'status', item: 's3', status: 'pending' }], summary: ['set “Deploy” back to pending'] });
  });
});

describe('the run bar reads as the desktop’s (genui/checklist.rs 718-818)', () => {
  it('steps done or skipped of all, and the next step', async () => {
    await render(<Surface surface={runPlanDetails} onEvent={jest.fn()} />);
    expect(screen.getByText('1/3')).toBeTruthy();
    expect(screen.getByText('Next: step 2 · Migrate')).toBeTruthy();
  });

  it('busy as soon as a run was asked for, before a step runs: Stop only', async () => {
    const asked = clone(runPlanDetails);
    Object.assign(asked.spec, { run: 'step' });
    await render(<Surface surface={asked} onEvent={jest.fn()} />);
    expect(screen.getByText('Stop')).toBeTruthy();
    expect(screen.queryByText('Run')).toBeNull();
  });

  it('names the running step', async () => {
    const running = clone(runPlanDetails);
    Object.assign(running.spec, { run: 'all' });
    Object.assign(running.spec.items[1], { status: 'running' });
    await render(<Surface surface={running} onEvent={jest.fn()} />);
    expect(screen.getByText('Running step 2 · Migrate')).toBeTruthy();
  });

  it('every step through: Run and Run next are off', async () => {
    const through = clone(runPlanDetails);
    Object.assign(through.spec.items[1], { done: true });
    Object.assign(through.spec.items[2], { status: 'skipped' });
    await render(<Surface surface={through} onEvent={jest.fn()} />);
    expect(screen.getByText('3/3')).toBeTruthy();
    expect(screen.getByText('Every step is through')).toBeTruthy();
    expect(screen.getByLabelText('Run').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByLabelText('Run next').props.accessibilityState).toMatchObject({ disabled: true });
  });
});
