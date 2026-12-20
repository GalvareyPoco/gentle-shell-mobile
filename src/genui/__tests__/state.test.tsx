import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { stateCanvas } from '../layout/state';
import { parseMachine } from '../model/state';
import { Surface } from '../Surface';
import { stateDetails } from '../testing/fixtures';
import { drag, tap } from '../testing/gesture';
import { flatStyle, lastEvent, onlyPrompt, zoomDrawing } from '../testing/surface';
import { snap } from '../ui/drag';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

fakeTimeHere();

describe('the state machine, drawn as the desktop draws it', () => {
  it('marks the current state (its dot and "current") and labels transitions event [guard] / action', async () => {
    await render(<Surface surface={stateDetails} />);
    expect(screen.getByTestId('genui-state-closed').props.accessibilityLabel).toMatch(/^Closed, /);
    expect(screen.getByTestId('genui-state-open').props.accessibilityLabel).toBe('Open');
    expect(flatStyle(screen.getByTestId('genui-state-closed')).borderWidth).toBe(2);
    expect(within(screen.getByTestId('genui-transition-open->closed')).getByText('pull [free] / lock')).toBeTruthy();
    // Initial and final states are small shapes, not cards.
    expect(flatStyle(screen.getByTestId('genui-state-start'))).toMatchObject({ width: 22, height: 22 });
  });

  it('full screen: a state added at the right and the initial dot at the left stay inside the drawing', async () => {
    await render(<Surface surface={stateDetails} onEvent={jest.fn()} />);
    await fireEvent.press(screen.getByLabelText(/full screen$/));
    await fireEvent.press(screen.getAllByTestId('genui-add-state').at(-1)!);
    const d = zoomDrawing();
    const boxes = screen
      .getAllByTestId(/^genui-state-/)
      .map((el) => flatStyle(el) as { left: number; top: number; width: number; height: number })
      .filter((b) => typeof b.left === 'number');
    expect(boxes.length).toBeGreaterThan(stateDetails.spec.states.length);
    for (const b of boxes) {
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.top).toBeGreaterThanOrEqual(0);
      expect(b.left + b.width).toBeLessThanOrEqual(d.w);
      expect(b.top + b.height).toBeLessThanOrEqual(d.h);
    }
  });
});

describe('selecting and asking', () => {
  it('asks about a state and a transition', async () => {
    const onAsk = jest.fn();
    await render(<Surface surface={stateDetails} onAsk={onAsk} />);
    await tap(screen.getByTestId('genui-state-open'));
    await fireEvent.press(screen.getByTestId('genui-state-ask'));
    expect(onAsk).toHaveBeenLastCalledWith('About state “Open” in the “Door” state machine (door): ');
    await fireEvent.press(screen.getByTestId('genui-transition-closed->open'));
    await fireEvent.press(screen.getByTestId('genui-state-ask'));
    expect(onAsk).toHaveBeenLastCalledWith('About the transition “push” (Closed → Open) in the “Door” state machine (door): ');
  });

  it('read-only: no Add state, the details only ask', async () => {
    await render(<Surface surface={stateDetails} onAsk={jest.fn()} />);
    expect(screen.queryByTestId('genui-add-state')).toBeNull();
    await tap(screen.getByTestId('genui-state-open'));
    expect(screen.getByTestId('genui-state-ask')).toBeTruthy();
    for (const id of ['genui-state-rename', 'genui-state-delete', 'genui-state-current', 'genui-state-kind']) expect(screen.queryByTestId(id)).toBeNull();
  });
});

describe('editing, sent as the desktop’s change list', () => {
  it('long-press and drag moves a state on the grid', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={stateDetails} onEvent={onEvent} />);
    const slot = stateCanvas(parseMachine(stateDetails.spec)).slots.get('open')!;
    await drag(screen.getByTestId('genui-state-open'), 41, -19);
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent)).toMatchObject({
      id: 'door',
      version: 1,
      changes: [{ op: 'move', state: 'open', x: snap(slot.x + 41), y: snap(slot.y - 19) }],
      summary: ['moved “Open”'],
    });
    expect(lastEvent(onEvent).kind).toBe('state');
  });

  it('Make current sets the current state', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={stateDetails} onEvent={onEvent} />);
    await tap(screen.getByTestId('genui-state-closed'));
    expect(screen.queryByTestId('genui-state-current')).toBeNull();
    await tap(screen.getByTestId('genui-state-open'));
    await fireEvent.press(screen.getByTestId('genui-state-current'));
    expect(screen.getByTestId('genui-state-open').props.accessibilityLabel).toMatch(/^Open, /);
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent)).toMatchObject({ changes: [{ op: 'set_current', state: 'open' }], summary: ['made “Open” the current state'] });
  });

  it('adds a state, named at once', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={stateDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('genui-add-state'));
    const field = screen.getByTestId('genui-rename-field');
    await fireEvent.changeText(field, 'Locked');
    await fireEvent(field, 'submitEditing');
    await fireEvent.press(screen.getByTestId('genui-send'));
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'add_state', state: expect.objectContaining({ id: 'state-5', label: 'Locked', kind: 'normal' }) }]);
    expect(prompt.summary).toEqual(['added state “Locked”']);
  });

  it('removes a state with its transitions', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={stateDetails} onEvent={onEvent} />);
    await tap(screen.getByTestId('genui-state-open'));
    await fireEvent.press(screen.getByTestId('genui-state-delete'));
    expect(screen.queryByTestId('genui-state-open')).toBeNull();
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent)).toMatchObject({ changes: [{ op: 'remove_state', state: 'open' }], summary: ['removed “Open” (and its 3 transitions)'] });
  });

  it('adds a transition: Add transition, tap the target, name its event', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={stateDetails} onEvent={onEvent} />);
    await tap(screen.getByTestId('genui-state-open'));
    await fireEvent.press(screen.getByTestId('genui-state-connect'));
    await tap(screen.getByTestId('genui-state-end'));
    const field = screen.getByTestId('genui-rename-field');
    await fireEvent.changeText(field, 'finish');
    await fireEvent(field, 'submitEditing');
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent)).toMatchObject({
      changes: [{ op: 'add_transition', transition: { id: 'open->end', from: 'open', to: 'end', event: 'finish' } }],
      summary: ['added transition “finish” (“Open” → a final state)'],
    });
  });

  it('removes a transition and changes a state’s kind', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={stateDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('genui-transition-open->open'));
    await fireEvent.press(screen.getByTestId('genui-state-delete'));
    await tap(screen.getByTestId('genui-state-closed'));
    await fireEvent.press(screen.getByTestId('genui-state-kind-choice'));
    await fireEvent.press(screen.getByTestId('genui-send'));
    expect(onlyPrompt(onEvent)).toMatchObject({
      changes: [
        { op: 'remove_transition', transition: 'open->open' },
        { op: 'update_state', state: 'closed', kind: 'choice' },
      ],
      summary: ['removed transition “wait” (“Open” → “Open”)', 'made “Closed” a choice state'],
    });
  });
});
