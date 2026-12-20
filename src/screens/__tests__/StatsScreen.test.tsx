import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { space } from '../../theme';
import { StatsOverlay, StatsScreen } from '../StatsScreen';
import { pump } from '../../testing/relayHarness';

const CODEX_USAGE = {
  providers: [
    {
      provider: 'openai-codex',
      plan: 'Plus',
      status: 'ok',
      limits: [{ name: 'ChatGPT (Codex)', limitReached: false, windows: [{ label: 'Weekly', usedPercent: 73, resetAt: null }] }],
    },
  ],
};

let running: Fleet | null = null;
afterEach(() => {
  running?.stop();
  running = null;
});

async function renderStats(as: 'screen' | 'overlay' = 'screen') {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const workstation = transport.addHost(
    'workstation',
    47471,
    new FakeHost({
      sessions: [
        { id: 's-1', title: 'Idle one', cwd: '/home/me/x', state: 'idle', since: 1 },
        { id: 's-2', title: 'Busy one', cwd: '/home/me/shop', state: 'working', since: 2 },
      ],
    }),
  );
  transport.addHost('laptop', 47471, new FakeHost({ sessions: [{ id: 'l-1', title: 'One', cwd: '/Users/me/api', state: 'idle', since: 1 }], desktop: { usage: CODEX_USAGE } }));
  transport.addHost('empty', 47471, new FakeHost({ sessions: [] }));
  const store = await MachineStore.load(new MemoryStorage());
  await store.add({ name: 'Workstation', address: 'workstation' });
  await store.add({ name: 'Laptop', address: 'laptop' });
  await store.add({ name: 'Spare', address: 'empty' });
  await store.add({ name: 'Old desk', address: 'gone-box' });
  const fleet = new Fleet({ store, transport });
  running = fleet;
  fleet.start();
  await pump();
  await render(
    <FleetProvider fleet={fleet}>{as === 'overlay' ? <StatsOverlay top={0} bottom={0} onClose={() => undefined} /> : <StatsScreen />}</FleetProvider>,
  );
  await pump();
  const desktop = (host: string) =>
    transport.connections
      .filter((c) => c.host === host)
      .flatMap((c) => c.sent)
      .filter((m) => m.type === 'desktop')
      .map((m) => ({ session: m.session, ...(JSON.parse(String(m.payload)) as { method: string }) }));
  return { workstation, desktop };
}

describe('StatsScreen', () => {
  it('reads the chosen machine’s Usage through its working session, and switches machines', async () => {
    const { desktop } = await renderStats();
    expect(screen.getByRole('tab', { name: 'Workstation', selected: true })).toBeTruthy();
    const card = screen.getByLabelText('Anthropic · Claude usage');
    expect(within(card).getByText('Max 5x')).toBeTruthy();
    expect(within(card).getByText('42%')).toBeTruthy();
    expect(desktop('workstation').map((d) => [d.session, d.method])).toEqual([['s-2', 'get_subscription_usage']]);

    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Laptop' })));
    await pump();
    const laptop = screen.getByLabelText('ChatGPT · Codex usage');
    expect(within(laptop).getByText('73%')).toBeTruthy();
    expect(desktop('laptop').map((d) => d.session)).toEqual(['l-1']);
  });

  it('names the machines it can’t read', async () => {
    await renderStats();
    expect(screen.getByText('Spare: open a session on it to read its usage.')).toBeTruthy();
    expect(screen.getByText('Old desk is not reachable right now.')).toBeTruthy();
  });

  it('sets those lines at the rows’ left inset, as the picker’s labels are', async () => {
    await renderStats();
    const leftInset = (text: string) => {
      const style = StyleSheet.flatten(screen.getByText(text).props.style) as { paddingLeft?: number; paddingHorizontal?: number; padding?: number };
      return style.paddingLeft ?? style.paddingHorizontal ?? style.padding ?? 0;
    };
    expect(leftInset('Spare: open a session on it to read its usage.')).toBe(space.inset);
    expect(leftInset('Old desk is not reachable right now.')).toBe(space.inset);
  });

  it('Refresh asks the machine to refresh, then reads its usage again', async () => {
    const { desktop } = await renderStats();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Refresh' })));
    await pump();
    expect(desktop('workstation').map((d) => d.method)).toEqual(['get_subscription_usage', 'refresh_subscription_usage', 'get_subscription_usage']);
    expect(desktop('laptop')).toEqual([]);
  });

  it('as an overlay, draws the tab’s subtitle in its header and the tab toggle above the machines (view.rs render)', async () => {
    await renderStats('overlay');
    const title = screen.getByRole('header', { name: 'Usage' });
    const subtitle = screen.getByText('Subscription windows of signed-in providers');
    expect(subtitle.parent).toBe(title.parent);
    // The toggle first, under the header, then the machine picker.
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel ?? '')).toEqual(['Subscription', 'Local stats', 'Workstation', 'Laptop']);
    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Local stats' })));
    await pump();
    expect(screen.getByText('Token and cost totals from local sessions').parent).toBe(title.parent);
    expect(screen.getAllByText('Token and cost totals from local sessions')).toHaveLength(1);
  });
});
