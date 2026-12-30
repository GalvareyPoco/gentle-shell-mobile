import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../i18n';
import { colors, field, lineText, space, touch, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Button } from '../../ui/common';
import { Ico } from '../../ui/Lucide';

export interface SearchProps {
  query: string;
  onQuery(query: string): void;
}

export function Search({ query, onQuery }: SearchProps) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.search}>
      <Ico name="search" color={colors.faint} size={14} />
      <TextInput
        value={query}
        onChangeText={onQuery}
        placeholder={t('command_center.find')}
        accessibilityLabel={t('command_center.find')}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
        style={styles.searchInput}
      />
    </View>
  );
}

export function NothingFound({ query, onQuery }: SearchProps) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.none}>
      <Text style={styles.quiet}>{t('command_center.find.none', query.trim())}</Text>
      <Button small label={t('command_center.find.clear')} onPress={() => onQuery('')} />
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    search: { ...field(), flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch },
    searchInput: { ...lineText(type.body), flex: 1, minHeight: touch },
    none: { alignItems: 'flex-start', gap: space.gap },
    quiet: { color: colors.muted, fontSize: type.tab },
  }),
);
