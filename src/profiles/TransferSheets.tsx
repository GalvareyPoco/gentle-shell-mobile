import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../i18n';
import { colors, field, radius, space, type } from '../theme';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/common';
import { errorText } from '../settings/desktopConfig';
import { themed, useTheme } from '../theme/store';
import { IMPORT_MAX_BYTES, parseProfileExport, PROFILE_EXPORT_FILE, type ProfileImport } from './transfer';

type Tone = 'good' | 'bad';

export function ExportSheet({ name, text, onDone, onClose }: { name: string; text: string; onDone(message: string, tone: Tone, close: boolean): void; onClose(): void }) {
  useTheme();
  const t = useT();
  const failed = (error: unknown) => onDone(`${t('profiles.export.not_exported_prefix')} ${errorText(error)}`, 'bad', false);
  const copy = () => {
    void Clipboard.setStringAsync(text).then(() => onDone(t('native.profiles.exported_clipboard', { name }), 'good', true), failed);
  };
  const share = () => {
    void Share.share({ message: text, title: PROFILE_EXPORT_FILE }).then((result) => {
      if (result.action === Share.sharedAction) onDone(t('native.profiles.exported_shared', { name }), 'good', true);
    }, failed);
  };
  return (
    <BottomSheet title={t('profiles.list.export')} onClose={onClose}>
      <Text style={styles.muted}>{t('native.profiles.export_hint', { name, file: PROFILE_EXPORT_FILE })}</Text>
      <ScrollView style={styles.preview} nestedScrollEnabled>
        <Text selectable accessibilityLabel={t('native.profiles.export_text', { name })} style={styles.code}>
          {text}
        </Text>
      </ScrollView>
      <View style={styles.actions}>
        <Button small icon="copy" label={t('files.tree.menu_copy')} onPress={copy} />
        <Button small kind="primary" label={t('native.profiles.export_share')} onPress={share} />
        <Button small kind="ghost" label={t('profiles.cancel')} onPress={onClose} />
      </View>
    </BottomSheet>
  );
}

export function ImportSheet({ check, onParsed, onClose }: { check(imported: ProfileImport): string | null; onParsed(imported: ProfileImport): void; onClose(): void }) {
  useTheme();
  const t = useT();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  const edits = useRef(0);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const change = (text: string) => {
    edits.current += 1;
    setValue(text);
    setError(null);
  };
  const paste = () => {
    const asked = edits.current;
    void Clipboard.getStringAsync().then(
      (text) => {
        if (!live.current || edits.current !== asked || typeof text !== 'string') return;
        // More UTF-16 units than an import has bytes is larger than it can be: kept over the limit
        // so the check refuses it, never cut into something else.
        change(text.length > IMPORT_MAX_BYTES ? text.slice(0, IMPORT_MAX_BYTES + 1) : text);
      },
      () => undefined,
    );
  };
  const submit = () => {
    let imported: ProfileImport;
    try {
      imported = parseProfileExport(value);
    } catch (problem) {
      return setError(errorText(problem));
    }
    const why = check(imported);
    if (why) return setError(why);
    onParsed(imported);
  };

  return (
    <BottomSheet title={t('profiles.list.import')} onClose={onClose}>
      <Text style={styles.muted}>{t('native.profiles.import_hint')}</Text>
      <TextInput
        accessibilityLabel={t('native.profiles.import_field')}
        placeholder={t('native.profiles.import_field')}
        value={value}
        onChangeText={change}
        multiline
        autoCorrect={false}
        autoCapitalize="none"
        spellCheck={false}
        autoComplete="off"
        importantForAutofill="no"
        maxLength={IMPORT_MAX_BYTES + 1}
        style={[field(), styles.input]}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
      />
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button small label={t('files.tree.menu_paste')} onPress={paste} />
        <Button small kind="ghost" label={t('profiles.cancel')} onPress={onClose} />
        <Button small kind="primary" label={t('profiles.import.prompt')} disabled={!value.trim()} onPress={submit} />
      </View>
    </BottomSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  preview: { maxHeight: 260, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: space.inset },
  code: { color: colors.fg, fontSize: 11.5, fontFamily: type.monoFamily },
  input: { minHeight: 120, maxHeight: 220, color: colors.fg, fontSize: 12, fontFamily: type.monoFamily, textAlignVertical: 'top' },
  error: { color: colors.danger, fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
}));
