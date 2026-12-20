import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, radius, space, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { themed, useTheme } from '../../theme/store';

export interface AskProps {
  label: string;
  onPress: () => void;
  variant?: 'icon' | 'action';
  text?: string;
  testID?: string;
}

export function Ask({ label, onPress, variant = 'icon', text, testID }: AskProps) {
  useTheme();
  if (variant === 'action') {
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        hitSlop={6}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}
      >
        {({ pressed }) => (
          <>
            <Glyph name="message-square" color={pressed ? colors.fg : colors.muted} size={13} />
            <Text style={[styles.actionText, pressed && styles.on]} numberOfLines={1}>
              {text ?? label}
            </Text>
          </>
        )}
      </Pressable>
    );
  }
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={10} style={styles.icon}>
      {({ pressed }) => <Glyph name="message-square" color={pressed ? colors.fg : colors.muted} size={13} />}
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    icon: { width: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.gutter,
      minHeight: 28,
      paddingHorizontal: 8,
      borderRadius: radius.row,
    },
    pressed: { backgroundColor: colors.hover },
    actionText: { color: colors.muted, fontSize: type.tab },
    on: { color: colors.fg },
  }),
);
