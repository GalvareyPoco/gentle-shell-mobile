import { useEffect, useState } from 'react';

import { useLanguage, useT } from '../i18n';
import { LANGUAGES } from '../i18n/locale';
import { Section } from '../screens/SettingsParts';
import { useTheme } from '../theme/store';
import { recognizerLocales, type RecognizerLocales } from '../voice/locale';
import { MicIcon } from '../voice/MicIcon';
import { loadRecognizer } from '../voice/native';
import { appVoiceSettings, useVoicePrefs, type VoiceSettings } from '../voice/settings';
import { recognizerSupport } from '../voice/support';
import { Choice, Note, Setting, Switch } from './parts';

const LOCALES_MS = 5_000;
const MAX_OTHERS = 4;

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

const primary = (tag: string) => tag.replace(/_/g, '-').split('-')[0]!.toLowerCase();

export function VoiceSection({ settings: given }: { settings?: VoiceSettings }) {
  useTheme();
  const t = useT();
  const ui = useLanguage();
  const settings = given ?? appVoiceSettings();
  const prefs = useVoicePrefs(settings);
  const [support] = useState(() => recognizerSupport());
  const [known, setKnown] = useState<RecognizerLocales | null>(null);
  useEffect(() => {
    const module = loadRecognizer();
    if (!module || !support.available) return;
    let live = true;
    void recognizerLocales(module, support.onDevice ? 'on-device' : 'network', LOCALES_MS).then((answer) => live && setKnown(answer));
    return () => {
      live = false;
    };
  }, [support]);
  const installed = new Set((known?.installed ?? []).map(primary));
  const others = [...installed].filter((code) => !LANGUAGES.some((l) => l.code === code)).sort().slice(0, MAX_OTHERS);
  const languages = [...LANGUAGES.map((l) => l.code as string), ...others];
  const options = [
    { value: 'app', label: t('native.settings.voice.language_app') },
    ...languages.map((code) => {
      const name = languageName(code, ui);
      return { value: code, label: installed.has(code) ? t('native.settings.voice.language_installed', { name }) : name };
    }),
  ];
  const languageLabel = t('native.settings.voice.language');
  const label = t('native.settings.voice.network');
  return (
    <Section icon="settings" art={(color) => <MicIcon listening={false} color={color} />} title={t('native.settings.voice.section')} description={t('native.settings.voice.description')}>
      <Setting label={languageLabel} hint={t('native.settings.voice.language_hint')}>
        <Choice label={languageLabel} options={options} value={options.some((o) => o.value === prefs.language) ? prefs.language : 'app'} onChange={(code) => void settings.setLanguage(code)} />
      </Setting>
      <Setting label={label} hint={t('native.settings.voice.network_hint')}>
        <Switch label={label} value={prefs.networkFallback} onChange={(on) => void settings.setNetworkFallback(on)} />
      </Setting>
      {!support.available ? (
        <Note tone="warning">{t('native.settings.voice.unavailable')}</Note>
      ) : support.onDevice ? (
        <Note tone="info">{t('native.settings.voice.on_device')}</Note>
      ) : (
        <Note tone="warning">{t('native.settings.voice.no_on_device')}</Note>
      )}
    </Section>
  );
}
