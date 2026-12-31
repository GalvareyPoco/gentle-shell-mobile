import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { AgentsDock } from '../../agents/AgentsDock';
import { ConversationView } from '../../conversation/ui/ConversationView';
import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { SessionEntry } from '../../relay/protocol';
import { MachineDesktop } from '../../settings/MachineDesktop';
import { FleetProvider } from '../../state/FleetContext';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { colors } from '../../theme';
import { UsageSheet } from '../../usage/UsageSheet';
import { DesktopLink } from '../desktopLink';
import { pickSession, USAGE_TEXT } from '../stats';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const session = (extra: Partial<SessionEntry> = {}): SessionEntry => ({ id: 's-1', title: 'T', cwd: '/home/me/shop', state: 'idle', since: 1, ...extra });

async function open(extra: Partial<SessionEntry>) {
  const relay = fakeRelay({ sessions: [session(extra)] });
  await pump();
  await relay.client.list();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="T" machineName="Box" onBack={() => undefined} />);
  await pump();
  return relay;
}
const press = async (label: string) => {
  await fireEvent.press(screen.getByLabelText(label));
  await pump();
};
const icons = () => within(screen.getByLabelText('Session status')).getAllByRole('button').map((b) => b.props.accessibilityLabel);
const CONTEXT = 'Context used: 64%. Session stats';

describe('a session Claude or Antigravity runs', () => {
  it.each(['claude', 'antigravity'] as const)('of %s offers only what it has: no jobs, changes, profile or review', async (agent) => {
    await open({ agent });
    expect(icons()).toEqual(['Helpers: 2 active of 3', 'Permission mode: Normal']);
    expect(screen.queryByText(/isn't available|unsupported/)).toBeNull();
    await press(CONTEXT);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByLabelText('Compact now')).toBeTruthy();
  });

  it('that can’t compact says so in place of the button', async () => {
    const relay = await open({ agent: 'antigravity' });
    relay.host.conversation('s-1').controls.cannotCompact = "Antigravity can't compact this conversation";
    await press(CONTEXT);
    await press('Compact now');
    expect(screen.getByText('Compacting this conversation isn’t available with Antigravity.')).toBeTruthy();
    expect(screen.queryByLabelText('Compact now')).toBeNull();
  });

  it('that takes over a session leaves nothing of the one before on screen', async () => {
    const relay = await open({});
    expect(icons()).toHaveLength(6);
    await act(async () => relay.host.setSessions([session({ agent: 'claude' })]));
    await pump();
    expect(icons()).toEqual(['Helpers: 2 active of 3', 'Permission mode: Normal']);
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), '/');
    await pump();
    const asked = () => relay.commands().filter((c) => c.type === 'get_commands').length;
    expect(asked()).toBe(1);
    await act(async () => relay.host.setSessions([session()]));
    await pump();
    expect(asked()).toBe(2);
    expect(icons()).toHaveLength(6);
  });

  it('says a subagent’s activity isn’t there, without asking for it', async () => {
    const relay = fakeRelay({ sessions: [session({ agent: 'claude' })] });
    await pump();
    await relay.client.list();
    const link = new DesktopLink(relay.client, 's-1');
    await render(<AgentsDock link={link} />);
    await pump();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'scout' })));
    await pump();
    expect(screen.getByText('What a subagent does isn’t available with Claude.')).toBeTruthy();
    expect(relay.sent('desktop').some((m) => String(m.payload).includes('get_subagent_thread'))).toBe(false);
    link.stop();
    relay.client.close();
  });

  it('says its usage isn’t there, in both tabs', async () => {
    const relay = fakeRelay({ sessions: [session({ agent: 'antigravity' })] });
    await pump();
    await relay.client.list();
    const link = new DesktopLink(relay.client, 's-1');
    await render(<UsageSheet link={link} top={0} bottom={0} onClose={() => undefined} />);
    await pump();
    const quiet = () => {
      expect(StyleSheet.flatten(screen.getByText('Usage isn’t available with Antigravity.').props.style).color).toBe(colors.muted);
      expect(screen.queryByText(USAGE_TEXT.errorRead.toUpperCase())).toBeNull();
    };
    quiet();
    const asked = relay.sent('desktop').length;
    await pump();
    expect(relay.sent('desktop')).toHaveLength(asked);
    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Local stats' })));
    await pump();
    quiet();
    expect(screen.queryByText(/get_/)).toBeNull();
    link.stop();
    relay.client.close();
  });
});

describe('what is read of a machine through one of its sessions', () => {
  it('goes through one of Gentle Shell’s when there is one', () => {
    const claude = session({ id: 'c', agent: 'claude', state: 'working' });
    expect(pickSession([claude, session({ id: 'g' })])?.id).toBe('g');
    expect(pickSession([claude])?.id).toBe('c');
    expect(pickSession([session({ id: 'a' }), session({ id: 'b', state: 'working' })])?.id).toBe('b');
    expect(pickSession([])).toBeNull();
  });

  async function machine(sessions: SessionEntry[], props: { sessionId?: string; holding?: () => boolean } = {}) {
    const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
    const host = transport.addHost('box', 47471, new FakeHost({ sessions }));
    const store = await MachineStore.load(new MemoryStorage());
    const { id } = await store.add({ name: 'Box', address: 'box' });
    const fleet = new Fleet({ store, transport });
    fleet.start();
    await pump();
    await render(
      <FleetProvider fleet={fleet}>
        <MachineDesktop machineId={id} {...props}>
          {(link) => <Text>{`through ${link.session}`}</Text>}
        </MachineDesktop>
      </FleetProvider>,
    );
    await pump();
    return { host, stop: () => fleet.stop() };
  }
  const NOTE = /^The session open on Box runs Claude/;

  it('also when the one asked for is another agent’s, and says so when all are', async () => {
    const both = await machine([session({ agent: 'claude' }), session({ id: 'g' })], { sessionId: 's-1' });
    expect(screen.getByText('through g')).toBeTruthy();
    expect(screen.queryByText(NOTE)).toBeNull();
    await act(async () => both.host.setSessions([session({ agent: 'claude' })]));
    await pump();
    expect(screen.getByText('through s-1')).toBeTruthy();
    expect(screen.getByText(NOTE)).toBeTruthy();
    await act(async () => both.stop());
  });

  it('stays on its session while something there is unsaved', async () => {
    const env = await machine([session(), session({ id: 'g' })], { sessionId: 's-1', holding: () => true });
    expect(screen.getByText('through s-1')).toBeTruthy();
    await act(async () => env.host.setSessions([session({ agent: 'claude' }), session({ id: 'g' })]));
    await pump();
    expect(screen.getByText('through s-1')).toBeTruthy();
    await act(async () => env.stop());
  });
});
