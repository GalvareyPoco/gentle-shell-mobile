import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import type { ModelOption } from '../controls/controls';
import { useT } from '../i18n';
import { colors, field, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/common';
import { OptionRow } from '../ui/OptionRow';

export function ModelSheet({ title, inherit, inheritDetail, models, onPick, onClose }: { title: string; inherit: string; inheritDetail?: string; models: readonly ModelOption[]; onPick(model: string | null): void; onClose(): void }) {
  useTheme();
  const t = useT();
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = models.filter((m) => words.every((w) => `${m.name} ${m.id} ${m.provider}`.toLowerCase().includes(w)));
  return (
    <BottomSheet title={title} onClose={onClose}>
      <TextInput
        accessibilityLabel={t('profiles.search_models')}
        placeholder={t('profiles.search_models')}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        autoCapitalize="none"
        style={[field(), styles.search]}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
      />
      <OptionRow icon="chevron-right" label={inherit} detail={inheritDetail} onPress={() => onPick(null)} />
      {shown.map((m) => (
        <OptionRow key={`${m.provider}/${m.id}`} icon="cpu" label={`${m.provider}/${m.id}`} detail={m.name} onPress={() => onPick(`${m.provider}/${m.id}`)} />
      ))}
      {!shown.length ? <Text style={styles.muted}>{t('native.profiles.no_model')}</Text> : null}
    </BottomSheet>
  );
}

export function EffortSheet({ title, levels, onPick, onClose }: { title: string; levels: readonly string[]; onPick(level: string | null): void; onClose(): void }) {
  useTheme();
  const t = useT();
  return (
    <BottomSheet title={title} onClose={onClose}>
      <OptionRow icon="chevron-right" label={t('profiles.cell.inherit')} detail={t('profiles.cell.inherit_effort')} onPress={() => onPick(null)} />
      {levels.map((level) => (
        <OptionRow key={level} icon="chevron-right" label={level} onPress={() => onPick(level)} />
      ))}
    </BottomSheet>
  );
}

export function NameSheet({ mode, from, onName, onCancel }: { mode: 'new' | 'duplicate' | 'rename'; from: string; onName(name: string): void; onCancel(): void }) {
  useTheme();
  const t = useT();
  const [name, setName] = useState('');
  const prompt =
    mode === 'new'
      ? t('profiles.name.new')
      : mode === 'rename'
        ? `${t('profiles.name.rename_prefix')}${from}${t('profiles.name.rename_suffix')}`
        : `${t('profiles.name.duplicate_prefix')}${from}${t('profiles.name.duplicate_suffix')}`;
  const title = mode === 'new' ? t('profiles.header.new') : mode === 'rename' ? t('profiles.list.rename') : t('profiles.list.duplicate');
  return (
    <BottomSheet title={title} onClose={onCancel}>
      <TextInput
        accessibilityLabel={prompt}
        placeholder={prompt}
        value={name}
        onChangeText={setName}
        autoCorrect={false}
        autoCapitalize="none"
        maxLength={64}
        onSubmitEditing={() => onName(name)}
        style={[field(), styles.search]}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
      />
      <View style={styles.actions}>
        <Button small label={t('profiles.cancel')} onPress={onCancel} />
        <Button small kind="primary" label={t('profiles.name.ok')} onPress={() => onName(name)} />
      </View>
    </BottomSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  search: { minHeight: touch, color: colors.fg, fontSize: type.body },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
}));
