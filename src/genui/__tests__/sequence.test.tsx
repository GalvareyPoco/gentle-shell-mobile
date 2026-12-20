import { fireEvent, render, screen } from '@testing-library/react-native';

import { Surface } from '../Surface';
import { sequenceDetails } from '../testing/fixtures';
import { drag, finger, tap } from '../testing/gesture';
import { canvasScroll, drawnScale, lastEvent, onlyPrompt } from '../testing/surface';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

const participants = [
  { id: 'user', label: 'User', kind: 'service' },
  { id: 'app', label: 'App', kind: 'service' },
  { id: 'auth', label: 'Auth', kind: 'service' },
];
const m1 = { id: 'm1', from: 'user', to: 'app', label: 'sign in', kind: 'sync' };
const m2 = { id: 'm2', from: 'app', to: 'auth', label: 'verify', kind: 'async' };
const m3 = { id: 'm3', from: 'auth', to: 'app', label: 'token', kind: 'return' };
const m4 = { id: 'm4', from: 'app', to: 'app', label: 'store', kind: 'self' };
const fragment = { id: 'f1', kind: 'alt', label: 'valid', from: 'm2', to: 'm3', else: [{ at: 'm3', label: 'invalid' }] };

const send = () => fireEvent.press(screen.getByTestId('genui-send'));

fakeTimeHere();

describe('sequence: the desktop look', () => {
  it('draws participant cards with their kind, message label pills and fragment tags', async () => {
    await render(<Surface surface={sequenceDetails} />);
    for (const label of ['User', 'App', 'Auth']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getAllByText('service')).toHaveLength(3);
    for (const label of ['sign in', 'verify', 'token', 'store']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText('alt')).toBeTruthy();
    expect(screen.getByText('[valid]')).toBeTruthy();
    expect(screen.getByText('[invalid]')).toBeTruthy();
  });
});

describe('sequence on the fitted canvas', () => {
  it('inline, the drawing fills the card’s width, up to 2×', async () => {
    await render(<Surface surface={sequenceDetails} onEvent={jest.fn()} />);
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: 200, height: 400 });
    expect(drawnScale()).toBeLessThan(1);
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: 5000, height: 400 });
    expect(drawnScale()).toBe(2);
  });

  it('stops the scroll once a long-press drag starts, and scrolls again after the drop', async () => {
    await render(<Surface surface={sequenceDetails} onEvent={jest.fn()} />);
    expect(canvasScroll().props.scrollEnabled).toBe(true);
    const f = finger(screen.getByTestId('genui-seq-participant-auth'));
    await f.down();
    await f.rest();
    expect(canvasScroll().props.scrollEnabled).toBe(false);
    await f.up();
    expect(canvasScroll().props.scrollEnabled).toBe(true);
  });

  it('a finger that went past the slop and came back is not a tap', async () => {
    await render(<Surface surface={sequenceDetails} />);
    const f = finger(screen.getByTestId('genui-seq-participant-app'));
    await f.down();
    await f.moveTo(40, 0);
    await f.moveTo(0, 0);
    await f.up();
    expect(screen.queryByTestId('genui-seq-details')).toBeNull();
  });
});

describe('sequence: reorder by dragging', () => {
  it('drags a participant one lane left: order_participants', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={sequenceDetails} onEvent={onEvent} />);
    await drag(screen.getByTestId('genui-seq-participant-auth'), -200, 0);
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt).toMatchObject({ id: 'login', version: 1 });
    expect(lastEvent(onEvent).kind).toBe('sequence');
    expect(prompt.changes).toEqual([{ op: 'order_participants', participants: ['user', 'auth', 'app'] }]);
    expect(prompt.summary).toEqual(['reordered the participants: User, Auth, App']);
    expect(prompt.spec).toEqual({ participants: [participants[0], participants[2], participants[1]], messages: [m1, m2, m3, m4], fragments: [fragment] });
  });

  it('drags a message down past two others: order_messages', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={sequenceDetails} onEvent={onEvent} />);
    await drag(screen.getByTestId('genui-seq-message-m1'), 0, 150);
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'order_messages', messages: ['m2', 'm3', 'm1', 'm4'] }]);
    expect(prompt.summary).toEqual(['moved message “sign in” to step 3']);
    expect(prompt.spec.messages.map((m: { id: string }) => m.id)).toEqual(['m2', 'm3', 'm1', 'm4']);
  });

  it('sends nothing for a drag that lands where it started, or a short move (a scroll)', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={sequenceDetails} onEvent={onEvent} />);
    await drag(screen.getByTestId('genui-seq-participant-app'), 30, 0);
    await drag(screen.getByTestId('genui-seq-message-m2'), 0, 10);
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('genui-changes')).toBeNull();
  });

  it('drags from one lifeline to another: add_message at the drop height', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={sequenceDetails} onEvent={onEvent} />);
    await drag(screen.getByTestId('genui-seq-lifeline-user'), 400, 0, { x: 9, y: 300 });
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    const added = { id: 'm5', from: 'user', to: 'auth', label: '', kind: 'sync' };
    expect(prompt.changes).toEqual([{ op: 'add_message', message: added, index: 4 }]);
    expect(prompt.summary).toEqual(['added a message from User to Auth (step 5)']);
    expect(prompt.spec.messages).toEqual([m1, m2, m3, m4, added]);
  });

  it('is read-only without onEvent: no lifeline grips, no Delete', async () => {
    await render(<Surface surface={sequenceDetails} />);
    expect(screen.queryByTestId('genui-seq-lifeline-user')).toBeNull();
    expect(screen.queryByTestId('genui-seq-delete')).toBeNull();
  });
});

describe('sequence: details, Ask about and Delete', () => {
  it('taps a message: its details, kind pills, Ask about it and Delete', async () => {
    const onEvent = jest.fn();
    const onAsk = jest.fn();
    await render(<Surface surface={sequenceDetails} onEvent={onEvent} onAsk={onAsk} />);
    expect(screen.queryByTestId('genui-seq-details')).toBeNull();
    await tap(screen.getByTestId('genui-seq-message-m2'));
    expect(screen.getByTestId('genui-seq-details')).toBeTruthy();
    expect(screen.getByText('App → Auth · step 2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('genui-seq-ask'));
    expect(onAsk).toHaveBeenCalledWith('About message “verify” in the “Login” sequence diagram (login): ');
    await fireEvent.press(screen.getByTestId('genui-seq-delete'));
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'remove_message', message: 'm2' }]);
    expect(prompt.summary).toEqual(['removed message “verify”']);
    // The fragment that started at it shrinks to the next message; its else goes.
    expect(prompt.spec).toEqual({
      participants,
      messages: [m1, m3, m4],
      fragments: [{ id: 'f1', kind: 'alt', label: 'valid', from: 'm3', to: 'm3' }],
    });
  });

  it('changes a message’s kind from its pills: update_message', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={sequenceDetails} onEvent={onEvent} />);
    await tap(screen.getByTestId('genui-seq-message-m1'));
    await fireEvent.press(screen.getByTestId('genui-seq-message-kind-async'));
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'update_message', message: 'm1', kind: 'async' }]);
    expect(prompt.summary).toEqual(['made “sign in” async']);
  });

  it('names a message without a label by its ends', async () => {
    const onAsk = jest.fn();
    await render(<Surface surface={{ ...sequenceDetails, spec: { messages: [{ id: 'x', from: 'a', to: 'b' }] } }} onAsk={onAsk} />);
    await tap(screen.getByTestId('genui-seq-message-x'));
    await fireEvent.press(screen.getByTestId('genui-seq-ask'));
    expect(onAsk).toHaveBeenCalledWith('About message “a → b” in the “Login” sequence diagram (login): ');
  });

  it('taps a participant: Ask about it, and Delete removes it with its messages', async () => {
    const onEvent = jest.fn();
    const onAsk = jest.fn();
    await render(<Surface surface={sequenceDetails} onEvent={onEvent} onAsk={onAsk} />);
    await tap(screen.getByTestId('genui-seq-participant-app'));
    await fireEvent.press(screen.getByTestId('genui-seq-ask'));
    expect(onAsk).toHaveBeenCalledWith('About participant “App” in the “Login” sequence diagram (login): ');
    await fireEvent.press(screen.getByTestId('genui-seq-delete'));
    expect(onEvent).not.toHaveBeenCalled();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'remove_participant', participant: 'app' }]);
    expect(prompt.summary).toEqual(['removed participant “App” (and its 4 messages)']);
    expect(prompt.spec).toEqual({ participants: [participants[0], participants[2]], messages: [], fragments: [] });
  });

  it('read-only, a tap still shows the details, without Ask when nobody asks', async () => {
    await render(<Surface surface={sequenceDetails} />);
    await tap(screen.getByTestId('genui-seq-participant-user'));
    expect(screen.getByTestId('genui-seq-details')).toBeTruthy();
    expect(screen.queryByTestId('genui-seq-ask')).toBeNull();
  });
});

describe('sequence: edits gathered until Send', () => {
  it('a reorder and a kind change wait as “2 changes”; Send sends them as one event', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={sequenceDetails} onEvent={onEvent} />);
    await drag(screen.getByTestId('genui-seq-participant-auth'), -200, 0);
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.getByText('1 change')).toBeTruthy();
    await tap(screen.getByTestId('genui-seq-message-m1'));
    await fireEvent.press(screen.getByTestId('genui-seq-message-kind-async'));
    expect(screen.getByText('2 changes')).toBeTruthy();
    await send();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([
      { op: 'order_participants', participants: ['user', 'auth', 'app'] },
      { op: 'update_message', message: 'm1', kind: 'async' },
    ]);
    expect(prompt.summary).toEqual(['reordered the participants: User, Auth, App', 'made “sign in” async']);
  });

  it('the card and its full-screen view edit one draft', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={sequenceDetails} onEvent={onEvent} />);
    await drag(screen.getAllByTestId('genui-seq-participant-auth')[0], -200, 0);
    await fireEvent.press(screen.getByLabelText(/full screen$/));
    expect(screen.getAllByText('1 change')).toHaveLength(2);
    const sends = screen.getAllByTestId('genui-send');
    await fireEvent.press(sends[sends.length - 1]);
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'order_participants', participants: ['user', 'auth', 'app'] }]);
  });
});
