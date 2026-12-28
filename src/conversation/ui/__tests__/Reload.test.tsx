import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import type { RelayMessage } from '../../../relay/protocol';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { ConversationView } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'T', cwd: '/home/me/shop', state: 'idle', since: 1 };
const field = () => screen.getByLabelText('Message to the agent');
const alert = () => screen.getByRole('alert').props.children;
let machines = 0;

async function open(offers = true) {
  const relay = fakeRelay({ sessions: [SESSION], hello: { type: 'hello', version: 1, ...(offers ? { restartIfIdle: true } : {}) } });
  await pump();
  await act(async () => void (await relay.client.list()));
  machines++;
  await visit(relay);
  return relay;
}
async function visit(relay: ReturnType<typeof fakeRelay>) {
  const view = await render(<ConversationView relay={relay.client} machineId={`reload-${machines}`} sessionId="s-1" title="T" machineName="Workstation" onBack={() => undefined} />);
  await pump();
  return view;
}
async function send(text: string, button = 'Send') {
  await fireEvent.changeText(field(), text);
  await fireEvent.press(screen.getByLabelText(button));
  await pump();
}

describe('/reload in the composer', () => {
  it('restarts the idle session, never reaching the agent as text, and shows it again', async () => {
    const relay = await open();
    await send('/reload');
    expect(relay.sent('restart')).toMatchObject([{ session: 's-1', cwd: '/home/me/shop', resume: '/home/me/.pi/agent/sessions/s-1.jsonl', ifIdle: true }]);
    expect(relay.actions()).toEqual([]);
    expect(relay.host.attachCount).toBe(2);
    expect(field().props.value).toBe('');
    expect(field().props.editable).toBe(true);
  });

  it('while it restarts it says so and takes nothing', async () => {
    const relay = await open();
    const pass = relay.conn().onSend!;
    relay.conn().onSend = (message: RelayMessage) => (message.type === 'restart' || message.type === 'browse' ? undefined : pass(message));
    await send('/reload');
    expect(screen.getByText('Reloading the session…')).toBeTruthy();
    expect(field().props.editable).toBe(false);
    await act(async () => relay.client.close());
    await pump();
    expect(field().props.value).toBe('/reload');
  });

  it('a working session isn’t restarted, and it says why, the text kept', async () => {
    const relay = await open();
    await send('List the files');
    await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
    await pump();
    await send('/reload', 'Steer the running agent');
    expect(alert()).toBe('This session is still working or waits for your answer. Try again once it finishes.');
    expect(field().props.value).toBe('/reload');
    expect(relay.sent('restart')).toEqual([]);
  });

  it('the menu offers it when the server does', async () => {
    await open();
    await fireEvent.changeText(field(), '/rel');
    await pump();
    expect(within(screen.getByLabelText('Commands')).getByText('Restart Gentle Shell, keeping the conversation')).toBeTruthy();
  });

  it('an older server: the menu leaves it out, and typed it says so and sends nothing', async () => {
    const relay = await open(false);
    await fireEvent.changeText(field(), '/rel');
    await pump();
    expect(screen.queryByLabelText('Commands')).toBeNull();
    await send('/reload');
    expect(alert()).toBe('Update Gentle Shell’s server on this machine to reload its sessions from here.');
    expect([relay.actions(), relay.sent('restart')]).toEqual([[], []]);
    expect(field().props.value).toBe('/reload');
  });

  it('with words after it, it is a message', async () => {
    const relay = await open();
    await send('/reload now');
    expect(relay.actions()).toEqual([{ type: 'prompt', message: '/reload now' }]);
  });

  describe('in a chat left before it ends', () => {
    const FAILED = 'Couldn’t reload it: that session is running a turn';
    async function reloadAndLeave() {
      const relay = await open();
      const conn = relay.conn();
      const pass = conn.onSend!;
      const held: RelayMessage[] = [];
      conn.onSend = (message: RelayMessage) => (message.type === 'restart' || message.type === 'browse' ? void held.push(message) : pass(message));
      await send('/reload');
      await screen.unmount();
      await pump();
      const confirm = async () => {
        conn.onSend = pass;
        await act(async () => held.forEach((message) => pass(message)));
        await pump();
      };
      const refuse = async () => {
        conn.onSend = pass;
        const { id } = held.find((message) => message.type === 'restart')!;
        await act(async () => conn.deliver({ type: 'error', id, message: 'that session is running a turn' }));
        await pump();
      };
      return { relay, confirm, refuse };
    }

    it('it doesn’t stay in the draft once it worked, and the session is followed no longer', async () => {
      const { relay, confirm } = await reloadAndLeave();
      await confirm();
      expect(relay.host.isAttached('s-1', relay.conn())).toBe(false);
      await visit(relay);
      expect(field().props.value).toBe('');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(relay.sent('restart')).toHaveLength(1);
    });

    it('it comes back with its reason, said in one place, when it failed', async () => {
      const { relay, refuse } = await reloadAndLeave();
      await refuse();
      await visit(relay);
      expect(field().props.value).toBe('/reload');
      expect(screen.getAllByRole('alert').map((said) => said.props.children)).toEqual([FAILED]);
    });

    it('open again before it ends, it takes nothing meanwhile and its end is seen there', async () => {
      const worked = await reloadAndLeave();
      await visit(worked.relay);
      expect(screen.getByText('Reloading the session…')).toBeTruthy();
      expect(field().props.editable).toBe(false);
      await worked.confirm();
      expect([field().props.value, field().props.editable]).toEqual(['', true]);
      await screen.unmount();
      const failed = await reloadAndLeave();
      await visit(failed.relay);
      await failed.refuse();
      expect(field().props.value).toBe('/reload');
      expect(screen.getAllByRole('alert').map((said) => said.props.children)).toEqual([FAILED]);
    });
  });
});
