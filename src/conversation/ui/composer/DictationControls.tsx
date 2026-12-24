import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../../../i18n';
import { baseKey, useNativeKeys } from '../../../shell/keys';
import { colors } from '../../../theme';
import { Glyph } from '../../../theme/Glyph';
import { PetalPulse } from '../../../theme/live';
import { themed, useTheme } from '../../../theme/store';
import { Button } from '../../../ui/common';
import type { DictationNotice, NoticeDetail } from '../../../voice/dictation';
import { MicIcon } from '../../../voice/MicIcon';
import type { DictationControl } from '../../../voice/useDictation';

const NOTICE_TEXT: Record<DictationNotice, TextKey> = {
  denied: 'native.voice.denied',
  'on-device-unavailable': 'native.voice.on_device_unavailable',
  'on-device-language': 'native.voice.on_device_language',
  'on-device-download': 'native.voice.on_device_download',
  'model-missing': 'native.voice.model_missing',
  'no-words': 'native.voice.no_words',
  downloading: 'native.voice.downloading',
  downloaded: 'native.voice.downloaded',
  'download-scheduled': 'native.voice.download_scheduled',
  'download-dialog': 'native.voice.download_dialog',
  'download-failed': 'native.voice.download_failed',
  'no-speech': 'session.voice.error.no_speech',
  network: 'native.voice.network',
  language: 'native.voice.language',
  busy: 'native.voice.busy',
  capture: 'session.voice.error.capture_failed',
  'voice-model-missing': 'native.voice.voice_model_missing',
  'voice-model-failed': 'native.voice.voice_model_failed',
  failed: 'native.voice.failed',
};

/** Esc from a hardware keyboard cancels: the keys module catches it only while dictating. */
export function useEscapeCancels(dictation: DictationControl): void {
  const dictating = dictation.state !== 'idle';
  useNativeKeys(
    (e) => {
      if (!dictating || baseKey(e.nativeEvent) !== 'escape') return;
      e.stopPropagation();
      dictation.cancel();
    },
    { paletteKeys: dictating },
  );
}

export function MicButton({ dictation, disabled }: { dictation: DictationControl; disabled: boolean }) {
  useTheme();
  const t = useT();
  const dictating = dictation.state !== 'idle';
  const listening = dictation.state === 'starting' || dictation.state === 'listening';
  const off = disabled || dictation.state === 'stopping' || dictation.state === 'transcribing';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={listening ? t('session.voice.stop_tooltip') : t('session.voice.tooltip')}
      accessibilityState={{ disabled: off, busy: dictating }}
      disabled={off}
      onPress={dictation.toggle}
      hitSlop={10}
      style={({ pressed }) => [styles.control, pressed && styles.pressed, off && styles.off]}
    >
      <MicIcon listening={dictating} color={dictating ? colors.danger : colors.muted} />
    </Pressable>
  );
}

export function DictationLine({ transcribing, onCancel }: { transcribing: boolean; onCancel(): void }) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.line}>
      <PetalPulse size={12} />
      <Text style={styles.lineText}>{transcribing ? t('native.voice.transcribing') : t('session.voice.listening')}</Text>
      <View style={styles.spacer} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('native.voice.cancel')} onPress={onCancel} hitSlop={10} style={({ pressed }) => [styles.control, pressed && styles.pressed]}>
        <Glyph name="x" color={colors.muted} size={12} />
      </Pressable>
    </View>
  );
}

function noticeKey(notice: DictationNotice, detail: NoticeDetail | null): TextKey {
  if (notice === 'on-device-language' && detail?.language) return 'native.voice.on_device_language_named';
  if (notice === 'no-words' && detail?.download) return 'native.voice.no_words_download';
  return NOTICE_TEXT[notice];
}

export function DictationNoticeLine({ notice, dictation }: { notice: DictationNotice; dictation?: Pick<DictationControl, 'detail' | 'download' | 'allowNetwork'> }) {
  useTheme();
  const t = useT();
  const detail = dictation?.detail ?? null;
  const language = detail?.language ?? '';
  const askNetwork = () =>
    Alert.alert(t('native.voice.allow_network_title'), t('native.voice.allow_network_confirm'), [
      { text: t('native.voice.allow_network_cancel'), style: 'cancel' },
      { text: t('native.voice.allow_network_ok'), onPress: () => dictation?.allowNetwork() },
    ]);
  return (
    <View style={styles.notice}>
      <Text accessibilityRole="alert" style={styles.noticeText}>
        {t(noticeKey(notice, detail), { language })}
      </Text>
      {notice === 'denied' ? <Button small icon="settings" label={t('native.voice.open_settings')} onPress={() => void Linking.openSettings().catch(() => undefined)} /> : null}
      {detail?.download ? <Button small label={t('native.voice.download', { language: detail.download })} onPress={() => dictation?.download()} /> : null}
      {detail?.network && dictation ? <Button small icon="settings" label={t('native.voice.allow_network')} onPress={askNetwork} /> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  control: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  pressed: { backgroundColor: colors.surfaceHover },
  off: { opacity: 0.45 },
  spacer: { flex: 1, minWidth: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  lineText: { color: colors.muted, fontSize: 12 },
  notice: { gap: 6, paddingHorizontal: 4, alignItems: 'flex-start' },
  noticeText: { color: colors.warning, fontSize: 12, lineHeight: 17 },
}));
