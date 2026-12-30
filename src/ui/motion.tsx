import { useEffect, useState, type ReactNode } from 'react';
import { View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { colors, motion } from '../theme';
import { useTheme } from '../theme/store';

const SETTLE_MS = 220;

export function Appear({ children, style, enabled = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; enabled?: boolean }) {
  useTheme();
  const reduced = useReducedMotion();
  const [still] = useState(() => reduced || !enabled);
  const t = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) t.value = withTiming(1, { duration: motion.appear.duration, easing: motion.appear.easing });
  }, [still, t]);
  const animated = useAnimatedStyle(() => ({
    opacity: t.value,
    transform: [{ translateY: (1 - t.value) * motion.appear.rise }],
  }));
  return <Animated.View style={[style, still ? null : animated]}>{children}</Animated.View>;
}

export function usePulse(on: boolean): SharedValue<number> {
  const o = useSharedValue<number>(motion.pulse.max);
  useEffect(() => {
    if (!on) {
      o.value = withTiming(motion.pulse.max, { duration: SETTLE_MS });
      return;
    }
    o.value = withRepeat(
      withTiming(motion.pulse.min, { duration: motion.pulse.period / 2, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(o);
  }, [on, o]);
  return o;
}

export function PulseDot({ color, size = 8, label }: { color: string; size?: number; label?: string }) {
  useTheme();
  const reduced = useReducedMotion();
  const o = usePulse(!reduced);
  const animated = useAnimatedStyle(() => ({ opacity: o.value }));
  const dot = { width: size, height: size, borderRadius: size / 2, backgroundColor: color };
  return (
    <Animated.View
      accessible={!!label}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      style={[dot, reduced ? null : animated]}
    />
  );
}

export function Spinner({ color, size = 14 }: { color: string; size?: number }) {
  useTheme();
  const reduced = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    turn.value = withRepeat(withTiming(1, { duration: motion.spinner.period, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(turn);
  }, [reduced, turn]);
  const animated = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }));
  const ring = {
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth: 2,
    borderColor: color,
    borderTopColor: 'transparent',
    opacity: reduced ? 0.6 : 1,
  };
  return <Animated.View style={[ring, reduced ? null : animated]} />;
}

export function ShimmerText({
  children,
  active,
  style,
  color = colors.muted,
  highlight = colors.fg,
}: {
  children: ReactNode;
  active: boolean;
  style?: StyleProp<TextStyle>;
  color?: string;
  highlight?: string;
}) {
  useTheme();
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  const moving = active && !reduced;
  useEffect(() => {
    if (!moving) return;
    t.value = withRepeat(withTiming(1, { duration: motion.shimmer.period / 2, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => {
      cancelAnimation(t);
      t.value = 0;
    };
  }, [moving, t]);
  const from = useSharedValue(color);
  const to = useSharedValue(highlight);
  from.value = color;
  to.value = highlight;
  const animated = useAnimatedStyle(() => ({ color: interpolateColor(t.value, [0, 1], [from.value, to.value]) }));
  return <Animated.Text style={[style, { color }, moving ? animated : null]}>{children}</Animated.Text>;
}

export function Rise({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  useTheme();
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) t.value = withTiming(1, { duration: motion.sheetRise.duration, easing: motion.sheetRise.easing });
  }, [reduced, t]);
  const animated = useAnimatedStyle(() => ({
    opacity: Math.min(1, t.value * 2),
    transform: [{ translateY: (1 - t.value) * motion.sheetRise.rise }],
  }));
  if (reduced) return <View style={style}>{children}</View>;
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
