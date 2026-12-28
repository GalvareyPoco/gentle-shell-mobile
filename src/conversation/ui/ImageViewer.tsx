import { useContext, useRef, useState } from 'react';
import { Animated, Easing, Image, Modal, Pressable, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useT } from '../../i18n';
import { colors, motion } from '../../theme';
import { Ico } from '../../ui/Lucide';
import { useBackClose } from '../../ui/useBackClose';
import { useHidesChat } from './hooks';
import { clampPan, doubleTap, DOUBLE_TAP_MS, IDENTITY, pan, pinch, spreadOf, stepZoom, TAP_SLOP, type Box, type Point, type Spread, type Zoom } from './zoom';
import { themed, useTheme } from '../../theme/store';

export interface ImageViewerProps {
  uri: string;
  label: string;
  onClose(): void;
}

type Touch = { pageX: number; pageY: number };

interface Gesture {
  start: Zoom;
  origin: Touch;
  pinch: Spread | null;
  moved: boolean;
  at: number;
}

const TAP_MS = 250;

function timeOf(event: GestureResponderEvent): number {
  const stamp = event.nativeEvent.timestamp;
  return typeof stamp === 'number' && Number.isFinite(stamp) ? stamp : Date.now();
}

export function ImageViewer({ uri, label, onClose }: ImageViewerProps) {
  useTheme();
  const t = useT();
  const top = useContext(SafeAreaInsetsContext)?.top ?? 0;
  const reduced = useReducedMotion();
  useBackClose(onClose);
  useHidesChat();

  const box = useRef<Box>({ width: 0, height: 0 });
  const center = useRef<Point>({ x: 0, y: 0 });
  const zoom = useRef<Zoom>(IDENTITY);
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);
  const [scale] = useState(() => new Animated.Value(1));
  const [shiftX] = useState(() => new Animated.Value(0));
  const [shiftY] = useState(() => new Animated.Value(0));
  const [percent, setPercent] = useState(100);

  const show = (next: Zoom, animate = false) => {
    zoom.current = next;
    if (animate && !reduced) {
      const timing = (value: Animated.Value, to: number) => Animated.timing(value, { toValue: to, duration: motion.focusPulse.duration / 2, easing: Easing.out(Easing.cubic), useNativeDriver: true });
      Animated.parallel([timing(scale, next.scale), timing(shiftX, next.x), timing(shiftY, next.y)]).start();
    } else {
      scale.setValue(next.scale);
      shiftX.setValue(next.x);
      shiftY.setValue(next.y);
    }
  };
  const settle = () => setPercent(Math.round(zoom.current.scale * 100));

  const onLayout = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    box.current = { width, height };
    center.current = { x: x + width / 2, y: y + height / 2 };
    show(clampPan(zoom.current, box.current));
  };

  const touchesOf = (event: GestureResponderEvent): Touch[] => [...(event.nativeEvent.touches ?? [])];

  const begin = (event: GestureResponderEvent) => {
    const [first] = touchesOf(event);
    const origin = first ?? { pageX: event.nativeEvent.pageX, pageY: event.nativeEvent.pageY };
    gesture.current = { start: zoom.current, origin, pinch: null, moved: false, at: timeOf(event) };
  };

  const move = (event: GestureResponderEvent) => {
    const g = gesture.current;
    if (!g) return;
    const touches = touchesOf(event);
    if (touches.length >= 2) {
      const now = spreadOf(touches[0], touches[1], center.current);
      if (!g.pinch) {
        g.pinch = now;
        g.start = zoom.current;
        g.moved = true;
        return;
      }
      show(pinch(g.start, g.pinch, now, box.current));
      return;
    }
    const [one] = touches;
    if (!one) return;
    if (g.pinch) {
      g.pinch = null;
      g.start = zoom.current;
      g.origin = one;
      return;
    }
    const dx = one.pageX - g.origin.pageX;
    const dy = one.pageY - g.origin.pageY;
    if (Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP) g.moved = true;
    if (g.moved) show(pan(g.start, { dx, dy }, box.current));
  };

  const end = (event: GestureResponderEvent) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const at = timeOf(event);
    if (!g.moved && at - g.at <= TAP_MS) {
      const x = g.origin.pageX;
      const y = g.origin.pageY;
      const last = lastTap.current;
      if (last && at - last.at <= DOUBLE_TAP_MS && Math.abs(x - last.x) <= TAP_SLOP * 3 && Math.abs(y - last.y) <= TAP_SLOP * 3) {
        lastTap.current = null;
        show(doubleTap(zoom.current, { x: x - center.current.x, y: y - center.current.y }, box.current), true);
      } else lastTap.current = { at, x, y };
    } else lastTap.current = null;
    settle();
  };

  const onAction = (name: string) => {
    if (name !== 'increment' && name !== 'decrement') return;
    show(stepZoom(zoom.current, name === 'increment' ? 1 : -1, box.current));
    settle();
  };

  return (
    <Modal visible transparent={false} animationType={reduced ? 'none' : 'fade'} statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View testID="image-viewer" accessibilityViewIsModal style={styles.screen}>
        <View
          testID="image-viewer-zoom"
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ text: t('native.image_viewer.zoom', { percent }) }}
          accessibilityActions={[
            { name: 'increment', label: t('native.image_viewer.zoom_in') },
            { name: 'decrement', label: t('native.image_viewer.zoom_out') },
          ]}
          onAccessibilityAction={(event) => onAction(event.nativeEvent.actionName)}
          onLayout={onLayout}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={begin}
          onResponderMove={move}
          onResponderRelease={end}
          onResponderTerminate={end}
          style={styles.surface}
        >
          <Animated.View style={[styles.fill, { transform: [{ translateX: shiftX }, { translateY: shiftY }, { scale }] }]}>
            <Image source={{ uri }} resizeMode="contain" style={styles.fill} />
          </Animated.View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('native.image_viewer.close')}
          onPress={onClose}
          hitSlop={12}
          style={({ pressed }) => [styles.close, { top: top + 12 }, pressed && styles.pressed]}
        >
          <Ico name="x" color={colors.fg} size={18} />
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.window },
  surface: { flex: 1, overflow: 'hidden' },
  fill: { flex: 1, width: '100%', height: '100%' },
  close: {
    position: 'absolute',
    right: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.popover,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  pressed: { backgroundColor: colors.surfaceHover },
}));
