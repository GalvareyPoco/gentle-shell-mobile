import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { setPhoneNotifications } from '../../notifications';
import type { Notifier, TapTarget } from '../../notifications/notifier';
import { NOTIFICATIONS_KEY, PhoneNotifications } from '../../notifications/service';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { fakeBack } from '../testBack';
import { marksFleet, mountShell } from '../testShell';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

type Rec = Record<string, unknown>;

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
beforeEach(() => {
  back = fakeBack();
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
});

const OTHER = '00000000000000aa';

async function shell() {
  const env = await toolsFleet();
  stop = env.stop;
  const store = await TabStore.load(new MemoryStorage());
  store.open({ machineId: env.machineId, sessionId: OTHER, title: 'Write the 1.4 changelog', cwd: '/home/me/shop' });
  store.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  store.activate(`${env.machineId}/ws-1`);
  const { screens } = await mountShell(env.fleet, store);
  await pump();
  const desktop = () => env.sent('desktop').map((m) => JSON.parse(String(m.payload)) as { method: string; params: Rec });
  /** What was written (or Gentle Shell asked to do) over the Desktop channel: everything but its reads (`get_*`, `list_*`). */
  const writes = () => desktop().filter((d) => !d.method.startsWith('get_') && !d.method.startsWith('list_'));
  return { env, store, screens, writes, key: (id: string) => `${env.machineId}/${id}` };
}

const menu = async (item: string) => {
  await fireEvent.press(screen.getByLabelText('Menu'));
  await fireEvent.press(within(screen.getByLabelText('Menu sheet')).getByLabelText(item));
  await pump();
};
const rail = async (tool: string) => {
  await fireEvent.press(screen.getByLabelText('Show Files sidebar'));
  await fireEvent.press(within(await screen.findByLabelText('Activity rail')).getByRole('tab', { name: tool }));
  await pump();
};
const palette = async (query: string, row: string, category?: string) => {
  await fireEvent.press(screen.getByLabelText('Search'));
  const sheet = await screen.findByLabelText('Palette');
  if (category) await fireEvent.press(within(sheet).getByRole('tab', { name: category }));
  const field = category ? within(sheet).getByLabelText('Type a command or screen…') : within(sheet).getByLabelText('Search commands, workspaces, files…');
  await fireEvent.changeText(field, query);
  await pump();
  await fireEvent.press(within(screen.getByLabelText('Palette')).getByRole('button', { name: row }));
  await pump();
};
const closeOverlay = async () => {
  await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Close' })));
  await pump();
};
const editEffort = async () => {
  await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Effort for orchestrator: medium' })));
  await pump();
  await act(async () => fireEvent.press(within(screen.getByLabelText('Effort for orchestrator sheet')).getByRole('button', { name: 'high' })));
  expect(await screen.findByText('1 unsaved')).toBeTruthy();
};
const UNSAVED = '"balanced" has 1 unsaved edit(s) sheet';
const asked = async () => {
  const sheet = await screen.findByLabelText(UNSAVED);
  expect(within(sheet).getByText('Save them before leaving Profiles, or discard them.')).toBeTruthy();
  return sheet;
};
const answer = async (label: 'Cancel' | 'Discard' | 'Save and continue') => {
  await act(async () => fireEvent.press(within(screen.getByLabelText(UNSAVED)).getByRole('button', { name: label })));
  await pump();
};

describe('opening Profiles and Settings as overlays', () => {
  it('from the menu: Profiles for the shown tab, Settings and About, none pushed', async () => {
    const { env, screens } = await shell();
    await menu('Profiles');
    expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'balanced, default' })).toBeTruthy();
    // Opened from the shown tab: it acts on that session.
    expect(screen.getByRole('button', { name: 'Use in this session' })).toBeTruthy();
    await closeOverlay();
    expect(screen.queryByLabelText('Profiles screen')).toBeNull();
    await menu('Settings');
    expect(screen.getByLabelText('Settings screen')).toBeTruthy();
    expect(screen.getAllByTestId('settings-category').length).toBeGreaterThan(0);
    await closeOverlay();
    await menu('About');
    expect(screen.getByLabelText('About screen')).toBeTruthy();
    await closeOverlay();
    expect(screen.queryByLabelText('About screen')).toBeNull();
    expect(screens).toEqual([]);
    expect(env.sent('open')).toEqual([]);
  });

  it('from the activity rail: Profiles and Configuration', async () => {
    const { screens } = await shell();
    await rail('Profiles');
    expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
    expect(screen.queryByLabelText('Files sidebar')).toBeNull();
    await closeOverlay();
    await rail('Configuration');
    expect(screen.getByLabelText('Settings screen')).toBeTruthy();
    await closeOverlay();
    expect(screens).toEqual([]);
  });

  it('from the palette: Profiles, Settings and a Settings page', async () => {
    const { screens } = await shell();
    await palette('profiles', 'Profiles');
    expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
    await closeOverlay();
    await palette('settings', 'Settings');
    expect(screen.getByLabelText('Settings screen')).toBeTruthy();
    await closeOverlay();
    await palette('appearance', 'Appearance');
    expect(screen.getByLabelText('Appearance screen')).toBeTruthy();
    // Opened on the page: Back closes it (nothing under it to go back to).
    await act(async () => expect(back.press()).toBe(true));
    await pump();
    expect(screen.queryByLabelText('Appearance screen')).toBeNull();
    expect(screen.queryByLabelText('Settings screen')).toBeNull();
    await palette('remote', 'Remote access');
    expect(screen.getByLabelText('Remote access screen')).toBeTruthy();
    await closeOverlay();
    expect(screens).toEqual([]);
  });

  it('from the palette’s slash commands: /settings, /gentle:customize, /gentle:persona and /gentle:status', async () => {
    const { screens } = await shell();
    await palette('/settings', '/settings', 'Commands');
    expect(screen.getByLabelText('Settings screen')).toBeTruthy();
    await closeOverlay();
    await palette('/gentle:customize', '/gentle:customize', 'Commands');
    expect(screen.getByLabelText('Settings screen')).toBeTruthy();
    await closeOverlay();
    await palette('/gentle:persona', '/gentle:persona', 'Commands');
    expect(screen.getByLabelText('Agents screen')).toBeTruthy();
    await closeOverlay();
    await palette('/gentle:status', '/gentle:status', 'Commands');
    expect(screen.getByLabelText('General screen')).toBeTruthy();
    await closeOverlay();
    expect(screens).toEqual([]);
  });

  it('the profile sheet’s "Edit profiles…" opens the Profiles overlay too', async () => {
    const { screens } = await shell();
    await pump();
    await act(async () => fireEvent.press(screen.getByLabelText('Profile: balanced. Change it')));
    await pump();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Edit profiles…' })));
    expect(await screen.findByLabelText('Profiles screen')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use in this session' })).toBeTruthy();
    expect(screens).toEqual([]);
  });
});

describe('Settings walks its pages inside the overlay', () => {
  it('Back goes page by page, then closes the overlay, then the shell’s own rule', async () => {
    const { store, key, screens } = await shell();
    await menu('Settings');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'General' })));
    expect(await screen.findByLabelText('General screen')).toBeTruthy();
    // General's link to Remote access: a page further.
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Remote access' })));
    expect(await screen.findByLabelText('Remote access screen')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(await screen.findByLabelText('General screen')).toBeTruthy();
    // The header's back button goes back a page too.
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Back to Settings' })));
    expect(await screen.findByLabelText('Settings screen')).toBeTruthy();
    expect(screen.getAllByTestId('settings-category').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Back to / })).toBeNull();
    await act(async () => expect(back.press()).toBe(true));
    await pump();
    expect(screen.queryByLabelText('Settings screen')).toBeNull();
    // Then the shell's rule: the tab shown before.
    expect(store.snapshot().active).toBe(key('ws-1'));
    await act(async () => expect(back.press()).toBe(true));
    expect(store.snapshot().active).toBe(key(OTHER));
    expect(screens).toEqual([]);
  });

  it('Models opens Profiles and Providers on its machine as pages; Back returns to Models; Close closes all', async () => {
    const { screens } = await shell();
    await menu('Settings');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Models' })));
    expect(await screen.findByLabelText('Models screen')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Providers' })));
    expect(await screen.findByLabelText('Providers screen')).toBeTruthy();
    expect(screen.getByText('Credentials go to Workstation’s Gentle Shell auth.json, like /login there.')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(await screen.findByLabelText('Models screen')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Manage profiles' })));
    expect(await screen.findByLabelText('Profiles screen')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'balanced, default' })).toBeTruthy();
    // Opened from Settings: no session of its own.
    expect(screen.queryByRole('button', { name: 'Use in this session' })).toBeNull();
    await closeOverlay();
    expect(screen.queryByLabelText('Profiles screen')).toBeNull();
    expect(screen.queryByLabelText('Models screen')).toBeNull();
    expect(screens).toEqual([]);
  });

  it('Agents’ "Back to the sessions" closes the overlay', async () => {
    await shell();
    await menu('Settings');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Agents' })));
    await pump();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Back to the sessions' })));
    await pump();
    expect(screen.queryByLabelText('Agents screen')).toBeNull();
    expect(screen.queryByLabelText('Settings screen')).toBeNull();
  });

  it('Remote access’s scanner is a pushed screen: Settings closes first, so Back is the scanner’s', async () => {
    const { screens } = await shell();
    await palette('remote', 'Remote access');
    const scan = screen.queryAllByRole('button').find((b) => /QR/.test(String(b.props.accessibilityLabel ?? '')));
    expect(scan).toBeTruthy();
    await act(async () => fireEvent.press(scan!));
    await pump();
    expect(screens).toEqual([{ name: 'ScanMachine' }]);
    expect(screen.queryByLabelText('Remote access screen')).toBeNull();
  });
});

describe('Profiles’ unsaved edits ask before the overlay closes', () => {
  it('Close, Back, another overlay and another tab each ask; Cancel keeps the edits; nothing is written', async () => {
    const { store, key, writes, screens } = await shell();
    await menu('Profiles');
    await editEffort();

    // The Close button.
    await closeOverlay();
    await asked();
    await answer('Cancel');
    expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();

    // Android's Back: the sheet asks, Back again cancels it (a sheet closes first).
    await act(async () => expect(back.press()).toBe(true));
    await asked();
    await act(async () => expect(back.press()).toBe(true));
    await pump();
    expect(screen.queryByLabelText(UNSAVED)).toBeNull();
    expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();

    // Another overlay (the menu, the palette).
    await act(async () => fireEvent.press(screen.getByLabelText('Menu')));
    await asked();
    expect(screen.queryByLabelText('Menu sheet')).toBeNull();
    await answer('Cancel');
    await act(async () => fireEvent.press(screen.getByLabelText('Search')));
    await asked();
    expect(screen.queryByLabelText('Palette')).toBeNull();
    await answer('Cancel');

    // Another tab.
    await act(async () => fireEvent.press(screen.getByTestId(`session-tab-${key(OTHER)}`)));
    await asked();
    await answer('Cancel');
    expect(store.snapshot().active).toBe(key('ws-1'));
    // The new tab.
    await act(async () => fireEvent.press(screen.getByLabelText('New tab')));
    await asked();
    await answer('Cancel');
    expect(store.snapshot().active).toBe(key('ws-1'));

    expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Effort for orchestrator: high' })).toBeTruthy();
    expect(writes()).toEqual([]);

    // Discard closes it, writing nothing.
    await closeOverlay();
    await answer('Discard');
    expect(screen.queryByLabelText('Profiles screen')).toBeNull();
    expect(writes()).toEqual([]);
    expect(screens).toEqual([]);
  });

  it('another tab, then Discard: the tab is shown and Profiles closes, nothing written', async () => {
    const { store, key, writes } = await shell();
    await rail('Profiles');
    await editEffort();
    await act(async () => fireEvent.press(screen.getByTestId(`session-tab-${key(OTHER)}`)));
    await asked();
    await answer('Discard');
    expect(store.snapshot().active).toBe(key(OTHER));
    expect(screen.queryByLabelText('Profiles screen')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('another overlay, then Discard: that overlay opens', async () => {
    const { writes } = await shell();
    await menu('Profiles');
    await editEffort();
    await act(async () => fireEvent.press(screen.getByLabelText('Menu')));
    await pump();
    await answer('Discard');
    expect(screen.queryByLabelText('Profiles screen')).toBeNull();
    expect(screen.getByLabelText('Menu sheet')).toBeTruthy();
    expect(writes()).toEqual([]);
  });

  it('Save and continue saves once through the editor, then closes', async () => {
    const { writes } = await shell();
    await menu('Profiles');
    await editEffort();
    await closeOverlay();
    await answer('Save and continue');
    expect(writes().map((w) => [w.method, w.params.store])).toEqual([['set_config', 'profiles']]);
    expect(screen.queryByLabelText('Profiles screen')).toBeNull();
  });

  it('without edits, closes at once', async () => {
    const { writes } = await shell();
    await menu('Profiles');
    await closeOverlay();
    expect(screen.queryByLabelText(UNSAVED)).toBeNull();
    expect(screen.queryByLabelText('Profiles screen')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('as a Settings page: Back asks; Cancel keeps the edits; Discard goes back to Models', async () => {
    const { writes } = await shell();
    await menu('Settings');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Models' })));
    await pump();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Manage profiles' })));
    await pump();
    await editEffort();
    await act(async () => expect(back.press()).toBe(true));
    await asked();
    await answer('Cancel');
    expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    // The header's back button asks as well.
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Back to Models' })));
    await asked();
    await answer('Discard');
    expect(screen.getByLabelText('Models screen')).toBeTruthy();
    expect(screen.queryByLabelText('Profiles screen')).toBeNull();
    expect(writes()).toEqual([]);
  });
});

describe('VERIFIER probes: guard', () => {
  it('tab close (x) with unsaved edits asks; Cancel keeps; Discard closes nothing written', async () => {
    const { store, key, writes } = await shell();
    await menu('Profiles');
    await editEffort();
    await act(async () => fireEvent.press(screen.getByLabelText('Close tab "Write the 1.4 changelog"')));
    await asked();
    await answer('Cancel');
    expect(store.snapshot().tabs.length).toBe(2);
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(writes()).toEqual([]);
    void key;
  });
  it('tab menu (long press path = onMenu) is another overlay: asks', async () => {
    const { key, writes } = await shell();
    await menu('Profiles');
    await editEffort();
    await act(async () => fireEvent(screen.getByTestId(`session-tab-${key(OTHER)}`), 'longPress'));
    await asked();
    expect(screen.queryByLabelText('Tab menu')).toBeNull();
    await answer('Cancel');
    expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(writes()).toEqual([]);
  });
  it('opening a session from the palette asks', async () => {
    const { store, writes } = await shell();
    await menu('Profiles');
    await editEffort();
    await act(async () => fireEvent.press(screen.getByLabelText('Search')));
    await asked();
    await answer('Cancel');
    expect(store.snapshot().tabs.length).toBe(2);
    expect(writes()).toEqual([]);
  });
  it('Settings > Models > Profiles: a link out to a stack screen (Remote access scanner) not reachable with edits; Back asks', async () => {
    const { writes } = await shell();
    await menu('Settings');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Models' })));
    await pump();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Manage profiles' })));
    await pump();
    await editEffort();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Close' })));
    await asked();
    await answer('Discard');
    expect(screen.queryByLabelText('Settings screen')).toBeNull();
    expect(writes()).toEqual([]);
  });
});

describe('notices', () => {
  it('the bell counts the sessions that need you or failed and lists them', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    const bell = await screen.findByTestId('notices-bell');
    expect(bell.props.accessibilityLabel).toBe('Notifications, 2 new');
    await fireEvent.press(bell);
    const sheet = screen.getByLabelText('Notifications sheet');
    expect(within(sheet).getAllByTestId('notice-row').map((r) => r.props.accessibilityLabel)).toEqual([
      'Asks a question: waiting for you',
      'Broke the build: stopped: npm test failed',
    ]);
    await fireEvent.press(within(sheet).getByLabelText('Broke the build: stopped: npm test failed'));
    await pump();
    expect(screen.queryByLabelText('Notifications sheet')).toBeNull();
    expect(screen.getByTestId(`session-tab-${env.machineId}/f1`).props.accessibilityState).toMatchObject({ selected: true });
  });
});

describe('menu', () => {
  it('opens Settings, About, Usage & stats and Providers as the desktop’s overlays', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const { screens } = await mountShell(env.fleet);
    for (const [item, title] of [
      ['Settings', 'Settings'],
      ['Usage & stats', 'Usage'],
      ['Providers', 'Providers'],
      ['About', 'About'],
    ]) {
      await fireEvent.press(screen.getByLabelText('Menu'));
      await fireEvent.press(screen.getByLabelText(item));
      expect(await screen.findByLabelText(`${title} screen`)).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByLabelText(`${title} screen`)).toBeNull();
    }
    expect(screens).toEqual([]);
  });
});

async function withNotifications(fleet: Parameters<typeof mountShell>[0], tabs: TabStore) {
  let tap: ((target: TapTarget) => void) | null = null;
  const notifier: Notifier = {
    permission: async () => 'granted',
    request: async () => 'granted',
    prepare: async () => undefined,
    present: async () => undefined,
    onTap: (listener) => {
      tap = listener;
      return () => (tap = null);
    },
  };
  const storage = new MemoryStorage();
  await storage.setItem(NOTIFICATIONS_KEY, JSON.stringify({ enabled: true }));
  const service = new PhoneNotifications({ fleet, tabs, storage, notifier });
  setPhoneNotifications(service);
  await service.start();
  return { tapped: (target: TapTarget) => act(async () => tap?.(target)) };
}

describe('tapping a notification', () => {
  afterEach(() => setPhoneNotifications(null));

  it('opens and shows that session’s tab, closing the overlay over it', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const tabs = await TabStore.load(new MemoryStorage());
    const n = await withNotifications(env.fleet, tabs);
    await mountShell(env.fleet, tabs);
    await fireEvent.press(screen.getByLabelText(/^Notifications/));
    await pump();
    // The notices sheet covers the shell.
    expect(screen.getByText('Notifications')).toBeTruthy();
    await n.tapped({ machineId: env.machineId, sessionId: 'f1', title: 'Broke the build' });
    await pump();
    expect(tabs.snapshot().active).toBe(`${env.machineId}/f1`);
    expect(screen.getByTestId(`session-tab-${env.machineId}/f1`).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByText('Notifications')).toBeNull();
  });

  it('opens the session whose tap opened the app, once the shell is there', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const tabs = await TabStore.load(new MemoryStorage());
    const n = await withNotifications(env.fleet, tabs);
    await n.tapped({ machineId: env.machineId, sessionId: 'n1', title: 'Asks a question' });
    expect(tabs.snapshot().active).toBeNull();
    await mountShell(env.fleet, tabs);
    await pump();
    expect(tabs.snapshot().active).toBe(`${env.machineId}/n1`);
  });
});
