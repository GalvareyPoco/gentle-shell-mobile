import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { applyAppearance, current, DEFAULT_APPEARANCE, liveStyle } from '../../theme/appearance';
import { colors } from '../../theme/colors';
import { fontChoices } from '../../theme/fonts';
import { SettingsPageScreen, SettingsScreen } from '../SettingsScreen';

const mockStored = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async (key: string) => mockStored.get(key) ?? null, setItem: async (key: string, value: string) => void mockStored.set(key, value) },
}));

beforeEach(() => {
  mockStored.clear();
});
afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

/** What the page saved (the v2 record). */
const saved = () => JSON.parse(mockStored.get('gentle-shell-mobile/appearance/v2')!) as Record<string, unknown>;

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function emptyFleet() {
  const store = await MachineStore.load(new MemoryStorage());
  return new Fleet({ store, transport: new FakeTransport() });
}

describe('SettingsScreen', () => {
  it('lists only the categories with something in them, and opens one', async () => {
    const opened: string[] = [];
    await render(
      <FleetProvider fleet={await emptyFleet()}>
        <SettingsScreen onOpen={(page) => opened.push(page)} />
      </FleetProvider>,
    );
    expect(screen.getAllByTestId('settings-category').map((c) => c.props.accessibilityLabel)).toEqual(['General', 'Voice models', 'Appearance', 'Agents', 'Models', 'Remote access', 'Notifications', 'Water reminder', 'Updates', 'About']);
    for (const empty of ['Integrations', 'Extensions', 'Keyboard', 'Devices']) expect(screen.queryByText(empty)).toBeNull();
    await fireEvent.press(screen.getByLabelText('Remote access'));
    expect(opened).toEqual(['remote-access']);
  });
});

describe('About', () => {
  it('says the native relay is in use', async () => {
    await render(
      <FleetProvider fleet={await emptyFleet()}>
        <SettingsPageScreen page="about" demo={false} />
      </FleetProvider>,
    );
    expect(screen.getByLabelText('Transport: Native relay')).toBeTruthy();
    expect(screen.queryByText('Demo data')).toBeNull();
    expect(screen.getByText('Version')).toBeTruthy();
    expect(screen.getByText('Gentle Shell')).toBeTruthy();
    expect(screen.queryByText('Gentle Shell Native')).toBeNull();
  });

  it('says the demo data is in use', async () => {
    await render(
      <FleetProvider fleet={await emptyFleet()}>
        <SettingsPageScreen page="about" demo />
      </FleetProvider>,
    );
    expect(screen.getByLabelText('Transport: Demo data')).toBeTruthy();
  });
});

describe('About’s third-party licenses', () => {
  it('lists the bundled notices in full: xterm, its fit addon and the Nerd Font with its icon sets’ licenses', async () => {
    await render(
      <FleetProvider fleet={await emptyFleet()}>
        <SettingsPageScreen page="about" demo={false} />
      </FleetProvider>,
    );
    expect(screen.getByText('Third-party licenses')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('xterm.js 6.0.0 (@xterm/xterm), MIT'));
    expect(screen.getByText(/Copyright \(c\) 2017-2019, The xterm.js authors/)).toBeTruthy();
    expect(screen.getAllByText(/Permission is hereby granted, free of charge/).length).toBe(1);
    await fireEvent.press(screen.getByLabelText('Symbols Nerd Font Mono 3.5.1 (Nerd Fonts), MIT'));
    expect(screen.getByText(/Copyright \(c\) 2014 Ryan L McIntyre/)).toBeTruthy();
    for (const set of ['Codicons · CC BY 4.0', 'Font Logos · unlicensed', 'MaterialDesign · Apache 2.0', 'Weather Icons · OFL 1.1']) expect(screen.getByLabelText(new RegExp(`^${set}`))).toBeTruthy();
    expect(screen.getByLabelText('react-native 0.88.2, MIT')).toBeTruthy();
  });
});

describe('General', () => {
  it('says where agents run (the machines, in Remote access) and the diagnostics a phone has', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    const opened: unknown[] = [];
    await render(
      <FleetProvider fleet={env.fleet}>
        <SettingsPageScreen page="general" demo={false} onOpen={(route) => opened.push(route)} />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByText('Where agents run')).toBeTruthy();
    expect(screen.getByLabelText('Machines: 1 connected of 3')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Remote access'));
    expect(opened).toEqual([{ name: 'SettingsPage', page: 'remote-access' }]);
    expect(screen.getByText('Diagnostics')).toBeTruthy();
    expect(screen.getByLabelText('Transport: Native relay')).toBeTruthy();
    expect(screen.getByLabelText('Theme: Gentleman-Cute')).toBeTruthy();
    expect(screen.getByText('Platform')).toBeTruthy();
  });

  it('reads every diagnostics fact as one "name: value" item, as its other rows do', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <SettingsPageScreen page="general" demo={false} />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByLabelText(/^Version: \S+/)).toBeTruthy();
    expect(screen.getByLabelText(/^Platform: \S+/)).toBeTruthy();
    expect(screen.getByLabelText('Interface size: 100%')).toBeTruthy();
  });
});

describe('Updates', () => {
  it('shows the connected machine’s Gentle Shell and Engram through its own session, running nothing', async () => {
    const fetched: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = jest.fn(async (url: string) => {
      fetched.push(String(url));
      return { ok: false, json: async () => null };
    }) as unknown as typeof fetch;
    try {
      const env = await toolsFleet();
      stop = env.stop;
      await render(
        <FleetProvider fleet={env.fleet}>
          <SettingsPageScreen page="updates" demo={false} />
        </FleetProvider>,
      );
      await pump();
      expect(screen.getByText('Gentle Shell and Engram')).toBeTruthy();
      expect(screen.getByLabelText('Versions: gentle-shell 5.3.0 · pi 1.6.0')).toBeTruthy();
      const reads = env.sent('desktop').map((m) => JSON.parse(String(m.payload)) as { method: string; params: unknown });
      expect(reads.filter((r) => r.method === 'get_update_status').map((r) => r.params)).toEqual([{}]);
      expect(fetched).toEqual(['https://api.github.com/repos/Gentleman-Programming/engram/releases/latest']);
      expect(screen.getByLabelText("Engram: couldn't check")).toBeTruthy();
      expect(env.sent('exec')).toEqual([]);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('Agents', () => {
  it('points at the session’s own controls instead of repeating them', async () => {
    const back: string[] = [];
    await render(
      <FleetProvider fleet={await emptyFleet()}>
        <SettingsPageScreen page="agents" demo={false} onBack={() => back.push('shell')} />
      </FleetProvider>,
    );
    expect(screen.getByText('Per session')).toBeTruthy();
    expect(screen.getByText(/review mode, the permission mode and the background helpers/i)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Back to the sessions'));
    expect(back).toEqual(['shell']);
  });
});

describe('Appearance', () => {
  async function appearance() {
    await render(
      <FleetProvider fleet={await emptyFleet()}>
        <SettingsPageScreen page="appearance" demo={false} />
      </FleetProvider>,
    );
    await act(async () => undefined);
  }

  it('lists the seven themes, then the animated ones, with the active one marked', async () => {
    await appearance();
    const rows = screen.getAllByTestId('theme-row').map((r) => r.props.accessibilityLabel);
    expect(rows.slice(0, 7)).toEqual([
      'Gentleman-Cute, dark',
      'Gentleman-Sexy, dark',
      'Gentle, dark',
      'Studio, dark',
      'Studio Light, light',
      'Clay, dark',
      'Clay Light, light',
    ]);
    expect(rows).toHaveLength(28);
    expect(rows.slice(7, 9)).toEqual(['Aurora, dark, animated', 'Petals, dark, animated']);
    expect(rows).toContain('Cloud Drift, light, animated');
    expect(screen.getByLabelText('Gentleman-Cute, dark').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText('Active theme')).toBeTruthy();
  });

  it('choosing a theme applies it at once and saves it: no confirmation, no reload', async () => {
    await appearance();
    await fireEvent.press(screen.getByLabelText('Studio Light, light'));
    expect(screen.queryByText('Apply Studio Light?')).toBeNull();
    expect(screen.queryByText('The app reloads to apply the theme.')).toBeNull();
    expect(current.theme).toBe('Studio Light');
    expect(colors.bg).toBe('#F7F6F3');
    expect(screen.getByLabelText('Studio Light, light').props.accessibilityState).toMatchObject({ selected: true });
    await waitFor(() => expect(saved()).toEqual({ version: 2, ...DEFAULT_APPEARANCE, theme: 'Studio Light' }));
    expect(screen.queryByLabelText('Apply and reload')).toBeNull();
  });

  it('the interface size and panel borders apply at once and are saved', async () => {
    await appearance();
    expect(screen.getByLabelText('Interface size: 100%')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Bigger'));
    await fireEvent.press(screen.getByLabelText('Bigger'));
    expect(screen.getByLabelText('Interface size: 120%')).toBeTruthy();
    expect(current.appearance.interfaceSize).toBe(120);
    await fireEvent.press(within(screen.getByLabelText('Panel borders')).getByRole('radio', { name: 'Off' }));
    expect(screen.getByText('Panels are separated by space only.')).toBeTruthy();
    expect(colors.panelEdge).toBe('transparent');
    await waitFor(() => expect(saved()).toEqual({ version: 2, ...DEFAULT_APPEARANCE, interfaceSize: 120, panelBorders: 'off' }));
    expect(screen.queryByLabelText('Apply and reload')).toBeNull();
  });

  it('lays out the desktop’s Appearance pages that mean something on a phone, in its order', async () => {
    await appearance();
    const headers = screen.getAllByRole('header').map((h) => h.props.children);
    expect(headers).toEqual(['Workspace', 'Composer', 'Task list', 'Typography', 'Fonts', 'Themes', 'Theme library', 'Visual effects', 'Window & interface']);
    // Desktop only: none of these rows (Blur and Background need a picture, which no bundled theme has).
    for (const left of ['Blur', 'Background', 'Conversation width', 'Animate in the background', 'Tool placement']) expect(screen.queryByText(left)).toBeNull();
  });

  it('transparency and opacity: the desktop’s sliders, 0–100 % in steps of 1, 60 % and 0 % by default, applied at once', async () => {
    await appearance();
    const clear = screen.getByLabelText('Transparency');
    expect(clear.props.accessibilityRole).toBe('adjustable');
    expect(clear.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 60, text: '60%' });
    expect(screen.getByText("How much the desktop or the theme's background shows through the window.")).toBeTruthy();
    const firm = screen.getByLabelText('Opacity');
    expect(firm.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 0, text: '0%' });
    expect(screen.getByText('How solid the areas with text are. Raise it if text is hard to read over your desktop.')).toBeTruthy();
    await fireEvent(clear, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent(firm, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await fireEvent(firm, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent(firm, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(screen.getByLabelText('Transparency').props.accessibilityValue).toMatchObject({ now: 61, text: '61%' });
    expect(screen.getByLabelText('Opacity').props.accessibilityValue).toMatchObject({ now: 2 });
    expect(current.appearance).toMatchObject({ transparency: 0.61, opacity: 0.02 });
    await waitFor(() => expect(saved()).toEqual({ version: 2, ...DEFAULT_APPEARANCE, transparency: 0.61, opacity: 0.02 }));
  });

  it('the tab progress hint speaks of a touch, not a mouse', async () => {
    await appearance();
    expect(screen.getByText('A ring on the agent’s tab; touch it for the list.')).toBeTruthy();
    expect(screen.queryByText("A ring on the agent's tab; hover it for the list.")).toBeNull();
  });

  it('every control of the page is in the accessibility tree: no container groups or hides them', async () => {
    await appearance();
    const radios = screen.getAllByRole('radio');
    expect(radios.length).toBeGreaterThan(40);
    // Three of the desktop's, and "Match the app icon to the theme".
    expect(screen.getAllByRole('switch')).toHaveLength(4);
    expect(screen.getAllByRole('adjustable')).toHaveLength(2);
    expect(screen.queryAllByRole('radio', { includeHiddenElements: false })).toHaveLength(radios.length);
  });

  it('filters the theme library by kind; Animated lists the animated themes; the filter is not saved', async () => {
    await appearance();
    const filter = screen.getByLabelText('Theme filter');
    expect(within(filter).getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['All', 'Dark', 'Light', 'Animated']);
    expect(within(filter).getByRole('radio', { name: 'All' }).props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(within(filter).getByRole('radio', { name: 'Light' }));
    expect(screen.getAllByTestId('theme-row').map((r) => r.props.accessibilityLabel)).toEqual(['Studio Light, light', 'Clay Light, light', 'Cloud Drift, light, animated']);
    await fireEvent.press(within(filter).getByRole('radio', { name: 'Dark' }));
    expect(screen.getAllByTestId('theme-row')).toHaveLength(25);
    await fireEvent.press(within(filter).getByRole('radio', { name: 'Animated' }));
    const animated = screen.getAllByTestId('theme-row').map((r) => r.props.accessibilityLabel);
    expect(animated).toHaveLength(21);
    expect(animated.every((label) => label.endsWith(', animated'))).toBe(true);
    expect(animated[0]).toBe('Aurora, dark, animated');
    expect(screen.queryByText('No themes match. Try another name or filter.')).toBeNull();
    expect(mockStored.size).toBe(0);
  });

  it('the composer’s input style, thinking in the chat and the task list apply at once and are saved, with no reload', async () => {
    await appearance();
    const input = screen.getByLabelText('Input style');
    expect(within(input).getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Card', 'Bar', 'Prompt', 'Pill', 'Soft']);
    expect(screen.getByText('A floating card with its controls inside; folder and branch below.')).toBeTruthy();
    await fireEvent.press(within(input).getByRole('radio', { name: 'Pill' }));
    expect(screen.getByText('One rounded pill: attach, text and send on the same line.')).toBeTruthy();
    expect(within(input).getByRole('radio', { name: 'Pill' }).props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(within(screen.getByLabelText('Thinking in the chat')).getByRole('radio', { name: 'Hide' }));
    expect(screen.getByText('Only what you see; the effort stays.')).toBeTruthy();

    const list = screen.getByLabelText('Show it as');
    expect(within(list).getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Island', 'Chip', 'Line', 'Panel', 'Card', 'Corner', 'Drawer', 'Board']);
    expect(screen.queryByLabelText('Task corner')).toBeNull();
    await fireEvent.press(within(list).getByRole('radio', { name: 'Corner' }));
    expect(screen.getByText('A small widget in a corner; drag it to another one.')).toBeTruthy();
    await fireEvent.press(within(screen.getByLabelText('Task corner')).getByRole('radio', { name: 'Top left' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'Progress on tab' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'Task notices' }));
    expect(screen.getByRole('switch', { name: 'Task notices' }).props.accessibilityState).toMatchObject({ checked: true });

    await waitFor(() => expect(saved()).toMatchObject({ inputStyle: 'pill', hideThinking: true, todoStyle: 'corner', todoCorner: 'top-left', todoTabProgress: true, todoToasts: true }));
    expect(liveStyle()).toMatchObject({ inputStyle: 'pill', hideThinking: true, todoStyle: 'corner', todoCorner: 'top-left', todoTabProgress: true, todoToasts: true });
    expect(screen.queryByLabelText('Apply and reload')).toBeNull();
  });

  it('themes: “Match the app icon to the theme”, on by default, saved at once when turned off', async () => {
    await appearance();
    const toggle = screen.getByRole('switch', { name: 'Match the app icon to the theme' });
    expect(toggle.props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByText('The home screen icon shows the theme: the rose in its colors, or an animated theme’s own picture. iPhone and iPad confirm each change; Android changes it when you leave the app.')).toBeTruthy();
    await fireEvent.press(toggle);
    await waitFor(() => expect(saved()).toMatchObject({ matchAppIcon: false }));
    expect(liveStyle().matchAppIcon).toBe(false);
    expect(screen.getByRole('switch', { name: 'Match the app icon to the theme' }).props.accessibilityState).toMatchObject({ checked: false });
  });

  it('visual effects: decorations, scene motion, animate while you work and typing kisses, with the desktop’s words, saved at once', async () => {
    await appearance();
    await fireEvent.press(within(screen.getByLabelText('Decorations')).getByRole('radio', { name: 'Hide' }));
    expect(screen.getByText("Only the theme's colors. Its scene stops and costs nothing.")).toBeTruthy();
    const motion = screen.getByLabelText('Scene motion');
    expect(within(motion).getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Fluid', 'Smooth', 'Calm', 'Still']);
    expect(screen.getByText('Up to 20 fps, smoothed between frames.')).toBeTruthy();
    await fireEvent.press(within(motion).getByRole('radio', { name: 'Still' }));
    expect(screen.getByText('No motion. Costs nothing.')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Animate while you work' }).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('switch', { name: 'Animate while you work' }));
    const kisses = screen.getByLabelText('Typing kisses');
    expect(screen.getByText('Kisses float up as you type, unless the system reduces motion.')).toBeTruthy();
    await fireEvent.press(within(kisses).getByRole('radio', { name: 'Off' }));
    expect(screen.getByText('No kisses while typing.')).toBeTruthy();
    await waitFor(() => expect(saved()).toMatchObject({ decorations: 'hidden', sceneMotion: 'still', animateWhileWorking: false, typingKisses: 'off' }));
  });

  it('scene scale: Middle, Desktop and Fixed 22 px beside scene motion, Middle by default, each with its line; applied at once and saved', async () => {
    await appearance();
    const scale = screen.getByLabelText('Scene scale');
    expect(scale.props.accessibilityRole).toBe('radiogroup');
    const radios = within(scale).getAllByRole('radio');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Middle', 'Desktop', 'Fixed 22 px']);
    expect(within(scale).getByRole('radio', { name: 'Middle' }).props.accessibilityState).toMatchObject({ selected: true, checked: true });
    expect(screen.getByText('Figures you can recognise: about 32 columns on a phone, more on a wider screen.')).toBeTruthy();
    // In Visual effects, right after scene motion.
    expect(screen.getAllByLabelText(/^(Scene motion|Scene scale|Typing kisses)$/).map((g) => g.props.accessibilityLabel)).toEqual(['Scene motion', 'Scene scale', 'Typing kisses']);
    await fireEvent.press(within(scale).getByRole('radio', { name: 'Desktop' }));
    expect(screen.getByText('The desktop’s composition: fine figures, small dots on a phone.')).toBeTruthy();
    expect(liveStyle().sceneScale).toBe('desktop');
    await waitFor(() => expect(saved()).toEqual({ version: 2, ...DEFAULT_APPEARANCE, sceneScale: 'desktop' }));
    await fireEvent.press(within(scale).getByRole('radio', { name: 'Fixed 22 px' }));
    expect(screen.getByText('The theme’s 22 px cell at any width: big tiles, cut at the edges.')).toBeTruthy();
    expect(within(scale).getByRole('radio', { name: 'Fixed 22 px' }).props.accessibilityState).toMatchObject({ selected: true });
    await waitFor(() => expect(saved()).toMatchObject({ sceneScale: 'fixed22' }));
  });

  it('fonts: system families only, code and terminal sizes 8–32 px; applied at once and saved', async () => {
    await appearance();
    expect(screen.getByText('System fonts only: a phone doesn’t list its installed fonts, and the app bundles none.')).toBeTruthy();
    const code = fontChoices('code');
    expect(within(screen.getByLabelText('Code font')).getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Default', ...code]);
    expect(within(screen.getByLabelText('Terminal font')).getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Same as code font', ...code]);
    expect(within(screen.getByLabelText('Interface font')).getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Default', ...fontChoices('interface')]);
    await fireEvent.press(within(screen.getByLabelText('Code font')).getByRole('radio', { name: code[1] }));
    expect(screen.getByLabelText('Code font size: 13 px')).toBeTruthy();
    for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByLabelText('Code font: bigger'));
    expect(screen.getByLabelText('Code font size: 16 px')).toBeTruthy();
    for (let i = 0; i < 10; i++) await fireEvent.press(screen.getByLabelText('Terminal font: smaller'));
    expect(screen.getByLabelText('Terminal font size: 8 px')).toBeTruthy();
    expect(current.appearance).toMatchObject({ codeFont: code[1], codeFontSize: 16, terminalFontSize: 8, terminalFont: null });
    await waitFor(() => expect(saved()).toMatchObject({ codeFont: code[1], codeFontSize: 16, terminalFontSize: 8, terminalFont: null }));
    expect(screen.queryByLabelText('Apply and reload')).toBeNull();
  });

  it('panel borders: Custom adds a color picker made of swatches and a #rrggbb field; a color written right applies at once', async () => {
    await appearance();
    const borders = screen.getByLabelText('Panel borders');
    expect(within(borders).getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['Off', 'Theme', 'Neutral', 'Custom']);
    expect(screen.queryByLabelText('Panel border color')).toBeNull();
    await fireEvent.press(within(borders).getByRole('radio', { name: 'Custom' }));
    expect(screen.getByText('A thin line in the color you pick.')).toBeTruthy();
    const picker = screen.getByLabelText('Panel border color');
    const swatches = within(picker).getAllByRole('radio');
    expect(swatches.length).toBeGreaterThan(4);
    await fireEvent.changeText(screen.getByLabelText('Color, as #rrggbb'), '#fff');
    expect(screen.getByText('Write the color as # and six hex digits, like #3c3e3a.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Color, as #rrggbb'), '#3C3E3A');
    expect(screen.queryByText('Write the color as # and six hex digits, like #3c3e3a.')).toBeNull();
    expect(colors.panelEdge).toBe('#3c3e3a');
    await waitFor(() => expect(saved()).toMatchObject({ panelBorders: 'custom', panelBorderColor: '#3c3e3a' }));
  });

  it('custom color: a color written wrong is never kept or applied; a later change keeps the last good color', async () => {
    await appearance();
    const borders = screen.getByLabelText('Panel borders');
    await fireEvent.press(within(borders).getByRole('radio', { name: 'Custom' }));
    await fireEvent.changeText(screen.getByLabelText('Color, as #rrggbb'), '#3c3e3a');
    await fireEvent.changeText(screen.getByLabelText('Color, as #rrggbb'), '#3c3e3');
    expect(screen.getByText('Write the color as # and six hex digits, like #3c3e3a.')).toBeTruthy();
    expect(colors.panelEdge).toBe('#3c3e3a');
    await waitFor(() => expect(saved()).toMatchObject({ panelBorders: 'custom', panelBorderColor: '#3c3e3a' }));
    // Away from Custom the error goes; what is saved is the last color written right.
    await fireEvent.press(within(borders).getByRole('radio', { name: 'Neutral' }));
    await waitFor(() => expect(saved()).toMatchObject({ panelBorders: 'neutral', panelBorderColor: '#3c3e3a' }));
  });

  it('custom color: only wrong text written saves no color', async () => {
    await appearance();
    const borders = screen.getByLabelText('Panel borders');
    await fireEvent.press(within(borders).getByRole('radio', { name: 'Custom' }));
    await fireEvent.changeText(screen.getByLabelText('Color, as #rrggbb'), 'zzz');
    await fireEvent.press(within(borders).getByRole('radio', { name: 'Off' }));
    await waitFor(() => expect(saved()).toMatchObject({ panelBorders: 'off', panelBorderColor: null }));
  });

  it('custom color: an emptied field keeps the last color, as the desktop’s picker does, and says so', async () => {
    await appearance();
    const borders = screen.getByLabelText('Panel borders');
    await fireEvent.press(within(borders).getByRole('radio', { name: 'Custom' }));
    expect(screen.queryByText(/The field is empty/)).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Color, as #rrggbb'), '#3c3e3a');
    expect(screen.queryByText(/The field is empty/)).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Color, as #rrggbb'), '');
    expect(screen.getByText('The field is empty: the border keeps #3c3e3a.')).toBeTruthy();
    expect(screen.queryByText('Write the color as # and six hex digits, like #3c3e3a.')).toBeNull();
    expect(colors.panelEdge).toBe('#3c3e3a');
    await waitFor(() => expect(saved()).toMatchObject({ panelBorders: 'custom', panelBorderColor: '#3c3e3a' }));
  });

  it('Reset returns the size to 100 %', async () => {
    await appearance();
    expect(screen.queryByLabelText('Reset')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Smaller'));
    expect(screen.getByLabelText('Interface size: 90%')).toBeTruthy();
    expect(current.appearance.interfaceSize).toBe(90);
    await fireEvent.press(screen.getByLabelText('Reset'));
    expect(screen.getByLabelText('Interface size: 100%')).toBeTruthy();
    await waitFor(() => expect(saved()).toMatchObject({ interfaceSize: 100 }));
    expect(screen.queryByLabelText('Apply and reload')).toBeNull();
  });
});

describe('pages read from a machine’s Gentle Shell', () => {
  async function page(id: 'general' | 'agents' | 'models') {
    const env = await toolsFleet();
    stop = env.stop;
    const opened: unknown[] = [];
    await render(
      <FleetProvider fleet={env.fleet}>
        <SettingsPageScreen page={id} demo={false} onOpen={(route) => opened.push(route)} />
      </FleetProvider>,
    );
    await pump();
    return { env, opened };
  }

  it('General reads the connected machine’s Gentle Shell status, naming the machine', async () => {
    await page('general');
    expect(screen.getByText('Gentle Shell')).toBeTruthy();
    expect(screen.getByText('What Gentle Shell on Workstation reports for this session’s project.')).toBeTruthy();
    expect(screen.getByLabelText('Persona: gentleman')).toBeTruthy();
    expect(screen.getByText('Where agents run')).toBeTruthy();
  });

  it('Agents has Gentle AI from the machine, and still points at the session’s own controls', async () => {
    await page('agents');
    expect(screen.getByText('Gentle AI')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Send helpers to the background' })).toBeTruthy();
    expect(screen.getByText('Per session')).toBeTruthy();
  });

  it('Models shows profiles and sign-ins and opens Profiles and Providers on that machine', async () => {
    const { env, opened } = await page('models');
    expect(screen.getByLabelText('Active profile: balanced')).toBeTruthy();
    expect(screen.getByText(/Default model and effort/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Manage profiles' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Providers' }));
    const ws = env.fleet.store.machines.find((m) => m.name === 'Workstation')!.id;
    expect(opened).toEqual([
      { name: 'Profiles', machineId: ws },
      { name: 'Providers', machineId: ws },
    ]);
  });

  it('says what to do when no machine can be read', async () => {
    await render(
      <FleetProvider fleet={await emptyFleet()}>
        <SettingsPageScreen page="models" demo={false} />
      </FleetProvider>,
    );
    expect(screen.getByText('Connect a machine with a session to read its Gentle Shell configuration.')).toBeTruthy();
  });
});

describe('Remote access page', () => {
  it('is the machines page', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <SettingsPageScreen page="remote-access" demo={false} />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByText('Machines')).toBeTruthy();
    expect(screen.getByText('Add a machine')).toBeTruthy();
  });
});
