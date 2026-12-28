import { useCallback, useMemo, useState } from 'react';

import type { Side } from './Drawer';
import type { FilesTab } from './FilesSidebar';
import type { ShellLayout } from './layout';

export type RightPanel = FilesTab | 'agents' | 'memory';

export interface SidePanelsStore {
  setCompact(compact: boolean): void;
  setRight(right: boolean): void;
}

export interface SidePanelsInput {
  layout: Pick<ShellLayout, 'left' | 'right' | 'compact'>;
  prefs: { left: boolean; right: boolean };
  store: SidePanelsStore;
  engram?: boolean;
}

export interface SidePanels {
  drawer: Side | null;
  focused: string | null;
  panel: RightPanel | null;
  rightShown: boolean;
  live: Record<Side, number | null>;
  onLive: Record<Side, (width: number | null) => void>;
  openDrawer(side: Side): void;
  show(side: Side): void;
  toggleRight(): void;
  toggle(side: Side): void;
  pick(panel: RightPanel | null): void;
  openRight(panel: RightPanel): void;
  focusMachine(machineId: string): void;
  closeDrawer(): void;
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
