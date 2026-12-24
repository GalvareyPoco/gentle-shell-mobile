import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../../../i18n';
import { baseKey, useNativeKeys } from '../../../shell/keys';
import { colors } from '../../../theme';
import { Glyph } from '../../../theme/Glyph';
import { themed, useTheme } from '../../../theme/store';
import { Button } from '../../../ui/common';
import type { DictationNotice, DictationState, NoticeDetail } from '../../../voice/dictation';
import type { LevelSource } from '../../../voice/levels';
import { MicIcon } from '../../../voice/MicIcon';
import type { DictationControl } from '../../../voice/useDictation';
import { VoiceWaveform } from './VoiceWaveform';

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

function Elapsed({ running }: { running: boolean }) {
  useTheme();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const since = Date.now();
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - since) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return (
    <Text numberOfLines={1} style={styles.elapsed}>
      {`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}
    </Text>
  );
}

export function DictationLine({ state, levels, onCancel }: { state: DictationState; levels: LevelSource; onCancel(): void }) {
  useTheme();
  const t = useT();
  const transcribing = state === 'transcribing';
  const phase = state === 'starting' || state === 'listening' ? state : 'settling';
  return (
    <View testID="dictation-line" style={styles.line}>
      <View style={styles.wave}>
        {transcribing ? null : (
          <Text numberOfLines={1} style={styles.spoken}>
            {t('session.voice.listening')}
          </Text>
        )}
        <VoiceWaveform levels={levels} phase={phase} />
      </View>
      {transcribing ? (
        <Text numberOfLines={1} style={styles.lineText}>
          {t('native.voice.transcribing')}
        </Text>
      ) : (
        <Elapsed key={state === 'starting' ? 'starting' : 'running'} running={state === 'listening'} />
      )}
      <Pressable accessibilityRole="button" accessibilityLabel={t('native.voice.cancel')} onPress={onCancel} style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}>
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
  line: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', width: '100%', maxWidth: 480, height: 44, gap: 8, paddingLeft: 4 },
  lineText: { flexShrink: 1, color: colors.muted, fontSize: 12 },
  wave: { flex: 1, minWidth: 0, flexDirection: 'row' },
  spoken: { ...StyleSheet.absoluteFill, color: 'transparent', fontSize: 12 },
  elapsed: { minWidth: 28, textAlign: 'right', color: colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  cancel: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  notice: { gap: 6, paddingHorizontal: 4, alignItems: 'flex-start' },
  noticeText: { color: colors.warning, fontSize: 12, lineHeight: 17 },
}));
