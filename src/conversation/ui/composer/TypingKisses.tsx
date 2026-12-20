import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';

import { colors } from '../../../theme';
import { useStyle } from '../../../theme/appearance';
import { useTheme } from '../../../theme/store';
import { blowKiss, HEART, isHeart, KISS, kissFrame, kissPlays, LIPS, type Kiss } from '../kisses';

export interface TypingKisses {
  typed(before: number, after: number): void;
  mirror(text: string, style: StyleProp<TextStyle>): ReactNode;
  layer: ReactNode;
}

export function useTypingKisses(): TypingKisses {
  const reduced = useReducedMotion();
  const { typingKisses } = useStyle();
  const kissing = kissPlays(typingKisses, reduced);
  const [kisses, setKisses] = useState<readonly Kiss[]>([]);
  const blown = useRef(0);
  const end = useRef({ x: 0, y: 0 });
  const typed = (before: number, after: number) => {
    if (!kissing) return;
    const id = blown.current;
    setKisses((now) => {
      const next = blowKiss(now, before, after, Date.now(), end.current, id);
      if (next.length > now.length) blown.current = id + 1;
      return next;
    });
  };
  const landed = (id: number) => setKisses((now) => now.filter((k) => k.id !== id));
  const mirror = (text: string, style: StyleProp<TextStyle>) =>
    kissing ? (
      <Text
        style={[style, styles.mirror]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onTextLayout={(e) => {
          const last = e.nativeEvent.lines[e.nativeEvent.lines.length - 1];
          if (last) end.current = { x: last.x + last.width, y: last.y + last.height / 2 };
        }}
      >
        {text}
      </Text>
    ) : null;
  const layer = kisses.length ? (
    <View pointerEvents="none" style={styles.kisses} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {kisses.map((kiss) => (
        <KissSprite key={kiss.id} kiss={kiss} onLanded={landed} />
      ))}
    </View>
  ) : null;
  return { typed, mirror, layer };
}

function KissSprite({ kiss, onLanded }: { kiss: Kiss; onLanded(id: number): void }) {
  useTheme();
  const age = useSharedValue(0);
  useEffect(() => {
    age.value = withTiming(1, { duration: KISS.life, easing: Easing.linear });
    const timer = setTimeout(() => onLanded(kiss.id), KISS.life);
    return () => clearTimeout(timer);
  }, [age, kiss.id, onLanded]);
  const id = kiss.id;
  const animated = useAnimatedStyle(() => {
    const f = kissFrame(id, age.value);
    return { opacity: f.alpha, transform: [{ translateX: f.dx }, { translateY: f.dy }, { scale: f.dot }] };
  });
  const heart = isHeart(id);
  const sprite = heart ? HEART : LIPS;
  const cols = sprite[0].length;
  const rows = sprite.length;
  const body = heart ? colors.petal : KISS_BODY;
  const line = heart ? colors.petal : KISS_LINE;
  return (
    <Animated.View testID="kiss" style={[{ position: 'absolute', left: kiss.x - cols / 2, top: kiss.y - rows / 2, width: cols, height: rows }, animated]}>
      <Svg width={cols} height={rows}>
        {sprite.flatMap((row, y) =>
          [...row].map((cell, x) => (cell === '.' ? null : <Rect key={`${x}-${y}`} x={x} y={y} width={0.9} height={0.9} fill={cell === '#' ? body : line} />)),
        )}
      </Svg>
    </Animated.View>
  );
}

const KISS_BODY = 'hsl(340, 85%, 62%)';
const KISS_LINE = 'hsl(340, 70%, 30%)';

const styles = StyleSheet.create({
  mirror: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0, maxHeight: undefined },
  kisses: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, overflow: 'visible' },
});
