import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { alpha, colors, radius, space, touch, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { BAR_HEIGHT } from './AccessoryBar';

export function SelectionBar({ note, onCopy, onSelectAll, onCancel }: { note: string | null; onCopy(): void; onSelectAll(): void; onCancel(): void }) {
  useTheme();
  const t = useT();
  if (note)
    return (
      <View testID="terminal-selection" style={[styles.bar, styles.says]}>
        <Text style={styles.note} numberOfLines={2} adjustsFontSizeToFit>
          {note}
        </Text>
      </View>
    );
  const button = (label: string, onPress: () => void, main = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.button, main && styles.main, pressed && styles.pressed]}>
      <Text style={[styles.label, main && styles.mainLabel]}>{label}</Text>
    </Pressable>
  );
  return (
    <ScrollView testID="terminal-selection" horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.row}>
      {button(t('session.view.copy'), onCopy, true)}
      {button(t('shortcut.select_all'), onSelectAll)}
      {button(t('session.dialogs.cancel'), onCancel)}
    </ScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  bar: { flexGrow: 0, height: BAR_HEIGHT, backgroundColor: colors.window, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  row: { alignItems: 'center', gap: space.gutter, paddingHorizontal: space.gutter },
  button: { minWidth: touch, minHeight: touch, paddingHorizontal: space.inset, alignItems: 'center', justifyContent: 'center', borderRadius: radius.small },
  main: { backgroundColor: alpha(colors.accent, 0.16) },
  pressed: { backgroundColor: colors.raised },
  label: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  mainLabel: { color: colors.accent },
  says: { justifyContent: 'center', paddingHorizontal: space.inset },
  note: { color: colors.fg, fontSize: type.tab },
}));
