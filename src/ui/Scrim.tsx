import { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { colors, motion } from '../theme';
import { themed, useTheme } from '../theme/store';

export function Scrim({ onPress, testID }: { onPress(): void; testID?: string }) {
  useTheme();
  const reduced = useReducedMotion();
  const [still] = useState(reduced);
  const t = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) t.value = withTiming(1, { duration: motion.scrim.duration, easing: motion.appear.easing });
  }, [still, t]);
  const animated = useAnimatedStyle(() => ({ opacity: t.value }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, still ? null : animated]}>
      <Pressable testID={testID} accessible={false} onPress={onPress} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({ scrim: { backgroundColor: colors.backdrop } }));
