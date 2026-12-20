import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MemoryStorage } from '../../machines/store';
import { closeTerminal } from '../../relay/terminals';
import { LayoutStore } from '../../state/layout';
import { TabStore } from '../../state/tabs';
import { colors } from '../../theme';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { lastWebView, pageMessage } from '../../testing/webviewMock';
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

async function shellAt(width: number) {
  await setWindow(width);
  const env = await toolsFleet();
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  const layout = await LayoutStore.load(new MemoryStorage());
  const { screens } = await mountShell(env.fleet, tabs, layout);
  await pump();
  return { env, tabs, layout, screens };
}

const titleButton = () => within(screen.getByTestId('title-bar')).getByRole('button', { name: 'Floating terminal' });
const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);

/** The page measured itself: the shell opens (the terminal screen's own rule). */
async function pageReady() {
  await act(async () => pageMessage({ type: 'ready', rows: 20, cols: 80 }));
  await pump();
}

/** The host answers `terminal_open` only when released (a slow host): the shell has no id meanwhile. */
function holdOpens(env: Awaited<ReturnType<typeof toolsFleet>>) {
  const conn = env.transport.connections[0];
  const answer = conn.onSend!;
  const held: (() => void)[] = [];
  conn.onSend = (message) => (message.type === 'terminal_open' ? held.push(() => answer(message)) : answer(message));
  return {
    release: () =>
      act(async () => {
        held.splice(0).forEach((go) => go());
        await pump();
      }),
  };
}

const thumbnail = () => within(screen.getByTestId('terminal-thumbnails')).getByRole('button', { name: 'Show terminal: Terminal in shop' });

describe('the floating terminal card', () => {
  it('opens over the conversation’s card from the title bar, in the shown folder, as the desktop’s card', async () => {
    const { env, screens } = await shellAt(1200);
    await fireEvent.press(titleButton());
    const card = screen.getByTestId('floating-terminal');
    expect(within(screen.getByTestId('conversation-card')).getByTestId('floating-terminal')).toBe(card);
    expect(style('floating-terminal')).toMatchObject({ borderRadius: 12, borderWidth: 1, borderColor: colors.panelEdge, backgroundColor: colors.popover, overflow: 'hidden', maxWidth: 704, height: '45%' });
    // The header: the title, minimise and close.
    const header = within(card).getByTestId('floating-terminal-header');
    expect(within(header).getByText('Terminal in shop')).toBeTruthy();
    expect(within(header).getByRole('button', { name: 'Hide terminal' })).toBeTruthy();
    expect(within(header).getByRole('button', { name: 'End this terminal' })).toBeTruthy();
    // The terminal screen inside it, which opens the shell in the shown folder.
    expect(within(card).getByTestId('terminal-screen')).toBeTruthy();
    await pageReady();
    expect(env.sent('terminal_open')).toEqual([expect.objectContaining({ type: 'terminal_open', cwd: '/home/me/shop' })]);
    // Not a pushed screen.
    expect(screens).toEqual([]);
  });

  it('minimises to a thumbnail at the bottom of the conversation’s card; shown again it attaches to the same shell', async () => {
    const { env } = await shellAt(1200);
    await fireEvent.press(titleButton());
    await pageReady();
    const [{ id }] = env.sent('terminal_open') as { id: string }[];
    expect(id).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hide terminal' }));
    expect(screen.queryByTestId('floating-terminal')).toBeNull();
    const thumbs = within(screen.getByTestId('conversation-card')).getByTestId('terminal-thumbnails');
    const thumb = within(thumbs).getByRole('button', { name: 'Show terminal: Terminal in shop' });
    // Still open: the title bar's button stays lit.
    expect(titleButton().props.accessibilityState).toMatchObject({ selected: true });
    // The shell was not ended.
    expect(env.sent('terminal_close')).toEqual([]);
    await fireEvent.press(thumb);
    expect(screen.getByTestId('floating-terminal')).toBeTruthy();
    expect(screen.queryByTestId('terminal-thumbnails')).toBeNull();
    await pageReady();
    // The same shell, followed: no second open.
    expect(env.sent('terminal_open')).toHaveLength(1);
    expect(lastWebView().injected.join('')).toContain('me@box:~/shop$ ');
  });

  it('hidden before its shell has an id, it keeps that shell: the id comes while hidden, and shown again it attaches to it (no second open)', async () => {
    const { env } = await shellAt(1200);
    const host = holdOpens(env);
    await fireEvent.press(titleButton());
    await pageReady();
    expect(env.sent('terminal_open')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Hide terminal' }));
    await host.release();
    expect(env.sent('terminal_close')).toEqual([]);
    await fireEvent.press(thumbnail());
    await pageReady();
    expect(env.sent('terminal_open')).toHaveLength(1);
    expect(lastWebView().injected.join('')).toContain('me@box:~/shop$ ');
    // One shell on the host, controlled from here: typing reaches it.
    expect(env.host.tools.shell.list()).toHaveLength(1);
  });

  it('hidden before its shell has an id and shown again before it comes, it waits for that same shell (no second open)', async () => {
    const { env } = await shellAt(1200);
    const host = holdOpens(env);
    await fireEvent.press(titleButton());
    await pageReady();
    await fireEvent.press(screen.getByRole('button', { name: 'Hide terminal' }));
    await fireEvent.press(thumbnail());
    await pageReady();
    await host.release();
    expect(env.sent('terminal_open')).toHaveLength(1);
    expect(lastWebView().injected.join('')).toContain('me@box:~/shop$ ');
    expect(env.host.tools.shell.list()).toHaveLength(1);
    // Its id was learnt: minimised and shown again, it is followed, not opened.
    await fireEvent.press(screen.getByRole('button', { name: 'Hide terminal' }));
    await fireEvent.press(thumbnail());
    await pageReady();
    expect(env.sent('terminal_open')).toHaveLength(1);
  });

  it('a minimised shell that exited drops its thumbnail, as the desktop drops its floating terminal on `Exited`', async () => {
    const { env } = await shellAt(1200);
    await fireEvent.press(titleButton());
    await pageReady();
    await fireEvent.press(screen.getByRole('button', { name: 'Hide terminal' }));
    expect(thumbnail()).toBeTruthy();
    const [{ terminal }] = env.host.tools.shell.list();
    await act(async () => {
      env.transport.connections[0].deliver({ type: 'terminal_exit', terminal });
      await pump();
    });
    expect(screen.queryByTestId('terminal-thumbnails')).toBeNull();
    expect(titleButton().props.accessibilityState).toMatchObject({ selected: false });
  });

  it('a minimised shell ended from the Terminals list drops its thumbnail', async () => {
    const { env } = await shellAt(1200);
    await fireEvent.press(titleButton());
    await pageReady();
    await fireEvent.press(screen.getByRole('button', { name: 'Hide terminal' }));
    const [{ terminal }] = env.host.tools.shell.list();
    // What the Terminals list's End does.
    await act(async () => {
      await closeTerminal(env.fleet.client(env.machineId)!, terminal);
      await pump();
    });
    expect(screen.queryByTestId('terminal-thumbnails')).toBeNull();
    // Shown again, the title bar's button opens a new one.
    await fireEvent.press(titleButton());
    await pageReady();
    expect(env.sent('terminal_open')).toHaveLength(2);
  });

  it('a window narrowing to a phone’s minimises the shown card: Back is not taken for nothing, and widened again it waits as a thumbnail', async () => {
    const { env } = await shellAt(1200);
    await fireEvent.press(titleButton());
    await pageReady();
    await setWindow(412);
    expect(screen.queryByTestId('floating-terminal')).toBeNull();
    // Nothing is open on the phone's first tab: Back leaves.
    await act(async () => expect(back.press()).toBe(false));
    await setWindow(1200);
    expect(screen.queryByTestId('floating-terminal')).toBeNull();
    expect(thumbnail()).toBeTruthy();
    expect(env.sent('terminal_close')).toEqual([]);
    await fireEvent.press(thumbnail());
    await pageReady();
    expect(env.sent('terminal_open')).toHaveLength(1);
  });

  it('the title bar’s button toggles it: hides the shown card, shows the minimised one again', async () => {
    const { env } = await shellAt(1200);
    await fireEvent.press(titleButton());
    await pageReady();
    await fireEvent.press(titleButton());
    expect(screen.queryByTestId('floating-terminal')).toBeNull();
    expect(screen.getByTestId('terminal-thumbnails')).toBeTruthy();
    await fireEvent.press(titleButton());
    expect(screen.getByTestId('floating-terminal')).toBeTruthy();
    expect(env.sent('terminal_open')).toHaveLength(1);
  });

  it('close ends the shell, after the terminal screen’s own confirmation, and takes the card away', async () => {
    const { env } = await shellAt(1200);
    await fireEvent.press(titleButton());
    await pageReady();
    await fireEvent.press(within(screen.getByTestId('floating-terminal-header')).getByRole('button', { name: 'End this terminal' }));
    // There is no undo: the strip's End asks the same.
    expect(env.sent('terminal_close')).toEqual([]);
    await fireEvent.press(within(screen.getByTestId('floating-terminal')).getByRole('button', { name: 'End terminal' }));
    await pump();
    expect(screen.queryByTestId('floating-terminal')).toBeNull();
    expect(screen.queryByTestId('terminal-thumbnails')).toBeNull();
    expect(env.sent('terminal_close')).toHaveLength(1);
    expect(titleButton().props.accessibilityState).toMatchObject({ selected: false });
  });

  it('Back minimises it before anything else of the window', async () => {
    await shellAt(1200);
    await fireEvent.press(titleButton());
    await pageReady();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByTestId('floating-terminal')).toBeNull();
    expect(screen.getByTestId('terminal-thumbnails')).toBeTruthy();
  });

  it('hides the sidebars’ resize handles while it shows (render.rs `covered`)', async () => {
    await shellAt(1200);
    expect(screen.getByLabelText('Resize Files sidebar')).toBeTruthy();
    await fireEvent.press(titleButton());
    expect(screen.queryByLabelText('Resize Files sidebar')).toBeNull();
    expect(screen.queryByLabelText('Resize sidebar')).toBeNull();
  });

  it('the sidebar’s Terminal tile opens it there, not a screen', async () => {
    const { screens } = await shellAt(700);
    await fireEvent.press(within(screen.getByTestId('docked-left')).getByRole('button', { name: 'Terminal' }));
    expect(within(screen.getByTestId('conversation-card')).getByTestId('floating-terminal')).toBeTruthy();
    expect(screens).toEqual([]);
  });

  it('a phone keeps the terminal screen: no card, no title bar button', async () => {
    await shellAt(412);
    expect(within(screen.getByTestId('title-bar')).queryByRole('button', { name: 'Floating terminal' })).toBeNull();
    expect(screen.queryByTestId('floating-terminal')).toBeNull();
  });
});
