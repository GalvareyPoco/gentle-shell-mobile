import { useEffect, useState, type ReactNode } from 'react';
import { View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { colors } from './colors';
import { motion, springCurve } from './motion';
import { useTheme } from './store';

/** Rise 12 px and settle on the spring over 340 ms, fading in. */
export function PopIn({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  useTheme();
  const reduced = useReducedMotion();
  const [still] = useState(reduced);
  const t = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) t.value = withTiming(1, { duration: motion.popIn.duration, easing: Easing.linear });
  }, [still, t]);
  const animated = useAnimatedStyle(() => {
    const s = springCurve(t.value);
    return { opacity: Math.min(1, s), transform: [{ translateY: (1 - s) * motion.popIn.rise }] };
  });
  return <Animated.View style={[style, still ? null : animated]}>{children}</Animated.View>;
}

export function PetalPulse({ size = 15, color = colors.petal, style }: { size?: number; color?: string; style?: StyleProp<TextStyle> }) {
  useTheme();
  const reduced = useReducedMotion();
  const o = useSharedValue<number>(motion.pulse.max);
  useEffect(() => {
    if (reduced) return;
    o.value = withRepeat(withTiming(motion.pulse.min, { duration: motion.pulse.period / 2, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(o);
  }, [reduced, o]);
  const animated = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.Text accessibilityElementsHidden importantForAccessibility="no" style={[{ color, fontSize: size }, style, reduced ? null : animated]}>
      ✿
    </Animated.Text>
  );
}

/** How many pieces the orbit's tail is drawn in. */
const PIECES = 16;

/**
 * A short bright streak running round a round button clockwise, its tail fading out, one lap every
 * 2400 ms.
 */
export function Orbit({ size, color = colors.petal }: { size: number; color?: string }) {
  useTheme();
  const reduced = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    turn.value = withRepeat(withTiming(1, { duration: motion.orbit.period, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(turn);
  }, [reduced, turn]);
  const animated = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }));
  const stroke = 1.5;
  const r = size / 2 - stroke / 2;
  const total = 2 * Math.PI * r;
  // The streak is a fifth of the way round, at most 180 px, in pieces of rising opacity.
  const length = Math.min(total * 0.2, 180);
  const piece = length / PIECES;
  return (
    <Animated.View
      testID="action-orbit"
      pointerEvents="none"
      style={[{ position: 'absolute', width: size, height: size, left: -motion.orbit.gap, top: -motion.orbit.gap }, reduced ? null : animated]}
    >
      <Svg width={size} height={size}>
        {Array.from({ length: PIECES }, (_, i) => {
          const fade = (i + 1) / PIECES;
          // Clockwise from the top: dash `piece` long, starting at the tail's i-th piece.
          const offset = -(total * 0.75) + length - i * piece;
          return (
            <Circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={color}
              strokeOpacity={fade * fade}
              strokeWidth={stroke}
              strokeDasharray={`${piece} ${total}`}
              strokeDashoffset={offset}
            />
          );
        })}
      </Svg>
    </Animated.View>
  );
}

export function Separator({ height = 10 }: { height?: number }) {
  useTheme();
  return <View style={{ width: 1, height, backgroundColor: colors.borderStrong }} />;
}
