import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../i18n';
import { useScreenFocused } from '../../conversation/ui/hooks';
import { useMachine } from '../../machines/useMachine';
import { createBot } from '../../relay/bots';
import type { RelayClient } from '../../relay/client';
import type { Bot } from '../../relay/tools';
import { colors, radius, space, touch, type } from '../../theme';
import { Button, styles as common } from '../../ui/common';
import { FormScrollView } from '../../ui/FormScrollView';
import { FolderChoice } from '../../ui/FolderChoice';
import { useBackFolds } from '../../ui/useBackClose';
import { botFormProblem, recentFolders } from '../model';
import { themed, useTheme } from '../../theme/store';

export interface NewBotFormProps {
  machineId: string;
  botFolders: string[];
  client: RelayClient;
  machineName: string;
  onCreated(bot: Bot): void;
  onCancel(): void;
}

export function NewBotForm({ machineId, botFolders, client, machineName, onCreated, onCancel }: NewBotFormProps) {
  useTheme();
  const t = useT();
  const { view } = useMachine(machineId);
  const recent = recentFolders((view?.sessions ?? []).map((s) => s.cwd), botFolders);
  const [name, setName] = useState('');
  const [instructions, setInstructions] = useState('');
  const [cwd, setCwd] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  useBackFolds(() => (browsing ? setBrowsing(false) : onCancel()), useScreenFocused());
  const problem = botFormProblem({ name, instructions, cwd });

  if (browsing) {
    return (
      <FolderChoice
        relay={client}
        machineName={machineName}
        purpose={t('native.bots.its_folder')}
        onPick={(path) => {
          setCwd(path);
          setBrowsing(false);
        }}
        onCancel={() => setBrowsing(false)}
      />
    );
  }

  const create = async () => {
    if (problem || sending) return;
    setSending(true);
    setError('');
    try {
      onCreated(await createBot(client, { name, instructions, cwd }));
    } catch (e) {
      setError(t('bots.create_failed', e instanceof Error ? e.message : String(e)));
      setSending(false);
    }
  };

  return (
    <FormScrollView style={common.screen} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>{t('bots.new.title', machineName)}</Text>
      <View style={styles.field}>
        <Text style={common.eyebrow}>{t('bots.new.folder', machineName)}</Text>
        <View style={styles.folder}>
          <Text style={[styles.path, !cwd && { color: colors.faint }]} numberOfLines={1} ellipsizeMode="head">
            {cwd || t('bots.new.no_folder')}
          </Text>
          <Button label={t('bots.new.browse')} accessibilityLabel={t('native.bots.choose_a_folder')} onPress={() => setBrowsing(true)} />
        </View>
        {recent.length ? <Text style={styles.hint}>{t('bots.new.recent', machineName)}</Text> : null}
        {recent.map((folder) => (
          <Pressable
            key={folder}
            accessibilityRole="radio"
            accessibilityLabel={t('native.bots.use_folder', { folder })}
            accessibilityState={{ checked: folder === cwd }}
            onPress={() => setCwd(folder)}
            style={[styles.recent, folder === cwd && { borderColor: colors.accent }]}
          >
            <Text style={styles.path} numberOfLines={1} ellipsizeMode="head">
              {folder}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.field}>
        <Text style={common.eyebrow}>{t('bots.name')}</Text>
        <TextInput value={name} onChangeText={setName} accessibilityLabel={t('bots.name')} style={styles.input} placeholderTextColor={colors.faint} selectionColor={colors.accent} />
      </View>
      <View style={styles.field}>
        <Text style={common.eyebrow}>{t('bots.new.instructions')}</Text>
        <TextInput
          value={instructions}
          onChangeText={setInstructions}
          accessibilityLabel={t('bots.new.instructions')}
          placeholder={t('bots.new.instructions_placeholder')}
          multiline
          style={[styles.input, styles.area]}
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
        />
      </View>
      <Text style={styles.hint}>{t('native.bots.what_is')}</Text>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : problem && (name || instructions || cwd) ? (
        <Text style={styles.hint}>{problem}</Text>
      ) : null}
      <Button kind="primary" label={sending ? t('native.bots.creating') : t('bots.create')} accessibilityLabel={t('bots.create')} disabled={!!problem || sending} onPress={() => void create()} />
      <Button kind="ghost" label={t('bots.new.cancel')} onPress={onCancel} />
    </FormScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  form: { padding: space.section, gap: space.section },
  title: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  field: { gap: space.gutter },
  folder: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  path: { flex: 1, color: colors.fg, fontFamily: type.monoFamily, fontSize: type.mono },
  input: {
    minHeight: touch,
    paddingHorizontal: space.inset,
    borderRadius: radius.row,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.input,
    color: colors.fg,
    fontSize: type.body,
  },
  recent: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.inset, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border },
  area: { minHeight: 96, paddingTop: space.gap, textAlignVertical: 'top' },
  hint: { color: colors.muted, fontSize: type.tab },
  error: { color: colors.danger, fontSize: type.tab },
}));
