import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { applyAppearance, current, DEFAULT_APPEARANCE } = require('../../theme/appearance') as typeof import('../../theme/appearance');
applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Studio Light' });
const { colors } = require('../../theme/colors') as typeof import('../../theme/colors');
const { palette } = require('../../theme/palette') as typeof import('../../theme/palette');
const { marksFleet, mountShell } = require('../testShell') as typeof import('../testShell');
const { pump } = require('../../testing/relayHarness') as typeof import('../../testing/relayHarness');
const { toolsFleet } = require('../../testing/toolsHost') as typeof import('../../testing/toolsHost');
const { FleetProvider } = require('../../state/FleetContext') as typeof import('../../state/FleetContext');
const { SettingsPageScreen, SettingsScreen } = require('../../screens/SettingsScreen') as typeof import('../../screens/SettingsScreen');
const { FilesSidebar } = require('../FilesSidebar') as typeof import('../FilesSidebar');
const { statusBarStyle } = require('../../theme/appearance') as typeof import('../../theme/appearance');
const { navigationTheme } = require('../../navigation/RootNavigator') as typeof import('../../navigation/RootNavigator');
/* eslint-enable @typescript-eslint/no-require-imports */

const rgbOf = (value: string): string | null => {
  const v = value.trim();
  if (v === 'transparent') return 'transparent';
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(v);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  const rgba = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v);
  return rgba ? `${rgba[1]},${rgba[2]},${rgba[3]}` : null;
};

/** Every color the theme's tokens have, as r,g,b (an alpha of one counts as that color), plus black, white and clear. */
function allowed(): Set<string> {
  const set = new Set(['0,0,0', '255,255,255', 'transparent']);
  const add = (v: unknown) => {
    if (typeof v === 'string') {
      const rgb = rgbOf(v);
      if (rgb) set.add(rgb);
    } else if (v && typeof v === 'object') for (const x of Object.values(v)) add(x);
  };
  add(colors);
  add(palette);
  return set;
}

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

/** The colors drawn: style colors and svg strokes and fills, with the element they are on (a theme's own preview aside). */
function drawnColors(): { where: string; value: string }[] {
  const out: { where: string; value: string }[] = [];
  const walk = (node: Node | Node[] | string | null) => {
    if (!node || typeof node === 'string') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.props.testID === 'theme-preview') return;
    const style = StyleSheet.flatten(node.props.style as object) as Record<string, unknown> | undefined;
    for (const [key, value] of Object.entries(style ?? {})) if (/color$/i.test(key) && typeof value === 'string') out.push({ where: `${node.type}.${key}`, value });
    for (const key of ['stroke', 'fill', 'color', 'placeholderTextColor', 'selectionColor']) {
      const value = node.props[key];
      if (typeof value === 'string' && value !== 'none' && value !== 'currentColor') out.push({ where: `${node.type}.${key}`, value });
    }
    (node.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as unknown as Node);
  return out;
}

function expectThemeColorsOnly() {
  const ok = allowed();
  const foreign = drawnColors().filter((c) => !ok.has(rgbOf(c.value) ?? c.value));
  expect(foreign).toEqual([]);
}

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

describe('under Studio Light', () => {
  it('the theme is light: dark status bar text and a light navigation theme', () => {
    expect(current.light).toBe(true);
    expect(statusBarStyle()).toBe('dark');
    expect(navigationTheme().dark).toBe(false);
    expect(navigationTheme().colors.background).toBe(colors.panel);
    expect(colors.bg).toBe('#F7F6F3');
  });

  it('the shell, the left drawer and the palette draw with the theme only', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await pump();
    expectThemeColorsOnly();
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
    expectThemeColorsOnly();
    await fireEvent.press(screen.getByTestId('drawer-scrim-left'));
    await fireEvent.press(screen.getByLabelText('Search'));
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    expectThemeColorsOnly();
  });

  it('the right drawer draws with the theme only', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await pump();
    await render(
      <FleetProvider fleet={env.fleet}>
        <FilesSidebar top={0} machineId={env.machineId} client={env.fleet.client(env.machineId)!} capabilities={env.fleet.snapshot().machines[0].capabilities} cwd="/home/me/shop" onScreen={() => undefined} />
      </FleetProvider>,
    );
    await pump();
    // Git's Changes / Branches row, the only one it draws, from the footer's ±N.
    await fireEvent.press(screen.getByTestId('files-changed'));
    await pump();
    expect(within(screen.getByLabelText('Sidebar views')).getAllByRole('tab').length).toBeGreaterThan(1);
    expectThemeColorsOnly();
  });

  it('Settings and its pages draw with the theme only', async () => {
    const env = await marksFleet();
    stop = env.stop;
    for (const page of ['general', 'appearance', 'agents', 'about'] as const) {
      const view = await render(
        <FleetProvider fleet={env.fleet}>
          <SettingsPageScreen page={page} demo={false} />
        </FleetProvider>,
      );
      expectThemeColorsOnly();
      view.unmount();
    }
    await render(
      <FleetProvider fleet={env.fleet}>
        <SettingsScreen onOpen={() => undefined} />
      </FleetProvider>,
    );
    expectThemeColorsOnly();
  });
});
