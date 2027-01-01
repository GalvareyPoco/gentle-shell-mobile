import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { BrowserStore } from '../../browser/store';
import { t } from '../../i18n';
import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { SessionEntry } from '../../relay/protocol';
import { LayoutStore } from '../../state/layout';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { fakeBack } from '../../testing/shell/testBack';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const FOLDED = 411;
const MEDIUM = 750;
const EXPANDED = 900;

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

const SESSIONS: SessionEntry[] = [
  { id: 's1', title: 'Fix the form', cwd: '/home/me/shop', state: 'idle', since: 2 },
  { id: 's2', title: 'Release notes', cwd: '/home/me/docs', state: 'idle', since: 1 },
];
const FOLDERS = { '/home/me': [{ name: 'untouched', dir: true, repo: false }], '/home/me/untouched': [] };

interface Setup {
  width: number;
  sessions?: SessionEntry[];
  machines?: { name: string; address: string }[];
  compactRail?: boolean;
  shown?: boolean;
}

async function shell({ width, sessions = [], machines = [{ name: 'Workstation', address: 'box' }], compactRail = false, shown = false }: Setup) {
  await setWindow(width);
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  transport.addHost('box', 47471, new FakeHost({ sessions: sessions.map((s) => ({ ...s })), folders: FOLDERS }));
  transport.addHost('lap', 47471, new FakeHost({ folders: FOLDERS }));
  const store = await MachineStore.load(new MemoryStorage());
  const ids: Record<string, string> = {};
  for (const machine of machines) ids[machine.name] = (await store.add(machine)).id;
  const fleet = new Fleet({ store, transport });
  fleet.start();
  stop = () => fleet.stop();
  await pump();
  const tabs = await TabStore.load(new MemoryStorage());
  if (shown) tabs.open({ machineId: ids.Workstation, sessionId: 's1', title: 'Fix the form', cwd: '/home/me/shop' });
  const layout = await LayoutStore.load(new MemoryStorage());
  if (compactRail) layout.setCompact(true);
  const { screens } = await mountShell(fleet, tabs, layout, new BrowserStore(new MemoryStorage()));
  return { ids, tabs, transport, screens };
}

const press = async (target: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(target);
  await pump();
};
const palette = () => screen.getByLabelText('Palette');
const rows = () => within(palette()).queryAllByTestId('palette-row');
const names = () => rows().map((r) => r.props.accessibilityLabel as string);
const newWorkspace = () => press(screen.getByLabelText('New workspace'));
const menuItems = () =>
  within(screen.getByTestId('workspace-menu'))
    .getAllByRole('menuitem')
    .map((i) => i.props.accessibilityLabel as string);

const fromPalette = async (machine: string) => {
  expect(within(palette()).getAllByRole('header')[0]).toHaveTextContent('Machines');
  expect(names()[0]).toBe(machine);
  await press(rows()[0]);
};

const ENTRIES: { entry: string; setup: Omit<Setup, 'sessions'>; go(): Promise<void> }[] = [
  {
    entry: 'the chip’s drawer, folded',
    setup: { width: FOLDED },
    go: async () => {
      await press(screen.getByTestId('workspace-chip'));
      await newWorkspace();
      await fromPalette('Workstation');
    },
  },
  ...[MEDIUM, EXPANDED].map((width) => ({
    entry: `the docked sidebar at ${width}`,
    setup: { width },
    go: async () => {
      await newWorkspace();
      await fromPalette('Workstation');
    },
  })),
  {
    entry: 'the compact rail',
    setup: { width: MEDIUM, compactRail: true },
    go: async () => {
      await newWorkspace();
      await fromPalette('Workstation');
    },
  },
  ...[MEDIUM, EXPANDED].map((width) => ({
    entry: `the workspace chip’s menu at ${width}`,
    setup: { width },
    go: async () => {
      await press(screen.getByTestId('workspace-chip'));
      expect(menuItems()[0]).toBe('New session on Workstation…');
      await press(within(screen.getByTestId('workspace-menu')).getByRole('menuitem', { name: 'New session on Workstation…' }));
    },
  })),
  {
    entry: 'the workspace menu’s search',
    setup: { width: MEDIUM },
    go: async () => {
      await press(screen.getByTestId('workspace-chip'));
      await press(screen.getByRole('menuitem', { name: 'Search workspaces…' }));
      await fromPalette('Workstation');
    },
  },
  {
    entry: 'the home’s “Choose a folder”',
    setup: { width: FOLDED },
    go: async () => {
      await press(screen.getByTestId('center-target'));
      await press(screen.getByRole('button', { name: t('native.center.choose_folder') }));
    },
  },
  {
    entry: 'the title bar’s +, with no tabs',
    setup: { width: FOLDED },
    go: () => press(screen.getByLabelText(t('workspace.tabs.new'))),
  },
];

async function startsInAnyFolder(env: Awaited<ReturnType<typeof shell>>, machine = 'Workstation') {
  expect(screen.queryByLabelText('Palette')).toBeNull();
  expect(screen.queryByTestId('workspace-menu')).toBeNull();
  expect(screen.getByRole('radio', { name: machine, checked: true })).toBeTruthy();
  if (!screen.queryByLabelText(/^untouched/)) await press(screen.getByLabelText('Up one folder'));
  await press(within(screen.getByTestId('folder-list')).getByLabelText(/^untouched/));
  expect(env.transport.sent('open')).toEqual([]);
  await press(screen.getByLabelText(t('native.folder.open_session_in', { name: 'untouched' })));
  expect(env.transport.sent('open')).toMatchObject([{ cwd: '/home/me/untouched' }]);
  expect(env.tabs.snapshot().active).toBe(`${env.ids[machine]}/fake-1`);
}

describe('starting on a machine', () => {
  describe.each([
    ['with sessions', SESSIONS],
    ['with no session at all', []],
  ])('%s', (_, sessions) => {
    it.each(ENTRIES)('from $entry', async ({ setup, go }) => {
      const env = await shell({ ...setup, sessions });
      await go();
      await startsInAnyFolder(env);
    });
  });

  it('from a shown session, folded', async () => {
    const env = await shell({ width: FOLDED, sessions: SESSIONS, shown: true });
    await press(screen.getByTestId('workspace-chip'));
    await newWorkspace();
    await fromPalette('Workstation');
    await startsInAnyFolder(env);
  });

  it('chooses the machine asked for, also over a form already open on it with another picked', async () => {
    const env = await shell({
      width: FOLDED,
      machines: [
        { name: 'Workstation', address: 'box' },
        { name: 'Laptop', address: 'lap' },
      ],
    });
    const ask = async () => {
      await press(screen.getByTestId('workspace-chip'));
      await newWorkspace();
      await press(rows().find((r) => r.props.accessibilityLabel === 'Laptop')!);
    };
    await ask();
    expect(screen.getByRole('radio', { name: 'Laptop', checked: true })).toBeTruthy();
    await press(screen.getByRole('radio', { name: 'Workstation' }));
    await ask();
    await startsInAnyFolder(env, 'Laptop');
  });
});

describe('a machine that is not connected', () => {
  const machines = [
    { name: 'Old desk', address: 'gone-box' },
    { name: 'Workstation', address: 'box' },
  ];

  it('shows its state in the palette, does nothing when pressed, and Enter runs the connected one', async () => {
    const env = await shell({ width: FOLDED, machines });
    await press(screen.getByTestId('workspace-chip'));
    await newWorkspace();
    const desk = rows().find((r) => r.props.accessibilityLabel === 'Old desk')!;
    expect(desk.props.accessibilityState).toMatchObject({ disabled: true, selected: false });
    expect(desk.props.accessibilityHint).toBe('Unreachable');
    await press(desk);
    expect(palette()).toBeTruthy();
    await fireEvent(within(palette()).getByLabelText('Find or create a workspace…'), 'submitEditing');
    await pump();
    await startsInAnyFolder(env);
  });

  it('has no “New session on” in the workspace menu', async () => {
    await shell({ width: MEDIUM, machines });
    await press(screen.getByTestId('workspace-chip'));
    expect(menuItems().filter((name) => name.startsWith('New session on'))).toEqual(['New session on Workstation…']);
  });
});

describe('with no machine at all', () => {
  const addsOne = () => {
    expect(screen.queryByLabelText('Palette')).toBeNull();
    expect(screen.getByLabelText('Remote access screen')).toBeTruthy();
  };

  it.each([
    ['the chip’s drawer', { width: FOLDED }, true],
    ['the docked sidebar', { width: MEDIUM }, false],
    ['the compact rail', { width: MEDIUM, compactRail: true }, false],
  ])('%s offers “Add a machine”', async (_, setup, drawer) => {
    await shell({ ...setup, machines: [] });
    if (drawer) await press(screen.getByTestId('workspace-chip'));
    await newWorkspace();
    expect(names()).toEqual(['Add a machine']);
    await press(rows()[0]);
    addsOne();
  });

  it('the workspace menu offers it first', async () => {
    await shell({ width: MEDIUM, machines: [] });
    await press(screen.getByTestId('workspace-chip'));
    expect(menuItems()[0]).toBe('Add a machine');
    await press(screen.getByRole('menuitem', { name: 'Add a machine' }));
    expect(screen.queryByTestId('workspace-menu')).toBeNull();
    expect(screen.getByText(t('native.discovery.scan_qr'))).toBeTruthy();
  });

  it('the home and the title bar’s form offer it', async () => {
    const { screens } = await shell({ width: FOLDED, machines: [] });
    expect(within(screen.getByTestId('home')).getByRole('button', { name: 'Add a machine' })).toBeTruthy();
    await press(screen.getByLabelText(t('workspace.tabs.new')));
    await press(screen.getByRole('button', { name: 'Add a machine' }));
    expect(screens).toEqual([{ name: 'SettingsPage', page: 'remote-access' }]);
  });
});
