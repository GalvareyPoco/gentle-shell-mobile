import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT, type Translate } from '../i18n';
import { alpha, colors, radius, space, touch, type } from '../theme';
import { Glyph } from '../theme/Glyph';
import { themed, useTheme } from '../theme/store';
import type { GroupRow } from './library';

export function groupTitle(group: GroupRow, t: Translate): string {
  return group.word ?? t(group.folds ? 'profiles.list.others' : 'profiles.list.all');
}

export function ProfileSearch({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.search}>
      <Glyph name="search" color={colors.faint} size={13} />
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={colors.faint}
        value={value}
        onChangeText={onChange}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        selectionColor={colors.accent}
        style={styles.field}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('profiles.list.search_clear')} onPress={() => onChange('')} style={styles.clear}>
          <Glyph name="x" color={colors.muted} size={13} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function ListHeading({ title, count }: { title: string; count?: number }) {
  useTheme();
  return (
    <Text accessibilityRole="header" accessibilityLabel={count === undefined ? title : `${title}, ${count}`} style={styles.heading}>
      {count === undefined ? title : `${title} ${count}`}
    </Text>
  );
}

export function Tag({ text, color }: { text: string; color: string }) {
  useTheme();
  return (
    <View style={[styles.tag, { backgroundColor: alpha(color, 0.14) }]}>
      <Text style={[styles.tagText, { color }]}>{text}</Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch, paddingLeft: space.inset, borderRadius: radius.panel, backgroundColor: colors.well },
  field: { flex: 1, minWidth: 0, minHeight: touch, paddingVertical: 0, paddingHorizontal: 0, color: colors.fg, fontSize: type.body },
  clear: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center' },
  tag: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { fontSize: 11, fontWeight: '600' },
  heading: { color: colors.muted, fontSize: type.tab, fontWeight: '600', paddingHorizontal: space.inset, paddingTop: space.gap, paddingBottom: 2 },
}));
