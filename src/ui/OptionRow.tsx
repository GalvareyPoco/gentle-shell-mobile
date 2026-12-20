import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, space, touch, type } from '../theme';
import { Ico, type IcoName } from './Lucide';
import { themed, useTheme } from '../theme/store';

export function OptionRow({ icon, label, detail, danger, onPress }: { icon: IcoName; label: string; detail?: string; danger?: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.icon}>
        <Ico name={icon} color={danger ? colors.danger : colors.petal} size={14} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.label, danger && { color: colors.danger }]}>{label}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: touch, paddingHorizontal: space.inset, paddingVertical: 6, borderRadius: 8 },
  pressed: { backgroundColor: colors.surfaceHover },
  icon: { width: 26, height: 26, borderRadius: 6, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.well, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 1 },
  label: { color: colors.fg, fontSize: type.body },
  detail: { color: colors.muted, fontSize: 12 },
}));
