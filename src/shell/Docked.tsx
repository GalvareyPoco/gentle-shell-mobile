import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent, type GestureResponderEvent } from 'react-native';

import { useT } from '../i18n';
import { colors } from '../theme';
import { themed, useTheme } from '../theme/store';
import { useCovered } from '../ui/covers';
import { dragSidebarWidth, SIDEBAR_DEFAULT_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, stepSidebarWidth } from './layout';
import type { Side } from './Drawer';

const DOUBLE_TAP = 300;
const TAP_SLOP = 6;
const HANDLE = 24;

export interface DockedProps {
  side: Side;
  width: number;
  label: string;
  children: ReactNode;
}

export const ROW_GAP = 6;

export function Docked({ side, width, label, children }: DockedProps) {
  useTheme();
  return (
    <View testID={`docked-${side}`} style={[styles.card, { width }]}>
      <View accessibilityLabel={label} style={styles.fill}>
        {children}
      </View>
    </View>
  );
}

export interface ResizeHandleProps {
  side: Side;
  width: number;
  edge: number;
  label: string;
  resize: { window: number; room: number; onWidth(width: number): void };
  onLive(width: number | null): void;
  covered?: boolean;
}

export function ResizeHandle(props: ResizeHandleProps) {
  const covered = useCovered();
  if (covered || props.covered) return null;
  return <Handle {...props} />;
}

function Handle({ side, width, edge, label, resize, onLive }: ResizeHandleProps) {
  useTheme();
  const t = useT();
  const drag = useRef<{ x: number; width: number; moved: boolean; last: number | null } | null>(null);
  const lastTap = useRef(0);
  const [active, setActive] = useState(false);
  // The left sidebar's outer edge is the window's left, so rightward widens it; the right one's the window's right, so leftward does.
  const fit = (pointer: number) => Math.max(SIDEBAR_MIN_WIDTH, Math.min(dragSidebarWidth(pointer, resize.window), resize.room));
  const commit = (next: number) => {
    onLive(null);
    resize.onWidth(next);
  };
  const grant = (e: GestureResponderEvent) => {
    drag.current = { x: e.nativeEvent.pageX, width, moved: false, last: null };
    setActive(true);
  };
  const move = (e: GestureResponderEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.nativeEvent.pageX - d.x;
    if (!d.moved && Math.abs(dx) < TAP_SLOP) return;
    d.moved = true;
    d.last = fit(side === 'left' ? d.width + dx : d.width - dx);
    onLive(d.last);
  };
  const release = () => {
    const d = drag.current;
    drag.current = null;
    setActive(false);
    if (!d) return;
    if (d.moved) {
      lastTap.current = 0;
      if (d.last != null) commit(d.last);
      return;
    }
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP) {
      lastTap.current = 0;
      // The default itself is kept; the layout fits it to the room it has now (layout.ts), so a wider window shows it whole.
      commit(SIDEBAR_DEFAULT_WIDTH);
    } else lastTap.current = now;
  };
  const action = (e: AccessibilityActionEvent) => {
    const name = e.nativeEvent.actionName;
    if (name === 'increment' || name === 'decrement') commit(Math.min(stepSidebarWidth(width, name === 'increment' ? 1 : -1, resize.window), Math.max(SIDEBAR_MIN_WIDTH, resize.room)));
  };
  const offset = edge + width + ROW_GAP / 2 - HANDLE / 2;
  return (
    <View
      testID={`resize-${side}`}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityHint={t('native.shell.resize_hint')}
      accessibilityValue={{ min: SIDEBAR_MIN_WIDTH, max: SIDEBAR_MAX_WIDTH, now: Math.round(width) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={action}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={release}
      onResponderTerminate={release}
      style={[styles.handle, side === 'left' ? { left: offset } : { right: offset }]}
    >
      <View style={[styles.pill, active && styles.pillActive]} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  card: {
    borderRadius: 12,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.panelEdge,
    overflow: 'hidden',
  },
  // In the row (so Android routes touches on both halves), centered on the panel's inner edge; the row's last child, so above the cards beside it, and no z-index, so under what is drawn after the row.
  handle: { position: 'absolute', top: 0, bottom: 0, width: HANDLE, alignItems: 'center', justifyContent: 'center' },
  pill: { width: 2, height: 40, borderRadius: 1, backgroundColor: colors.petal, opacity: 0.35 },
  pillActive: { opacity: 1 },
}));
