import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, growthIn, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico, type IcoName } from './Lucide';

const TILE = 34;

export function Tile({ icon, label, hint, onPress }: { icon: IcoName; label: string; hint: string; onPress: (() => void) | null }) {
  useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={onPress ? undefined : { disabled: true }}
      disabled={!onPress}
      onPress={onPress ?? undefined}
      hitSlop={5}
      style={({ pressed }) => [styles.tile, pressed && styles.tilePressed, !onPress && styles.tileOff]}
    >
      <Ico name={icon} color={colors.muted} size={14} />
      <Text style={styles.tileText} numberOfLines={1} maxFontSizeMultiplier={growthIn(TILE, type.tab)}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    tile: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: TILE, paddingHorizontal: space.gap, borderRadius: 8, backgroundColor: colors.surface },
    tilePressed: { backgroundColor: colors.surfaceHover },
    tileOff: { opacity: 0.45 },
    tileText: { flexShrink: 1, color: colors.muted, fontSize: type.tab },
  }),
);
