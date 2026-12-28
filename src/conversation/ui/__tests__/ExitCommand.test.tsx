import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { fakeRelay, pump } from '../../../testing/relayHarness';
import { ConversationView } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };

async function open(onCloseTab?: () => void) {
  const relay = fakeRelay({ sessions: [SESSION] });
  await pump();
  const node = <ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" machineId="exit" onBack={() => undefined} onCloseTab={onCloseTab} />;
  const view = await render(node);
  await pump();
  return { relay, view, node };
}

const field = () => screen.getByLabelText('Message to the agent');
async function send(text: string, button = 'Send') {
  await fireEvent.changeText(field(), text);
  await fireEvent.press(screen.getByLabelText(button));
  await pump();
}

describe('/exit and /quit in the composer (builtins.rs Exit)', () => {
  it.each(['/exit', '/quit'])('%s closes the tab, sends the machine nothing and leaves no draft for the next visit', async (command) => {
    let unmount: () => unknown = () => undefined;
    const close = jest.fn(() => void unmount());
    const { relay, view, node } = await open(close);
    unmount = () => view.unmount();
    await send(command);
    expect(close).toHaveBeenCalledTimes(1);
    expect(relay.actions()).toEqual([]);
    expect(relay.sent('close')).toEqual([]);
    await render(node);
    await pump();
    expect(field().props.value).toBe('');
  });

  it('closes while the agent works too: never a message in its queue', async () => {
    const close = jest.fn();
    const { relay } = await open(close);
    await send('List the files');
    await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
    await pump();
    const before = relay.actions().length;
    await send('/quit', 'Steer the running agent');
    expect(close).toHaveBeenCalledTimes(1);
    expect(relay.actions()).toHaveLength(before);
  });

  it('without a tab to close, it says so, keeps the text and sends nothing', async () => {
    const { relay } = await open();
    await send('/exit');
    expect(relay.actions()).toEqual([]);
    expect(screen.getByText('There is no tab to close here. Nothing was sent.')).toBeTruthy();
    expect(field().props.value).toBe('/exit');
    await fireEvent.changeText(field(), '');
  });

  it('plain exit still goes to the agent', async () => {
    const close = jest.fn();
    const { relay } = await open(close);
    await send('exit');
    expect(relay.actions()).toEqual([{ type: 'prompt', message: 'exit' }]);
    expect(close).not.toHaveBeenCalled();
  });

  it('the menu offers both; a pick fills the name in and Send closes', async () => {
    const close = jest.fn();
    await open(close);
    await fireEvent.changeText(field(), '/ex');
    await pump();
    const menu = screen.getByLabelText('Commands');
    expect(within(menu).getByText('Close the tab; the session keeps running')).toBeTruthy();
    await fireEvent.press(within(menu).getByLabelText('/exit'));
    expect(close).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Send'));
    expect(close).toHaveBeenCalledTimes(1);
  });
});
