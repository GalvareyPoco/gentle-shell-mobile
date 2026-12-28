import { Platform, StyleSheet, Text, TextInput } from 'react-native';

import { colors, type } from '../theme';
import { themed, useTheme } from '../theme/store';

export function SelectableText({ text, mono, leaving }: { text: string; mono?: boolean; leaving?: boolean }) {
  useTheme();
  const style = [styles.text, mono && styles.mono, leaving && styles.leaving];
  if (Platform.OS === 'ios') return <TextInput testID="selectable-text" value={text} editable={false} multiline scrollEnabled={false} style={[style, styles.field]} />;
  return (
    <Text testID="selectable-text" selectable style={style}>
      {text}
    </Text>
  );
}

const styles = themed(() => StyleSheet.create({
  text: { color: colors.fg, fontSize: type.body, lineHeight: type.body * 1.55 },
  mono: { fontFamily: type.monoFamily, fontSize: type.mono, lineHeight: type.mono * 1.5 },
  field: { padding: 0 },
  leaving: { display: 'none' },
}));
