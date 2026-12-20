import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { alpha, colors, radius, space, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { themed, useTheme } from '../../theme/store';

export interface ChoiceProps {
  testID: string;
  label: string;
  on: boolean;
  disabled?: boolean;
  onPress(): void;
}

export function ChoicePill({ testID, label, on, disabled, multiple, checkTestID, onPress }: ChoiceProps & { multiple?: boolean; checkTestID?: string }) {
  useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityLabel={label}
      accessibilityState={multiple ? { checked: on, disabled: !!disabled } : { selected: on, checked: on, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => [styles.pill, on ? styles.pillOn : styles.pillOff, pressed && !on && styles.pressed, disabled && styles.off]}
    >
      {multiple && on ? (
        <View testID={checkTestID}>
          <Glyph name="check" color={colors.accent} size={12} strokeWidth={2.5} />
        </View>
      ) : null}
      <Text style={[styles.pillText, on && styles.pillTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function PillRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View accessibilityLabel={label} style={styles.pills}>
      {children}
    </View>
  );
}

export function RadioOption({ testID, label, on, disabled, markTestID, onPress }: ChoiceProps & { markTestID?: string }) {
  useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected: on, checked: on, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.radio, pressed && styles.pressed, disabled && styles.off]}
    >
      <View testID={markTestID} style={[styles.mark, { borderColor: on ? colors.accent : colors.faint }, on && styles.markOn]}>
        {on ? <Glyph name="check" color={colors.onAccent} size={10} strokeWidth={3} /> : null}
      </View>
      <Text style={[styles.radioText, on && styles.radioTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function CheckRow({ testID, label, on, disabled, onPress }: ChoiceProps) {
  useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      style={[styles.check, disabled && styles.off]}
    >
      <View style={[styles.box, on && styles.boxOn]}>{on ? <Glyph name="check" color={colors.onAccent} size={12} strokeWidth={3} /> : null}</View>
      <Text style={styles.checkText}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      maxWidth: '100%',
      minHeight: 32,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: radius.row,
      borderWidth: 1,
    },
    pillOn: { backgroundColor: alpha(colors.accent, 0.14), borderColor: alpha(colors.accent, 0.5) },
    pillOff: { borderColor: colors.borderStrong },
    pressed: { backgroundColor: colors.hover },
    off: { opacity: 0.6 },
    pillText: { flexShrink: 1, color: colors.muted, fontSize: 13 },
    pillTextOn: { color: colors.fg },
    radio: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: 40, paddingHorizontal: 4, borderRadius: radius.small },
    mark: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
    markOn: { backgroundColor: colors.accent },
    radioText: { flex: 1, color: colors.muted, fontSize: type.tab },
    radioTextOn: { color: colors.fg },
    check: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: 36, alignSelf: 'flex-start' },
    box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
    boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    checkText: { color: colors.fg, fontSize: type.tab, fontWeight: '500', flexShrink: 1 },
  }),
);
