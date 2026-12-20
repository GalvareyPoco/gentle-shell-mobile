import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Slider } from '../../ui/Slider';
import { formatNumber } from '../model/form';

export interface FieldSliderProps {
  testID?: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  decreaseLabel: string;
  increaseLabel: string;
  onChange(value: number): void;
}

const decimals = (step: number) => {
  const text = String(step);
  const at = text.indexOf('.');
  return at < 0 ? 0 : text.length - at - 1;
};

export function onStep(v: number, min: number, max: number, step: number): number {
  const s = step > 0 ? step : 1;
  const snapped = Math.round((v - min) / s) * s + min;
  const kept = Math.min(max, Math.max(min, snapped));
  return Number(kept.toFixed(Math.min(10, Math.max(decimals(s), decimals(min)))));
}

export function FieldSlider({ testID, label, value, min, max, step, disabled, decreaseLabel, increaseLabel, onChange }: FieldSliderProps) {
  useTheme();
  const set = (v: number) => onChange(onStep(v, min, max, step));
  const text = formatNumber(value);
  return (
    <View testID={testID} style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={decreaseLabel} disabled={disabled || value <= min} onPress={() => set(value - step)} hitSlop={6} style={({ pressed }) => [styles.step, pressed && styles.down]}>
        <Text style={styles.sign}>−</Text>
      </Pressable>
      <View style={styles.track}>
        <Slider label={label} value={value} min={min} max={max} step={step} text={text} disabled={disabled} onChange={set} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={increaseLabel} disabled={disabled || value >= max} onPress={() => set(value + step)} hitSlop={6} style={({ pressed }) => [styles.step, pressed && styles.down]}>
        <Text style={styles.sign}>+</Text>
      </Pressable>
      <Text style={styles.value} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    track: { flex: 1 },
    step: { width: 32, height: 32, borderRadius: radius.row, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.well },
    down: { backgroundColor: colors.hover },
    sign: { color: colors.fg, fontSize: 16, lineHeight: 18 },
    value: { minWidth: 40, textAlign: 'right', color: colors.fg, fontFamily: type.monoFamily, fontSize: 12 },
  }),
);
