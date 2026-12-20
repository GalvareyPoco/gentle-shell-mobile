import { act, renderHook } from '@testing-library/react-native';

import { useSidePanels, type SidePanelsInput } from '../sidePanels';

const NARROW = { left: null, right: null, compact: false };
const MEDIUM = { left: 280, right: null, compact: false };
const WIDE = { left: 280, right: 320, compact: false };

async function setup(initial: Partial<SidePanelsInput> = {}) {
  const store = { setCompact: jest.fn(), setRight: jest.fn() };
  const props: SidePanelsInput = { layout: NARROW, prefs: { left: true, right: true }, store, ...initial };
  const hook = await renderHook((p: SidePanelsInput) => useSidePanels(p), { initialProps: props });
  return { store, hook, rerender: (next: Partial<SidePanelsInput>) => hook.rerender({ ...props, ...next }), panels: () => hook.result.current };
}

describe('useSidePanels on a narrow window (drawers)', () => {
  it('opens a side as its drawer, toggles it from the keyboard and closes it', async () => {
    const { store, panels } = await setup();
    expect(panels().drawer).toBeNull();
    await act(() => panels().show('left'));
    expect(panels().drawer).toBe('left');
    await act(() => panels().toggle('left'));
    expect(panels().drawer).toBeNull();
    await act(() => panels().toggle('right'));
    expect(panels().drawer).toBe('right');
    expect(panels().rightShown).toBe(true);
    await act(() => panels().toggleRight());
    expect(panels().drawer).toBe('right');
    await act(() => panels().closeDrawer());
    expect(panels().drawer).toBeNull();
    expect(panels().rightShown).toBe(false);
    expect(store.setCompact).not.toHaveBeenCalled();
    expect(store.setRight).not.toHaveBeenCalled();
  });

  it('opens the left drawer on a machine, and forgets it once the drawer closes', async () => {
    const { panels } = await setup();
    await act(() => panels().focusMachine('box'));
    expect(panels().drawer).toBe('left');
    expect(panels().focused).toBe('box');
    await act(() => panels().closeDrawer());
    expect(panels().focused).toBeNull();
  });

  it('opens the right drawer on a panel', async () => {
    const { panels } = await setup();
    await act(() => panels().openRight('changes'));
    expect(panels().drawer).toBe('right');
    expect(panels().panel).toBe('changes');
  });

  it('closes a drawer whose side docks, and does not bring it back when the window narrows again', async () => {
    const { panels, rerender } = await setup();
    await act(() => panels().openDrawer('left'));
    await rerender({ layout: MEDIUM });
    expect(panels().drawer).toBeNull();
    await rerender({ layout: NARROW });
    expect(panels().drawer).toBeNull();
  });

  it('keeps the right drawer open where only the left side docks', async () => {
    const { panels, rerender } = await setup({ layout: MEDIUM });
    await act(() => panels().show('right'));
    expect(panels().drawer).toBe('right');
    await rerender({ layout: { ...MEDIUM } });
    expect(panels().drawer).toBe('right');
  });
});

describe('useSidePanels where the sides dock', () => {
  it('shows a docked side through the layout, not a drawer', async () => {
    const { store, panels } = await setup({ layout: WIDE });
    await act(() => panels().show('left'));
    await act(() => panels().show('right'));
    expect(store.setCompact).toHaveBeenCalledWith(false);
    expect(store.setRight).toHaveBeenCalledWith(true);
    expect(panels().drawer).toBeNull();
  });

  it('toggles the docked sides from their saved choices', async () => {
    const { store, panels } = await setup({ layout: WIDE, prefs: { left: true, right: false } });
    await act(() => panels().toggleRight());
    expect(store.setRight).toHaveBeenLastCalledWith(true);
    await act(() => panels().toggle('right'));
    expect(store.setRight).toHaveBeenLastCalledWith(true);
    await act(() => panels().toggle('left'));
    // Expanded → compact.
    expect(store.setCompact).toHaveBeenLastCalledWith(true);
    expect(panels().drawer).toBeNull();
  });

  it('tells whether the docked right sidebar shows by its width', async () => {
    expect((await setup({ layout: WIDE })).panels().rightShown).toBe(true);
    expect((await setup({ layout: { ...WIDE, right: 0 } })).panels().rightShown).toBe(false);
  });

  it('keeps the machine asked for while the docked left sidebar shows, after a pick closes a drawer', async () => {
    const { store, panels } = await setup({ layout: MEDIUM });
    await act(() => panels().focusMachine('box'));
    expect(store.setCompact).toHaveBeenCalledWith(false);
    expect(panels().focused).toBe('box');
    await act(() => panels().closeDrawer());
    expect(panels().focused).toBe('box');
    await act(() => panels().closeAll());
    expect(panels().focused).toBeNull();
  });

  it('forgets the machine asked for once the docked left sidebar is the compact rail', async () => {
    const { panels, rerender } = await setup({ layout: MEDIUM });
    await act(() => panels().focusMachine('box'));
    await rerender({ layout: { ...MEDIUM, compact: true } });
    expect(panels().focused).toBeNull();
  });

  it('holds a dragged width until the handle rests', async () => {
    const { panels } = await setup({ layout: WIDE });
    expect(panels().live).toEqual({ left: null, right: null });
    await act(() => panels().onLive.left(333));
    await act(() => panels().onLive.right(250));
    expect(panels().live).toEqual({ left: 333, right: 250 });
    await act(() => panels().onLive.left(null));
    expect(panels().live.left).toBeNull();
  });
});

describe('useSidePanels: the right sidebar’s content', () => {
  it('keeps a picked panel', async () => {
    const { panels } = await setup({ engram: true });
    await act(() => panels().pick('memory'));
    expect(panels().panel).toBe('memory');
    await act(() => panels().pick(null));
    expect(panels().panel).toBeNull();
  });

  it('falls back to Files from Memory on a machine without Engram, and stays there', async () => {
    const { panels, rerender } = await setup({ engram: true });
    await act(() => panels().pick('memory'));
    await rerender({ engram: false });
    expect(panels().panel).toBeNull();
    await rerender({ engram: true });
    expect(panels().panel).toBeNull();
  });

  it('keeps Memory while no machine is shown', async () => {
    const { panels, rerender } = await setup({ engram: true });
    await act(() => panels().pick('memory'));
    await rerender({ engram: undefined });
    expect(panels().panel).toBe('memory');
  });
});
