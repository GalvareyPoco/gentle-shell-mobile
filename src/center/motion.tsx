import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

const EASE = Easing.bezier(0.22, 1, 0.36, 1);
const ENTER = { duration: 260, first: 40, each: 20 };
const UNFOLD_MS = 340;
const FOLD_MS = 220;
const SEEN = 0.4;

export type Way = 'rises' | 'falls' | 'next' | 'back';

const FROM: Record<Way, { x: number; y: number }> = {
  rises: { x: 0, y: 14 },
  falls: { x: 0, y: -10 },
  next: { x: 22, y: 0 },
  back: { x: -22, y: 0 },
};

export interface EnterProps {
  way: Way | null;
  order: number;
  fixed?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export function Enter({ way, order, fixed = false, style, children }: EnterProps) {
  const reduced = useReducedMotion();
  const [still] = useState(reduced || !way);
  const part = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) part.value = withDelay(ENTER.first + ENTER.each * order, withTiming(1, { duration: ENTER.duration, easing: EASE }));
  }, [still, part, order]);
  const { x, y } = FROM[way ?? 'rises'];
  const animated = useAnimatedStyle(() => {
    const left = 1 - part.value;
    if (fixed) return { opacity: 1 - (1 - SEEN) * left };
    return { opacity: part.value, transform: [{ translateX: x * left }, { translateY: y * left }] };
  });
  if (still) return <View style={style}>{children}</View>;
  return (
    <Animated.View testID="center-enter" style={[style, animated]}>
      {children}
    </Animated.View>
  );
}

export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [kept, setKept] = useState(open);
  if (open && !kept) setKept(true);
  const part = useSharedValue(open ? 1 : 0);
  const tall = useSharedValue(0);
  useEffect(() => {
    const to = open ? 1 : 0;
    part.value = reduced ? to : withTiming(to, { duration: open ? UNFOLD_MS : FOLD_MS, easing: EASE });
    if (open) return;
    const gone = setTimeout(() => setKept(false), FOLD_MS);
    return () => clearTimeout(gone);
  }, [open, reduced, part]);
  const animated = useAnimatedStyle(() => ({ height: tall.value * part.value, opacity: part.value }));
  if (reduced) return open ? <View>{children}</View> : null;
  if (!open && !kept) return null;
  return (
    <Animated.View style={[styles.fold, animated]}>
      <View
        style={styles.inner}
        onLayout={(event) => {
          tall.value = event.nativeEvent.layout.height;
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fold: { overflow: 'hidden' },
  inner: { position: 'absolute', left: 0, right: 0, top: 0 },
});
