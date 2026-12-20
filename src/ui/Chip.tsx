import { StyleSheet, Text } from 'react-native';

import { withAlpha } from '../theme';
import { themed, useTheme } from '../theme/store';

export function Chip({ label, color }: { label: string; color: string }) {
  useTheme();
  return <Text style={[styles.chip, { color, backgroundColor: withAlpha(color, 0.12), borderColor: withAlpha(color, 0.22) }]}>{label}</Text>;
}

const styles = themed(() =>
  StyleSheet.create({
    chip: { flexShrink: 0, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, borderWidth: 1, fontSize: 10.5, fontWeight: '500' },
  }),
);
