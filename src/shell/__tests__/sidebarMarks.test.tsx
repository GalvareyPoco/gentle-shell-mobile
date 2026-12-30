import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { SessionEntry } from '../../relay/protocol';
import { LayoutStore } from '../../state/layout';
import { tabKey, TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';

const mockDrawn: string[] = [];
jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('../../ui/motion', () => ({
  ...jest.requireActual('../../ui/motion'),
  Appear: ({ children }: { children: ReactNode }) => {
    const label = (children as ReactElement<{ label?: string }>).props.label;
    if (label) mockDrawn.push(label);
    return children;
  },
}));

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  await restoreWindow();
});

const SHOP: SessionEntry[] = [
  { id: 'w1', title: 'Busy one', cwd: '/home/me/shop', state: 'working', since: 4 },
  { id: 'i1', title: 'Quiet one', cwd: '/home/me/shop', state: 'idle', since: 1 },
  { id: 'd1', title: 'Docs one', cwd: '/home/me/docs', state: 'idle', since: 1 },
];

interface Setup {
  width?: number;
  open?: string[];
  storage?: MemoryStorage;
  compact?: boolean;
}

async function shell({ width = 1000, open = [], storage = new MemoryStorage(), compact = false }: Setup = {}) {
  await setWindow(width);
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('box', 47471, new FakeHost({ sessions: SHOP.map((s) => ({ ...s })) }));
  transport.addHost('desk', 47471, new FakeHost({ sessions: [] }));
  const machines = await MachineStore.load(new MemoryStorage());
  const first = await machines.add({ name: 'Workstation', address: 'box' });
  await machines.add({ name: 'Desk', address: 'desk' });
  const fleet = new Fleet({ store: machines, transport });
  fleet.start();
  await pump();
  stop = () => fleet.stop();
  const tabs = await TabStore.load(new MemoryStorage());
  for (const id of open) tabs.open({ machineId: first.id, sessionId: id, title: id });
  const layout = await LayoutStore.load(storage);
  if (compact) layout.setCompact(true);
  const { center } = await mountShell(fleet, tabs, layout);
  await pump();
  const turn = async (id: string, state: SessionEntry['state']) => {
    await act(async () => host.setSessions(host.sessions.map((s) => (s.id === id ? { ...s, state } : s))));
    await pump();
  };
  return { host, layout, storage, center, turn, busyTab: tabKey(first.id, 'w1') };
}

const press = async (target: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(target);
  await pump();
};
type Node = { props: Record<string, unknown> };
const row = (title: string) => screen.getByRole('button', { name: title });
const spoken = (node: Node) => (node.props.accessibilityValue as { text?: string } | undefined)?.text;
const workspace = (name: string) => screen.getAllByTestId('workspace-row').find((r) => r.props.accessibilityLabel === name)!;
const machine = (name: string) => screen.getAllByTestId('machine-row').find((r) => (r.props.accessibilityLabel as string).startsWith(name))!;
const expanded = (node: Node) => (node.props.accessibilityState as { expanded: boolean }).expanded;

describe('the finished-unseen mark', () => {
  it('shows in the sidebar’s row, in words and with a shape of its own, and opening the session clears it at its source', async () => {
    const { turn, center } = await shell();
    expect(spoken(row('Busy one'))).toBe('Working');
    await turn('w1', 'idle');
    expect(spoken(row('Busy one'))).toBe('finished');
    expect(within(row('Busy one')).getByTestId('mark-finished')).toBeTruthy();
    expect(spoken(row('Quiet one'))).toBeUndefined();
    await press(row('Busy one'));
    expect(center.attention.snapshot().finished).toEqual([]);
    expect(screen.queryByTestId('mark-finished')).toBeNull();
  });

  it('shows in the tab strip, and the tab clears it', async () => {
    const { turn, center, busyTab } = await shell({ width: 412, open: ['w1', 'i1'] });
    const tab = () => screen.getByTestId(`session-tab-${busyTab}`);
    expect(spoken(tab())).toBe('Working');
    await turn('w1', 'idle');
    expect(spoken(tab())).toBe('finished');
    expect(within(tab()).getByTestId('mark-finished')).toBeTruthy();
    await press(tab());
    expect(spoken(tab())).toBeUndefined();
    expect(center.attention.snapshot().finished).toEqual([]);
  });

  it('shows in the rail, where every state has a shape besides its colour', async () => {
    const { turn, busyTab } = await shell({ open: ['w1', 'i1'], compact: true });
    const tile = () => screen.getByTestId(`compact-tab-${busyTab}`);
    for (const [state, mark, word] of [
      ['waiting', 'needs', 'Needs you'],
      ['error', 'failed', 'Failed'],
      ['working', 'working', 'Working'],
      ['idle', 'finished', 'finished'],
    ] as const) {
      await turn('w1', state);
      expect(within(tile()).getByTestId(`mark-${mark}`)).toBeTruthy();
      expect(spoken(tile())).toBe(word);
    }
    await press(tile());
    expect(spoken(tile())).toBeUndefined();
  });

  it('shows in the chip’s menu', async () => {
    const { turn } = await shell();
    await turn('w1', 'idle');
    await press(screen.getByTestId('workspace-chip'));
    expect(within(screen.getByTestId('workspace-menu')).getByRole('menuitem', { name: 'Busy one · finished' })).toBeTruthy();
  });
});

describe('folding the sidebar', () => {
  it('a folded workspace shows its most urgent state in words; open, only its sessions do', async () => {
    const { turn } = await shell();
    expect(spoken(workspace('shop'))).toBeUndefined();
    await press(workspace('shop'));
    expect(spoken(workspace('shop'))).toBe('Agents are working here');
    expect(within(workspace('shop')).getByTestId('mark-working')).toBeTruthy();
    for (const [id, state, word] of [
      ['w1', 'idle', 'An agent finished here'],
      ['i1', 'waiting', 'An agent here needs you'],
      ['w1', 'error', 'An agent here stopped with an error'],
    ] as const) {
      await turn(id, state);
      expect(spoken(workspace('shop'))).toBe(word);
    }
    await press(workspace('shop'));
    expect(spoken(workspace('shop'))).toBeUndefined();
  });

  it('a folded machine shows its most urgent state, and no longer once open', async () => {
    await shell();
    expect(spoken(machine('Workstation'))).toBe('Agents are working here');
    expect(spoken(machine('Desk'))).toBeUndefined();
    await press(machine('Workstation'));
    expect(spoken(machine('Workstation'))).toBeUndefined();
  });

  it('one button folds every machine and opens them all, 44 dp to the finger, and leaves while searching', async () => {
    await shell();
    await press(machine('Desk'));
    await press(machine('Workstation'));
    const fold = screen.getByRole('button', { name: 'Collapse all machines' });
    const style = StyleSheet.flatten(fold.props.style) as { width: number; height: number };
    const slop = fold.props.hitSlop as { top: number; bottom: number; left: number; right: number };
    expect(style.width + slop.left + slop.right).toBeGreaterThanOrEqual(44);
    expect(style.height + slop.top + slop.bottom).toBeGreaterThanOrEqual(44);
    await press(fold);
    expect([machine('Workstation'), machine('Desk')].map(expanded)).toEqual([false, false]);
    await press(screen.getByRole('button', { name: 'Expand all machines' }));
    expect([machine('Workstation'), machine('Desk')].map(expanded)).toEqual([true, true]);
    await press(machine('Desk'));
    await press(screen.getByRole('button', { name: 'Collapse all machines' }));
    expect([machine('Workstation'), machine('Desk')].map(expanded)).toEqual([false, false]);
    await fireEvent.changeText(screen.getByLabelText('Search tabs'), 'busy');
    expect(screen.queryByRole('button', { name: 'Expand all machines' })).toBeNull();
  });

  it('is remembered when the drawer opens again and when the app does', async () => {
    const { layout, storage } = await shell({ width: 412 });
    await press(screen.getByTestId('workspace-chip'));
    await press(workspace('shop'));
    await press(machine('Desk'));
    await press(screen.getByTestId('drawer-scrim-left'));
    await press(screen.getByTestId('workspace-chip'));
    expect([workspace('shop'), workspace('docs'), machine('Workstation'), machine('Desk')].map(expanded)).toEqual([false, true, false, true]);
    expect(layout.folds().workspaces).toHaveLength(1);
    expect((await LayoutStore.load(storage)).folds()).toEqual(layout.folds());
  });

  it('a search shows a folded workspace open and leaves its fold as it was', async () => {
    await shell();
    await press(workspace('shop'));
    await fireEvent.changeText(screen.getByLabelText('Search tabs'), 'busy');
    expect(expanded(workspace('shop'))).toBe(true);
    await press(workspace('shop'));
    await fireEvent.changeText(screen.getByLabelText('Search tabs'), '');
    expect(expanded(workspace('shop'))).toBe(false);
  });
});

describe('a machine with no sessions', () => {
  it('says so under it once open, and one with sessions doesn’t', async () => {
    await shell();
    await press(machine('Desk'));
    expect(screen.getAllByText('No sessions yet')).toHaveLength(1);
    await press(machine('Desk'));
    await press(machine('Workstation'));
    expect(screen.queryByText('No sessions yet')).toBeNull();
  });
});

it('a change of one session draws only its row again', async () => {
  const { turn, host } = await shell();
  mockDrawn.length = 0;
  await turn('i1', 'waiting');
  expect(spoken(row('Quiet one'))).toBe('Needs you');
  expect([...new Set(mockDrawn)]).toEqual(['Quiet one']);
  mockDrawn.length = 0;
  await act(async () => host.setSessions(host.sessions.map((s) => ({ ...s, since: 99 }))));
  await pump();
  expect(mockDrawn).toEqual([]);
});
