import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { applyAppearance, DEFAULT_APPEARANCE } from '../../theme/appearance';
import { alpha, colors } from '../../theme/colors';
import { TabStrip, type StripTab } from '../TabStrip';

// The close X must sit inside its tab.
describe('a tab’s body and its close X', () => {
  const LONG = 'híbrido: análisis del handoff entre el escritorio y el teléfono, con todos sus detalles';
  const tabs: StripTab[] = [
    { key: 'm/a', title: 'Quiet one', mark: 'idle' },
    { key: 'm/b', title: LONG, mark: 'working' },
  ];
  const flat = (node: { props: { style?: unknown } }) => (StyleSheet.flatten(node.props.style as object) ?? {}) as Record<string, unknown>;
  const closeOf = (title: string) => screen.getByLabelText(`Close tab "${title}"`);
  async function mount() {
    const onShow = jest.fn();
    const onClose = jest.fn();
    const onMenu = jest.fn();
    const onNew = jest.fn();
    await render(<TabStrip tabs={tabs} active="m/a" onShow={onShow} onClose={onClose} onMenu={onMenu} onNew={onNew} />);
    return { onShow, onClose, onMenu, onNew };
  }

  it('draws every tab, shown or not, as one visible body holding its mark, title and X', async () => {
    await mount();
    for (const tab of tabs) {
      const body = screen.getByTestId(`tab-body-${tab.key}`);
      const open = within(body).getByTestId(`session-tab-${tab.key}`);
      expect(within(body).getByTestId(`tab-mark-${tab.key}`)).toBeTruthy();
      expect(within(open).getByText(tab.title)).toBeTruthy();
      const close = within(body).getByLabelText(`Close tab "${tab.title}"`);
      expect(close.props.accessibilityRole).toBe('button');
      // The X is its own action, not nested in the tab's open action.
      expect(within(open).queryByLabelText(`Close tab "${tab.title}"`)).toBeNull();
      const style = flat(body);
      expect(style.backgroundColor).toEqual(expect.any(String));
      expect(style.backgroundColor).not.toBe('transparent');
      expect(style.borderWidth).toBe(1);
      expect(style.borderColor).not.toBe('transparent');
    }
    // The shown tab stands out from the others.
    expect(flat(screen.getByTestId('tab-body-m/a')).backgroundColor).not.toBe(flat(screen.getByTestId('tab-body-m/b')).backgroundColor);
  });

  it('the X sits at the body’s right edge with a 44×44 hit that stays inside its tab', async () => {
    await mount();
    for (const tab of tabs) {
      const body = screen.getByTestId(`tab-body-${tab.key}`);
      const kids = (body.children as { props: Record<string, unknown> }[]).filter((c) => typeof c === 'object');
      expect(kids[kids.length - 1].props.accessibilityLabel).toBe(`Close tab "${tab.title}"`);
      const close = closeOf(tab.title);
      const style = flat(close);
      const slop = (close.props.hitSlop ?? {}) as { top?: number; bottom?: number; left?: number; right?: number };
      expect(typeof style.width).toBe('number');
      expect(typeof style.height).toBe('number');
      // No sideways slop: the hit never reaches the neighbour or the title.
      expect(slop.left ?? 0).toBe(0);
      expect(slop.right ?? 0).toBe(0);
      expect((style.width as number) + (slop.left ?? 0) + (slop.right ?? 0)).toBeGreaterThanOrEqual(44);
      expect((style.height as number) + (slop.top ?? 0) + (slop.bottom ?? 0)).toBeGreaterThanOrEqual(44);
      expect(style.flexShrink).toBe(0);
    }
  });

  it('the X closes exactly its tab, and the title opens it', async () => {
    const { onShow, onClose } = await mount();
    await fireEvent.press(closeOf(LONG));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith('m/b');
    expect(onShow).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText(LONG));
    expect(onShow).toHaveBeenCalledTimes(1);
    expect(onShow).toHaveBeenCalledWith('m/b');
    expect(onClose).toHaveBeenCalledTimes(1);
    await fireEvent.press(closeOf('Quiet one'));
    expect(onClose).toHaveBeenLastCalledWith('m/a');
  });

  it('a long title ends in … before the X instead of pushing it out', async () => {
    await mount();
    const body = flat(screen.getByTestId('tab-body-m/b'));
    expect(body.maxWidth).toBe(200);
    const open = flat(screen.getByTestId('session-tab-m/b'));
    expect(open.flexShrink).toBe(1);
    expect(open.minWidth).toBe(0);
    const title = screen.getByText(LONG);
    expect(title.props.numberOfLines).toBe(1);
    expect(title.props.ellipsizeMode ?? 'tail').toBe('tail');
    expect(flat(title).flexShrink).toBe(1);
    expect(flat(closeOf(LONG)).flexShrink).toBe(0);
  });

  it('the strip scrolls sideways and the + stays outside it', async () => {
    const { onNew } = await mount();
    const list = screen.getByLabelText('Open tabs');
    expect(list.props.horizontal).toBe(true);
    const plus = screen.getByLabelText('New tab');
    expect(within(list).queryByLabelText('New tab')).toBeNull();
    await fireEvent.press(plus);
    expect(onNew).toHaveBeenCalledTimes(1);
  });
});

// The tab bodies follow a theme changed with the app open.
describe('the tab strip under a new theme', () => {
  afterEach(() => applyAppearance(DEFAULT_APPEARANCE));
  const flat = (node: { props: { style?: unknown } }) => (StyleSheet.flatten(node.props.style as object) ?? {}) as Record<string, unknown>;

  it('redraws its bodies, titles and the + in the new theme’s colors at once', async () => {
    const tabs: StripTab[] = [
      { key: 'm/a', title: 'Quiet one', mark: 'idle' },
      { key: 'm/b', title: 'Shown one', mark: 'idle' },
    ];
    await render(<TabStrip tabs={tabs} active="m/b" onShow={() => undefined} onClose={() => undefined} onMenu={() => undefined} onNew={() => undefined} />);
    for (const theme of ['Studio Light', 'Koi Pond', 'Gentleman-Cute']) {
      await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, theme }));
      const rest = flat(screen.getByTestId('tab-body-m/a'));
      expect(rest.backgroundColor).toBe(alpha(colors.surfaceHover, 0.6));
      expect(rest.borderColor).toBe(alpha(colors.border, 0.6));
      const shown = flat(screen.getByTestId('tab-body-m/b'));
      expect(shown.backgroundColor).toBe(colors.popover);
      expect(shown.borderColor).toBe(colors.border);
      expect(flat(screen.getByText('Quiet one')).color).toBe(colors.muted);
      expect(flat(screen.getByText('Shown one')).color).toBe(colors.fg);
    }
  });
});
