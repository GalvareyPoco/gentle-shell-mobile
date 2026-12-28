import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { useT, type TextKey } from '../../i18n';
import { alpha, colors, radius, space, type } from '../../theme';
import { ACCESSORY_KEYS, type AccessoryKey } from '../input';
import { themed, useTheme } from '../../theme/store';

const KEY_HEIGHT = 36;
export const BAR_HEIGHT = KEY_HEIGHT + 2 * space.gutter + StyleSheet.hairlineWidth;

const SPOKEN: Partial<Record<AccessoryKey, TextKey>> = {
  up: 'native.terminal.key.up',
  down: 'native.terminal.key.down',
  left: 'native.terminal.key.left',
  right: 'native.terminal.key.right',
  '|': 'native.terminal.key.pipe',
  '/': 'native.terminal.key.slash',
  '-': 'native.terminal.key.dash',
  '~': 'native.terminal.key.tilde',
};

export function AccessoryBar({ ctrl, onKey }: { ctrl: boolean; onKey: (key: AccessoryKey) => void }) {
  useTheme();
  const t = useT();
  return (
    <ScrollView testID="terminal-keys" horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.row}>
      {ACCESSORY_KEYS.map(({ key, label, spoken }) => {
        const on = key === 'ctrl' && ctrl;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={SPOKEN[key] ? t(SPOKEN[key]) : spoken}
            accessibilityState={key === 'ctrl' ? { selected: on } : undefined}
            onPress={() => onKey(key)}
            hitSlop={4}
            style={({ pressed }) => [styles.key, on && styles.on, pressed && { backgroundColor: colors.raised }]}
          >
            <Text style={[styles.label, on && { color: colors.bg }]}>{label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  bar: { flexGrow: 0, height: BAR_HEIGHT, backgroundColor: colors.window, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  row: { gap: space.gutter, paddingHorizontal: space.gutter, paddingVertical: space.gutter },
  key: {
    minWidth: 42,
    height: KEY_HEIGHT,
    paddingHorizontal: space.gap,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.small,
    backgroundColor: colors.surfaceHover,
    borderWidth: 1,
    borderColor: colors.border,
  },
  on: { backgroundColor: colors.accent, borderColor: alpha(colors.accent, 0.6) },
  label: { color: colors.fg, fontFamily: type.monoFamily, fontSize: type.mono, fontWeight: '600' },
}));
