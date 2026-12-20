import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { colors, motion, springCurve } from '../theme';
import { Scrim } from '../ui/Scrim';
import { themed, useTheme } from '../theme/store';

export type Side = 'left' | 'right';

const SWIPE = 40;

/**
 * What a horizontal drag means: `open` for a closed drawer dragged in from its edge, `close` for an
 * open one dragged back toward it, nothing for a short or mostly vertical drag.
 */
export function swipeDecision(side: Side, open: boolean, dx: number, dy: number): 'open' | 'close' | null {
  if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  const inward = side === 'left' ? dx > 0 : dx < 0;
  if (!open && inward) return 'open';
  if (open && !inward) return 'close';
  return null;
}

export function barSwipe(dx: number, dy: number, rightEnabled: boolean): Side | null {
  if (swipeDecision('left', false, dx, dy) === 'open') return 'left';
  if (rightEnabled && swipeDecision('right', false, dx, dy) === 'open') return 'right';
  return null;
}

export interface DrawerProps {
  side: Side;
  open: boolean;
  onOpen(): void;
  onClose(): void;
  label: string;
  top: number;
  enabled?: boolean;
  children: ReactNode;
}

export function Drawer({ side, open, onOpen, onClose, label, top, enabled = true, children }: DrawerProps) {
  useTheme();
  const { width } = useWindowDimensions();
  const panel = Math.min(Math.round(width * 0.86), 360);
  const edge = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderRelease: (_, g) => {
          if (swipeDecision(side, false, g.dx, g.dy) === 'open') onOpen();
        },
      }),
    [side, onOpen],
  );
  const back = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderRelease: (_, g) => {
          if (swipeDecision(side, true, g.dx, g.dy) === 'close') onClose();
        },
      }),
    [side, onClose],
  );
  return (
    <>
      {!open && enabled ? (
        <View testID={`drawer-edge-${side}`} {...edge.panHandlers} style={[styles.edge, { top }, side === 'left' ? { left: 0 } : { right: 0 }]} />
      ) : null}
      {open ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          <Scrim testID={`drawer-scrim-${side}`} onPress={onClose} />
          <Panel side={side} width={panel}>
            <View accessibilityLabel={label} style={styles.fill} {...back.panHandlers}>
              {children}
            </View>
          </Panel>
        </View>
      ) : null}
    </>
  );
}

function Panel({ side, width, children }: { side: Side; width: number; children: ReactNode }) {
  useTheme();
  const reduced = useReducedMotion();
  const [still] = useState(reduced);
  const t = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) t.value = withTiming(1, { duration: motion.popIn.duration, easing: Easing.linear });
  }, [still, t]);
  const from = side === 'left' ? -width : width;
  const animated = useAnimatedStyle(() => {
    const s = springCurve(t.value);
    return { transform: [{ translateX: (1 - s) * from }] };
  });
  return (
    <Animated.View style={[styles.panel, { width }, side === 'left' ? styles.left : styles.right, still ? null : animated]}>{children}</Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  edge: { position: 'absolute', bottom: 0, width: 12 },
  fill: { flex: 1 },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    // Opaque over the conversation at any glass: the desktop's sidebars sit beside content, not over it.
    backgroundColor: colors.ground,
    borderColor: colors.panelEdge,
  },
  left: { left: 0, borderRightWidth: 1 },
  right: { right: 0, borderLeftWidth: 1 },
}));
