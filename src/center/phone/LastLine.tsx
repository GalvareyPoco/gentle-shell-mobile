import { useEffect, useState, type ReactNode, type Ref } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useT } from '../../i18n';
import { colors, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import type { Names } from '../live/names';
import { QUINT } from '../live/stage';
import { ARRIVAL, type Message, type Scene } from '../live/traffic';
import type { Pressed } from '../map/MapCard';

const RISES = 6;
const TALL = 1.9;

export interface LastLineProps {
  scene: Scene;
  names: Names;
  still: boolean;
  fresh(since: number): boolean;
  pressed: Ref<Pressed>;
  onPress(): void;
}

export function LastLine({ scene: { latest, before, told }, names, still, fresh, pressed: ref, onPress }: LastLineProps) {
  useTheme();
  const t = useT();
  const { fontScale } = useWindowDimensions();
  if (!latest) return null;
  const [from, to] = names(latest.message);
  const moves = !still && fresh(told);
  const height = Math.ceil(type.tab * TALL * fontScale);
  return (
    <Room height={height} grows={moves && !before}>
      <Pressable
        ref={ref}
        testID="center-last"
        accessibilityRole="button"
        accessibilityLabel={t('command_center.told', { from, to, text: latest.message.text })}
        accessibilityHint={t('native.center.they_said')}
        hitSlop={{ top: space.gap, bottom: space.gutter }}
        onPress={onPress}
        style={({ pressed }) => [styles.line, { height }, pressed && styles.pressed]}
      >
        {before && moves ? <Words key={before.id} message={before.message} names={names} moves leaving /> : null}
        <Words key={latest.id} message={latest.message} names={names} moves={moves} leaving={false} />
      </Pressable>
    </Room>
  );
}

function Room({ height, grows, children }: { height: number; grows: boolean; children: ReactNode }) {
  const [growing] = useState(grows);
  const part = useSharedValue(growing ? 0 : 1);
  useEffect(() => {
    if (growing) part.value = withTiming(1, { duration: ARRIVAL, easing: QUINT });
  }, [part, growing]);
  const room = useAnimatedStyle(() => ({ height: height * part.value }), [height]);
  if (!growing) return <View>{children}</View>;
  return <Animated.View style={[styles.room, room]}>{children}</Animated.View>;
}

function Words({ message, names, moves, leaving }: { message: Message; names: Names; moves: boolean; leaving: boolean }) {
  const [comes] = useState(moves && !leaving);
  const came = useSharedValue(comes ? 0 : 1);
  const went = useSharedValue(0);
  useEffect(() => {
    if (comes) came.value = withTiming(1, { duration: ARRIVAL, easing: QUINT });
  }, [came, comes]);
  useEffect(() => {
    if (leaving) went.value = withTiming(1, { duration: ARRIVAL, easing: QUINT });
  }, [went, leaving]);
  const rises = useAnimatedStyle(() => ({ opacity: came.value * (1 - went.value), transform: [{ translateY: RISES * (1 - came.value - went.value) }] }));
  const [from, to] = names(message);
  return (
    <Animated.View style={[styles.words, rises]}>
      <Text style={styles.text} numberOfLines={1}>
        <Text style={styles.who}>{`${from} → ${to}`}</Text>
        {`  ${message.text}`}
      </Text>
    </Animated.View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    room: { overflow: 'hidden' },
    line: { justifyContent: 'center', borderRadius: radius.row },
    pressed: { backgroundColor: colors.surfaceHover },
    words: { position: 'absolute', left: 0, right: 0 },
    text: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * TALL },
    who: { color: colors.fg, fontWeight: '600' },
  }),
);
