import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { BrowserStore } from '../../browser/store';
import { MemoryStorage } from '../../machines/store';
import { PLAYER, SNAPSHOT } from '../../music/fakeMusicHost';
import type { FakeConnection } from '../../relay/fakeTransport';
import type { RelayMessage } from '../../relay/protocol';
import { LayoutStore } from '../../state/layout';
import { keyOf, tabKey, TabStore } from '../../state/tabs';
import { colors } from '../../theme';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { fakeBack } from '../testBack';
import { mountShell } from '../testShell';
import { restoreWindow, setWindow } from '../testWindow';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
beforeEach(() => {
  back = fakeBack();
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  await restoreWindow();
});

async function shellAt(width: number, off: Parameters<typeof toolsFleet>[0] = {}) {
  await setWindow(width);
  const env = await toolsFleet(off);
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: env.machineId, sessionId: '00000000000000aa', title: 'Write the 1.4 changelog', cwd: '/home/me/shop' });
  tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  const layout = await LayoutStore.load(new MemoryStorage());
  const { screens } = await mountShell(env.fleet, tabs, layout);
  await pump();
  return { env, tabs, layout, screens };
}

const barLabels = () =>
  within(screen.getByTestId('title-bar'))
    .getAllByRole('button')
    .map((b) => b.props.accessibilityLabel as string);

/** The icon strokes drawn inside an element. */
type Node = { props?: Record<string, unknown>; children?: readonly (Node | string)[] };
const strokes = (node: Node): unknown[] => [
  ...(node.props && 'stroke' in node.props ? [node.props.stroke] : []),
  ...(node.children ?? []).flatMap((c) => (typeof c === 'string' ? [] : strokes(c))),
];

const toggles = () => screen.queryAllByLabelText(/^(Show|Hide) Files sidebar$|^Hide panels$|^Show panel$/);

describe('one right-sidebar toggle', () => {
  it.each([1200, 700])('at %i dp the title bar has no Files toggle: the rail’s toggle is the only one', async (width) => {
    await shellAt(width);
    expect(within(screen.getByTestId('title-bar')).queryByLabelText(/Files sidebar$/)).toBeNull();
    expect(toggles()).toHaveLength(1);
    expect(within(screen.getByTestId('activity-rail')).getByLabelText(width >= 840 ? 'Hide panels' : 'Show panel')).toBeTruthy();
  });

  it('a phone keeps its title bar’s Files button (its drawer has the rail as a row, no toggle)', async () => {
    await shellAt(412);
    expect(within(screen.getByTestId('title-bar')).getByLabelText('Show Files sidebar')).toBeTruthy();
    expect(screen.queryByTestId('activity-rail')).toBeNull();
  });
});

describe('the right cluster', () => {
  it('runs Host, Layout, …, Notifications, Floating terminal, Search, Menu, as the desktop', async () => {
    await shellAt(1200);
    const labels = barLabels();
    const at = (label: string | RegExp) => labels.findIndex((l) => (typeof label === 'string' ? l === label : label.test(l)));
    expect(at('Host')).toBe(1);
    expect(at('Layout')).toBe(2);
    expect(labels.slice(-4)).toEqual([expect.stringMatching(/^Notifications/), 'Floating terminal', 'Search', 'Menu']);
  });

  it('shows the Host badge only while the shown machine is the host, and it opens Remote access', async () => {
    await shellAt(1200);
    const host = within(screen.getByTestId('title-bar')).getByRole('button', { name: 'Host' });
    expect(host.props.accessibilityHint).toBe('This machine accepts remote connections on box:47471');
    await fireEvent.press(host);
    expect(await screen.findByLabelText('Remote access screen')).toBeTruthy();
  });

  it('has no Host badge for a machine that is not a host', async () => {
    await shellAt(1200, { host: false });
    expect(within(screen.getByTestId('title-bar')).queryByRole('button', { name: 'Host' })).toBeNull();
    expect(within(screen.getByTestId('title-bar')).getByRole('button', { name: 'Layout' })).toBeTruthy();
  });

  it('the layout button opens the layout menu: a new agent tab, the floating terminal, and closing the shown tab', async () => {
    const { tabs } = await shellAt(1200);
    await fireEvent.press(within(screen.getByTestId('title-bar')).getByRole('button', { name: 'Layout' }));
    const menu = screen.getByTestId('layout-menu');
    const items = within(menu)
      .getAllByRole('menuitem')
      .map((i) => i.props.accessibilityLabel);
    expect(items).toEqual(['New agent tab', 'Floating terminal', 'Close “Fix the form”']);
    await fireEvent.press(within(menu).getByRole('menuitem', { name: 'Close “Fix the form”' }));
    expect(screen.queryByTestId('layout-menu')).toBeNull();
    expect(tabs.snapshot().tabs.map(keyOf)).toEqual([`${tabs.snapshot().tabs[0].machineId}/00000000000000aa`]);
    // Back closes the menu as any overlay.
    await fireEvent.press(within(screen.getByTestId('title-bar')).getByRole('button', { name: 'Layout' }));
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByTestId('layout-menu')).toBeNull();
    await fireEvent.press(within(screen.getByTestId('title-bar')).getByRole('button', { name: 'Layout' }));
    await fireEvent.press(within(screen.getByTestId('layout-menu')).getByRole('menuitem', { name: 'New agent tab' }));
    expect(tabs.snapshot().active).toBeNull();
  });

  it('the terminal button is lit (accent, selected) while a floating terminal is open', async () => {
    await shellAt(1200);
    const button = () => within(screen.getByTestId('title-bar')).getByRole('button', { name: 'Floating terminal' });
    expect(button().props.accessibilityState).toMatchObject({ selected: false });
    expect(strokes(button())).not.toContain(colors.accent);
    await fireEvent.press(button());
    expect(screen.getByTestId('floating-terminal')).toBeTruthy();
    expect(button().props.accessibilityState).toMatchObject({ selected: true });
    expect(strokes(button())).toContain(colors.accent);
  });

  it('a phone’s bar is unchanged: no Host, Layout or terminal button', async () => {
    await shellAt(412);
    const labels = barLabels();
    for (const gone of ['Host', 'Layout', 'Floating terminal']) expect(labels).not.toContain(gone);
  });
});

/** A shell on Workstation with one tab; `player`: the machine's gentle-stream answers its status. */
async function shell({ player, tab = true }: { player: boolean; tab?: boolean }) {
  const env = await toolsFleet();
  stop = env.stop;
  const git = env.host.tools.git;
  const handle = git.handle.bind(git);
  jest.spyOn(git, 'handle').mockImplementation((conn: FakeConnection, message: RelayMessage) => {
    const argv = message.argv as string[] | undefined;
    if (player && message.type === 'exec' && argv?.[0] === PLAYER) {
      conn.deliver({ type: 'exec_result', id: message.id, code: 0, stdout: SNAPSHOT, stderr: '', truncated: false });
      return true;
    }
    return handle(conn, message);
  });
  const tabs = await TabStore.load(new MemoryStorage());
  if (tab) tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  await mountShell(env.fleet, tabs);
  await pump();
  return env;
}

/** The title bar's buttons' test ids, in order. */
function barOrder(): string[] {
  const bar = screen.getByTestId('title-bar');
  return within(bar)
    .queryAllByRole('button')
    .map((b) => b.props.testID as string | undefined)
    .filter((id): id is string => !!id);
}

describe('the title bar’s music button', () => {
  it('shows for the connected machine whose player answers a status envelope, right before the bell', async () => {
    const env = await shell({ player: true });
    expect(screen.getByTestId('music-button')).toBeTruthy();
    expect(screen.getByLabelText('Music')).toBeTruthy();
    const order = barOrder();
    expect(order.indexOf('music-button')).toBe(order.indexOf('notices-bell') - 1);
    const status = env.sent('exec').filter((m) => (m.argv as string[])[0] === PLAYER);
    expect(status[0]).toMatchObject({ cwd: '/home/me', argv: [PLAYER, 'ctl', 'status', '--json'] });
  });

  it('hides when the machine has no player that answers', async () => {
    await shell({ player: false });
    expect(screen.queryByTestId('music-button')).toBeNull();
    expect(screen.getByTestId('notices-bell')).toBeTruthy();
  });

  it('hides without a shown tab: no machine is asked', async () => {
    const env = await shell({ player: true, tab: false });
    expect(screen.queryByTestId('music-button')).toBeNull();
    expect(env.sent('exec')).toEqual([]);
  });

  it('hides once the machine is gone', async () => {
    const env = await shell({ player: true });
    expect(screen.getByTestId('music-button')).toBeTruthy();
    await act(async () => env.stop());
    await pump();
    expect(screen.queryByTestId('music-button')).toBeNull();
  });
});

/**
 * Workstation with its two sessions in `shop`, and an open tab in `blog` (a folder of its own: a
 * second workspace); the `shop` tab shown.
 */
async function workspacesAt(width: number, storage = new MemoryStorage()) {
  await setWindow(width);
  const env = await toolsFleet();
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  tabs.open({ machineId: env.machineId, sessionId: 'b1', title: 'Blog post', cwd: '/home/me/blog' });
  const shop = tabKey(env.machineId, 'ws-1');
  const blog = tabKey(env.machineId, 'b1');
  tabs.activate(shop);
  const layout = await LayoutStore.load(storage);
  const { screens } = await mountShell(env.fleet, tabs, layout, new BrowserStore(new MemoryStorage()));
  await pump();
  return { env, tabs, layout, storage, screens, shop, blog };
}

describe('the browser’s globe in the title bar (stages.rs `render_tray`, always there on the desktop)', () => {
  it.each([700, 1200])('shows at %i dp even with no pages, right before the bell, without a count', async (width) => {
    await workspacesAt(width);
    const labels = within(screen.getByTestId('title-bar'))
      .getAllByRole('button')
      .map((b) => b.props.accessibilityLabel as string);
    const globe = labels.indexOf('Open or manage browser pages');
    expect(globe).toBeGreaterThan(0);
    expect(labels[globe + 1]).toMatch(/^Notifications/);
    expect(within(screen.getByTestId('pages-tray')).queryByText(/\d/)).toBeNull();
  });

  it('opens the tray, whose New page opens a blank card with its address field', async () => {
    await workspacesAt(1200);
    await fireEvent.press(screen.getByTestId('pages-tray'));
    expect(screen.getByText('Pages')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('New page'));
    expect(screen.getByTestId('browser-card')).toBeTruthy();
    expect(screen.getByPlaceholderText('Web address')).toBeTruthy();
  });

  it('keeps a phone’s bar as it was: no globe until a page waits (Open a page… is in the menu)', async () => {
    await workspacesAt(412);
    expect(screen.queryByTestId('pages-tray')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Menu'));
    expect(screen.getByRole('button', { name: 'Open a page…' })).toBeTruthy();
  });
});
