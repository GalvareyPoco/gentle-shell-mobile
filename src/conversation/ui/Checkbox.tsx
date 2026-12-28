import { StyleSheet, View } from 'react-native';

import { colors } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { themed, useTheme } from '../../theme/store';

export function Checkbox({ checked }: { checked: boolean }) {
  useTheme();
  return <View style={[styles.box, checked && styles.on]}>{checked ? <Glyph name="check" color={colors.well} size={11} strokeWidth={2.5} /> : null}</View>;
}

const styles = themed(() =>
  StyleSheet.create({
    box: { width: 16, height: 16, borderRadius: 6, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.well, alignItems: 'center', justifyContent: 'center' },
    on: { backgroundColor: colors.accent, borderColor: colors.accent },
  }),
);
