import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MemoryStorage } from '../../machines/store';
import { fakeBack } from '../../testing/shell/testBack';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { applyAppearance, DEFAULT_APPEARANCE } from '../../theme/appearance';
import { TerminalThumbnails } from '../FloatingTerminal';
import { TabStrip } from '../TabStrip';
import { TopBar } from '../TopBar';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SYSTEM_TEXT = 2;
const TALLEST_LINE = 1.33;
const nothing = (): void => undefined;

type Node = { props: Record<string, unknown>; parent: Node | null };
const styleOf = ({ props: { style } }: Node) => StyleSheet.flatten((typeof style === 'function' ? style({ pressed: false }) : style) as object) as Record<string, number> | undefined;

function roomOf(text: Node): number {
  let box = text.parent;
  while (box && styleOf(box)?.height === undefined) box = box.parent;
  const { height, borderWidth = 0 } = styleOf(box!)!;
  return height - 2 * borderWidth;
}

function lineAt(text: Node, systemText: number): number {
  const { fontSize, lineHeight = fontSize * TALLEST_LINE } = styleOf(text)!;
  return lineHeight * Math.min(systemText, (text.props.maxFontSizeMultiplier as number | undefined) || Infinity);
}

const cut = (texts: unknown[]) =>
  (texts as Node[]).flatMap((text) => {
    const [line, room] = [lineAt(text, SYSTEM_TEXT), roomOf(text)];
    return line > room ? [`${String(text.props.children ?? text.props.placeholder ?? text.props.accessibilityLabel)}: ${line} in ${room}`] : [];
  });

const shrunk = (texts: unknown[]) => (texts as Node[]).filter(({ props }) => ((props.maxFontSizeMultiplier as number | undefined) ?? 1) < 1);

const areWhole = (...texts: unknown[]) => {
  expect(cut(texts)).toEqual([]);
  expect(shrunk(texts)).toEqual([]);
};

const press = async (target: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(target);
  await pump();
};

const bar = (docked: boolean) => (
  <TopBar
    top={0}
    docked={docked}
    center={{ tells: { group: 'needs', count: 12, moves: 'beats' }, shown: false, onScreen: true, onShow: nothing }}
    name={null}
    elsewhere={null}
    unread={7}
    pages={3}
    onPages={nothing}
    files
    host={{ tip: 'box' }}
    onHost={nothing}
    onChip={nothing}
    onFiles={nothing}
    onNotices={nothing}
    onPalette={nothing}
    onMenu={nothing}
  />
);

let back: ReturnType<typeof fakeBack>;
let stop = nothing;
beforeEach(() => {
  back = fakeBack();
});
afterEach(async () => {
  await act(async () => stop());
  stop = nothing;
  back.restore();
  await act(async () => applyAppearance(DEFAULT_APPEARANCE));
  await restoreWindow();
});

it('the largest text of the system leaves the Host badge of the thin bar whole', async () => {
  await render(bar(true));
  areWhole(screen.getByText('Host'));
});

describe.each([100, 150])('the largest text of the system, with the app’s at %d%%, is whole', (interfaceSize) => {
  beforeEach(() => applyAppearance({ ...DEFAULT_APPEARANCE, interfaceSize }));

  it.each([
    ['the title bar', false, 44],
    ['the thin bar of the docked layout', true, 36],
  ])('in %s, as tall as ever', async (_what, docked, height) => {
    await render(bar(docked));
    areWhole(...['Workspaces and bots', '12', '7', '3'].map((text) => screen.getByText(text)));
    expect(styleOf(screen.getByTestId('title-bar') as never)!.minHeight).toBe(height);
    expect(styleOf(screen.getByTestId('workspace-chip') as never)!.height).toBe(28);
  });

  it('in the tab strip', async () => {
    await render(<TabStrip tabs={[{ key: 'a', title: 'Quiet one', mark: 'idle' }]} active="a" onShow={nothing} onClose={nothing} onMenu={nothing} onNew={nothing} />);
    areWhole(screen.getByText('Quiet one'));
    expect(lineAt(screen.getByText('❀') as never, SYSTEM_TEXT)).toBe(14);
  });

  it('in the minimised terminals', async () => {
    await render(<TerminalThumbnails shells={[{ id: 1, machineId: 'm', terminal: null, title: 'zsh' }]} onShow={nothing} />);
    areWhole(screen.getByText('zsh'));
  });

  describe('in a wide window', () => {
    beforeEach(async () => {
      await setWindow(1200);
      const env = await toolsFleet();
      stop = env.stop;
      const tabs = await TabStore.load(new MemoryStorage());
      tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
      await mountShell(env.fleet, tabs);
      await pump();
    });

    it('in the sidebars', async () => {
      const left = within(screen.getByTestId('docked-left'));
      await press(within(screen.getByTestId('activity-rail')).getByLabelText('Git'));
      const tab = within(screen.getByTestId('docked-right')).getByRole('tab', { name: 'Changes, 3' });
      areWhole(...['Agent', 'Terminal'].map((tile) => left.getByText(tile)), left.getByPlaceholderText('Search tabs'), within(tab).getByText('Changes'), within(tab).getByText('3'));
    });

    it('in the search of Files', async () => {
      await press(within(screen.getByTestId('activity-rail')).getByLabelText('Files'));
      areWhole(within(screen.getByTestId('docked-right')).getByPlaceholderText('Search files'));
    });

    it('in the name a workspace is given in the palette', async () => {
      await press(screen.getByLabelText('Search'));
      const palette = within(screen.getByTestId('palette-panel'));
      await press(palette.getByRole('tab', { name: 'Workspaces' }));
      await press(palette.getAllByRole('button', { name: 'Rename' })[0]);
      areWhole(palette.getByLabelText('Workspace name'));
    });

    it('in the rail of sessions', async () => {
      await press(screen.getByLabelText('Compact workspace sidebar'));
      areWhole(...within(screen.getByTestId('compact-sidebar')).getAllByText(/^\w+$/));
    });

    it('in the palette', async () => {
      await press(screen.getByLabelText('Search'));
      const palette = within(screen.getByTestId('palette-panel'));
      areWhole(palette.getByText('All'), ...palette.getAllByTestId('palette-row').flatMap((row) => within(row).getAllByText(/./)));
    });
  });
});
