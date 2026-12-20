import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius } from '../theme';
import { Ico, type IcoName } from './Lucide';
import { themed, useTheme } from '../theme/store';

export interface Segment<T extends string> {
  value: T;
  label: string;
  icon?: IcoName;
}

export function Segmented<T extends string>({ label, segments, value, onChange }: { label: string; segments: readonly Segment<T>[]; value: T | null; onChange(value: T): void }) {
  useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={styles.row}>
      {segments.map((s) => {
        const chosen = s.value === value;
        return (
          <Pressable
            key={s.value}
            accessibilityRole="tab"
            accessibilityLabel={s.label}
            accessibilityState={{ selected: chosen }}
            onPress={() => onChange(s.value)}
            style={[styles.segment, chosen && styles.chosen]}
          >
            {s.icon ? <Ico name={s.icon} color={chosen ? colors.fg : colors.muted} size={12} /> : null}
            <Text style={[styles.text, chosen && styles.chosenText]} numberOfLines={1}>
              {s.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', padding: 2, gap: 2, borderRadius: radius.row, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border },
  segment: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 32, paddingHorizontal: 10, borderRadius: radius.row - 2 },
  chosen: { backgroundColor: colors.raised },
  text: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  chosenText: { color: colors.fg },
}));
