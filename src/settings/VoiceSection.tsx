import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useLanguage, useT } from '../i18n';
import { LANGUAGES } from '../i18n/locale';
import { Section } from '../screens/SettingsParts';
import { colors, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico } from '../ui/Lucide';
import { appLocalVoice } from '../voice/local/app';
import { useModels } from '../voice/local/useModels';
import { MicIcon } from '../voice/MicIcon';
import { SPEECH_MODELS } from '../voice/models/catalog';
import { appVoiceSettings, useVoicePrefs, type VoiceSettings } from '../voice/settings';
import { Choice, Note, Setting } from './parts';

function languageName(code: string, ui: string): string {
  const own = LANGUAGES.find((l) => l.code === code);
  if (own) return own.name;
  try {
    const name = new Intl.DisplayNames([ui], { type: 'language' }).of(code);
    if (name && name !== code) return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
  }
  return code;
}

export function VoiceSection({ settings: given, onModels }: { settings?: VoiceSettings; onModels?(): void }) {
  useTheme();
  const t = useT();
  const ui = useLanguage();
  const settings = given ?? appVoiceSettings();
  const prefs = useVoicePrefs(settings);
  const [voice] = useState(appLocalVoice);
  const models = useModels(voice);
  const selected = SPEECH_MODELS.find((m) => m.id === models?.selected);
  const codes = new Set<string>(LANGUAGES.map((l) => l.code));
  if (prefs.language !== 'app') codes.add(prefs.language);
  const options = [
    { value: 'app', label: t('native.settings.voice.language_app') },
    ...[...codes].map((code) => ({ value: code, label: languageName(code, ui) })),
  ];
  const languageLabel = t('native.settings.voice.language');
  return (
    <Section icon="settings" art={(color) => <MicIcon listening={false} color={color} />} title={t('native.settings.voice.section')} description={t('native.settings.voice.description')}>
      <ModelsRow model={selected?.name ?? null} onPress={onModels} />
      <Setting label={languageLabel} hint={t('native.settings.voice.language_hint')}>
        <Choice label={languageLabel} options={options} value={prefs.language} onChange={(code) => void settings.setLanguage(code).catch(() => undefined)} />
      </Setting>
      {voice ? null : <Note tone="warning">{t('native.settings.voice_models.unavailable')}</Note>}
      {models?.missing ? <Note tone="warning">{t('native.settings.voice_models.missing')}</Note> : null}
    </Section>
  );
}

function ModelsRow({ model, onPress }: { model: string | null; onPress?(): void }) {
  useTheme();
  const t = useT();
  const title = t('native.settings.voice_models.title');
  const detail = model ? t('native.settings.voice_models.in_use', { model }) : t('native.settings.voice_models.none');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}`}
      onPress={onPress}
      style={({ pressed }) => [styles.models, pressed && styles.pressed]}
    >
      <View style={styles.text}>
        <Text style={styles.label}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      <Ico name="chevron-right" color={colors.faint} size={14} />
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    models: { flexDirection: 'row', alignItems: 'center', gap: space.inset, minHeight: touch, paddingVertical: space.gap, borderTopWidth: 1, borderTopColor: colors.border },
    pressed: { backgroundColor: colors.surfaceHover },
    text: { flex: 1, gap: 2 },
    label: { color: colors.fg, fontSize: type.body },
    detail: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  }),
);
