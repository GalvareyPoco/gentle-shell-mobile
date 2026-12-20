import { useCallback, useMemo, useState } from 'react';

import type { Side } from './Drawer';
import type { FilesTab } from './FilesSidebar';
import type { ShellLayout } from './layout';

/** What the right sidebar shows: a Files sidebar's section, or the docked Agents or Memory. */
export type RightPanel = FilesTab | 'agents' | 'memory';

/** The layout's store, as far as the side panels change it (state/layout.ts `LayoutStore`). */
export interface SidePanelsStore {
  setCompact(compact: boolean): void;
  setRight(right: boolean): void;
}

export interface SidePanelsInput {
  /** Where the sidebars go in this window (layout.ts `shellLayout`). */
  layout: Pick<ShellLayout, 'left' | 'right' | 'compact'>;
  /** The sidebars' saved choices: the left one expanded, the right one shown (where they dock). */
  prefs: { left: boolean; right: boolean };
  store: SidePanelsStore;
  /** Whether the shown tab's machine offers Engram; undefined with no shown machine. */
  engram?: boolean;
}

export interface SidePanels {
  /** The drawer open on a narrow window, or null. */
  drawer: Side | null;
  /** The machine the left sidebar was asked to open, while a left sidebar shows. */
  focused: string | null;
  /** The right sidebar's picked content (null: the Files sidebar's own choice). */
  panel: RightPanel | null;
  /** Whether the right sidebar shows: docked with a width, else its drawer open. */
  rightShown: boolean;
  /** The docked sidebars' widths while their handles are dragged (null at rest: the layout's). */
  live: Record<Side, number | null>;
  /** A docked sidebar's width while its handle is dragged (null: at rest). */
  onLive: Record<Side, (width: number | null) => void>;
  /** The drawer itself opens (its edge swipe, the chip on a phone). */
  openDrawer(side: Side): void;
  /** A sidebar asked to show: the docked one (the left one expanded from its rail), else its drawer. */
  show(side: Side): void;
  /** The title bar's Files button and the rail's toggle: the docked right sidebar shows or hides, else its drawer opens. */
  toggleRight(): void;
  /** A keyboard toggle: the docked side shows or hides (the left one compact), else its drawer opens or closes. */
  toggle(side: Side): void;
  /** The right sidebar's content picked, where it shows (the rail at its top, the Files sidebar's sections). */
  pick(panel: RightPanel | null): void;
  openRight(panel: RightPanel): void;
  /** The left sidebar shown, opened on a machine. */
  focusMachine(machineId: string): void;
  /** The drawer closes after something picked in it (the machine asked for stays while a docked left sidebar shows it). */
  closeDrawer(): void;
  /** The drawer closes and the machine asked for is forgotten (Back, Escape, the left drawer's own close). */
  closeAll(): void;
}

export function useSidePanels({ layout, prefs, store, engram }: SidePanelsInput): SidePanels {
  const [drawer, setDrawer] = useState<Side | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [rightPanel, setRightPanel] = useState<RightPanel | null>(null);
  const [liveLeft, setLiveLeft] = useState<number | null>(null);
  const [liveRight, setLiveRight] = useState<number | null>(null);
  const leftDocked = layout.left !== null;
  const rightDocked = layout.right !== null;

  // Adjusted while rendering (React re-renders at once): a drawer whose side docks closes, a
  // focused machine is forgotten once no left sidebar shows, and Memory falls back to Files without
  // Engram.
  if ((drawer === 'left' && leftDocked) || (drawer === 'right' && rightDocked)) setDrawer(null);
  const leftShown = leftDocked ? !layout.compact : drawer === 'left';
  if (focused !== null && !leftShown) setFocused(null);
  const memoryGone = rightPanel === 'memory' && engram === false;
  if (memoryGone) setRightPanel(null);

  const show = useCallback(
    (side: Side) => {
      if (side === 'left' && leftDocked) return store.setCompact(false);
      if (side === 'right' && rightDocked) return store.setRight(true);
      setDrawer(side);
    },
    [leftDocked, rightDocked, store],
  );
  const onLive = useMemo(() => ({ left: setLiveLeft, right: setLiveRight }), []);
  const closeDrawer = useCallback(() => setDrawer(null), []);
  const closeAll = useCallback(() => {
    setDrawer(null);
    setFocused(null);
  }, []);

  return {
    drawer,
    focused,
    panel: memoryGone ? null : rightPanel,
    rightShown: rightDocked ? layout.right! > 0 : drawer === 'right',
    live: { left: liveLeft, right: liveRight },
    onLive,
    openDrawer: setDrawer,
    show,
    toggleRight: () => {
      if (rightDocked) return store.setRight(!prefs.right);
      setDrawer('right');
    },
    toggle: (side) => {
      if (side === 'right' && rightDocked) return store.setRight(!prefs.right);
      if (side === 'left' && leftDocked) return store.setCompact(prefs.left);
      setDrawer(drawer === side ? null : side);
    },
    pick: setRightPanel,
    openRight: (panel) => {
      setRightPanel(panel);
      show('right');
    },
    focusMachine: (machineId) => {
      setFocused(machineId);
      show('left');
    },
    closeDrawer,
    closeAll,
  };
}
