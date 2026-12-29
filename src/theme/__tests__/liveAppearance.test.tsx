import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MemoryStorage } from '../../machines/store';
import { marksFleet, mountShell } from '../../testing/shell/testShell';
import { pump } from '../../testing/relayHarness';
import { TabStrip } from '../../shell/TabStrip';
import { foreignColors } from '../../testing/themeColors';
import { APPEARANCE_KEY, applyAppearance, current, DEFAULT_APPEARANCE, loadAppearance, setAppearance, setStyle, statusBarStyle, type Appearance } from '../appearance';
import { surface } from '../../screens/sessionSurface';
import { colors } from '../colors';
import { fontChoices } from '../fonts';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined },
}));
const mockBars: string[] = [];
jest.mock('expo-status-bar', () => ({
  StatusBar: ({ style }: { style: string }) => {
    mockBars.push(style);
    return null;
  },
}));
jest.mock('../../state/boot', () => ({ boot: () => new Promise(() => undefined) }));
jest.mock('../../relay/index', () => ({ isDemoTransport: () => false, getTransport: () => ({}) }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}));

const HIDDEN = { includeHiddenElements: true };
const flat = (node: { props: { style?: unknown } }) => (StyleSheet.flatten(node.props.style as object) ?? {}) as Record<string, unknown>;
const isGlass = (color: unknown) => typeof color === 'string' && color.startsWith('rgba(');

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  await act(async () => applyAppearance(DEFAULT_APPEARANCE));
});

async function change(patch: Partial<Appearance>, storage = new MemoryStorage()) {
  await act(async () => setAppearance(storage, patch));
  return storage;
}

async function shell() {
  const env = await marksFleet();
  stop = env.stop;
  await mountShell(env.fleet);
  await pump();
  return env;
}

const TABS = [{ key: 'm/a', title: 'Quiet one', mark: 'idle' as const }, { key: 'm/b', title: 'Shown one', mark: 'idle' as const }];
const strip = () => render(<TabStrip tabs={TABS} active="m/b" onShow={() => undefined} onClose={() => undefined} onMenu={() => undefined} onNew={() => undefined} />);

describe('a new theme, with the app open', () => {
  it('redraws the open shell in the new theme at once, keeping what is open', async () => {
    await shell();
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
    expect(foreignColors()).toEqual([]);
    await change({ theme: 'Studio Light' });
    expect(current.theme).toBe('Studio Light');
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
    expect(foreignColors()).toEqual([]);
    await change({ theme: 'Gentleman-Cute' });
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
    expect(foreignColors()).toEqual([]);
  });

  it('an animated theme starts its scene behind the shell at once, and a plain one ends it', async () => {
    await shell();
    expect(screen.queryByTestId('scene-backdrop', HIDDEN)).toBeNull();
    await change({ theme: 'Koi Pond' });
    expect(screen.getByTestId('scene-backdrop', HIDDEN)).toBeTruthy();
    expect(flat(screen.getByTestId('shell')).backgroundColor).toBe(colors.bg);
    expect(foreignColors()).toEqual([]);
    await change({ theme: 'Studio' });
    expect(screen.queryByTestId('scene-backdrop', HIDDEN)).toBeNull();
    expect(foreignColors()).toEqual([]);
  });

  it('turns the status bar text dark over a light theme and light again over a dark one', async () => {
    const { AppRoot } = jest.requireActual('../../AppRoot') as typeof import('../../AppRoot');
    mockBars.length = 0;
    await render(<AppRoot />);
    expect(mockBars[mockBars.length - 1]).toBe('light');
    await change({ theme: 'Studio Light' });
    expect(statusBarStyle()).toBe('dark');
    expect(mockBars[mockBars.length - 1]).toBe('dark');
    await change({ theme: 'Gentle' });
    expect(mockBars[mockBars.length - 1]).toBe('light');
  });
});

describe('sizes, fonts and borders, with the app open', () => {
  it('the interface size scales text at once', async () => {
    await strip();
    const title = () => flat(screen.getByText('Quiet one'));
    expect(title().fontSize).toBe(12.5);
    await change({ interfaceSize: 120 });
    expect(title().fontSize).toBe(15);
    await change({ interfaceSize: 80 });
    expect(title().fontSize).toBe(10);
  });

  it('the interface font reaches text at once, and the default takes it away again; the wrapper is installed once', async () => {
    await strip();
    const [, family, other] = fontChoices('interface');
    expect(flat(screen.getByText('Quiet one')).fontFamily).toBeUndefined();
    await change({ interfaceFont: family });
    expect(flat(screen.getByText('Quiet one')).fontFamily).toBe(family);
    const wrapped = StyleSheet.create;
    await change({ interfaceFont: other });
    expect(flat(screen.getByText('Quiet one')).fontFamily).toBe(other);
    await change({ interfaceFont: null });
    expect(flat(screen.getByText('Quiet one')).fontFamily).toBeUndefined();
    await change({ interfaceFont: family });
    expect(StyleSheet.create).toBe(wrapped);
  });

  it('panel borders and their custom color apply at once', async () => {
    await shell();
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    const panel = () => {
      let node = screen.getByLabelText('Sidebar');
      while (node.parent && flat(node).borderRightWidth === undefined) node = node.parent;
      return flat(node);
    };
    expect(panel().borderColor).toBe('rgba(255,255,255,0.14)');
    await change({ panelBorders: 'custom', panelBorderColor: '#12ab34' });
    expect(panel().borderColor).toBe('#12ab34');
    await change({ panelBorders: 'off' });
    expect(panel().borderColor).toBe('transparent');
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
  });
});

describe('the glass, with the app open', () => {
  it('transparency and opacity change the glass at once over an animated theme', async () => {
    await change({ theme: 'Koi Pond' });
    await strip();
    const window = () => flat(screen.getByTestId('tab-strip')).backgroundColor;
    const before = colors.window;
    expect(isGlass(before)).toBe(true);
    await change({ transparency: 0.2 });
    expect(colors.window).not.toBe(before);
    expect(window()).toBe(colors.window);
    const surface = colors.surface;
    await change({ opacity: 0.8 });
    expect(colors.surface).not.toBe(surface);
    expect(foreignColors()).toEqual([]);
  });

  it('hiding decorations makes the panels opaque and stops the scene at once; showing them brings both back', async () => {
    await change({ theme: 'Koi Pond' });
    await shell();
    expect(screen.getByTestId('scene-backdrop', HIDDEN)).toBeTruthy();
    expect(isGlass(colors.panel)).toBe(true);
    await act(async () => setStyle(new MemoryStorage(), { decorations: 'hidden' }));
    expect(screen.queryByTestId('scene-backdrop', HIDDEN)).toBeNull();
    expect(isGlass(colors.panel)).toBe(false);
    expect(flat(screen.getByTestId('shell')).backgroundColor).toBe(colors.panel);
    expect(foreignColors().filter((c) => isGlass(c.value))).toEqual([]);
    await act(async () => setStyle(new MemoryStorage(), { decorations: 'shown' }));
    expect(screen.getByTestId('scene-backdrop', HIDDEN)).toBeTruthy();
    expect(isGlass(colors.panel)).toBe(true);
    expect(flat(screen.getByTestId('shell')).backgroundColor).toBe(colors.bg);
  });
});

describe('saved as it applies', () => {
  it('a change is saved and read back at the next start', async () => {
    const storage = await change({ theme: 'Aurora', interfaceSize: 110, panelBorders: 'theme', codeFontSize: 15, transparency: 0.4 });
    expect(JSON.parse((await storage.getItem(APPEARANCE_KEY))!)).toMatchObject({ version: 2, theme: 'Aurora', interfaceSize: 110 });
    expect(await loadAppearance(storage)).toEqual({ ...DEFAULT_APPEARANCE, theme: 'Aurora', interfaceSize: 110, panelBorders: 'theme', codeFontSize: 15, transparency: 0.4 });
  });

  it('a value outside a setting’s choices is refused and nothing changes', async () => {
    const storage = new MemoryStorage();
    await expect(setAppearance(storage, { interfaceSize: 'big' as never })).rejects.toThrow();
    await expect(setAppearance(storage, { theme: 'No Such Theme' })).rejects.toThrow();
    await expect(setAppearance(storage, { panelBorderColor: '#fff' })).rejects.toThrow();
    expect(current.appearance).toEqual(DEFAULT_APPEARANCE);
    expect(await storage.getItem(APPEARANCE_KEY)).toBeNull();
  });
});

it('gives the session and Command center background a new style on a theme change: the same object is never drawn again', async () => {
  await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Studio' }));
  const before = surface.session;
  const dark = before.backgroundColor;
  await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Studio Light' }));
  expect(surface.session).not.toBe(before);
  expect(surface.session.backgroundColor).not.toBe(dark);
  await act(async () => applyAppearance(DEFAULT_APPEARANCE));
});
