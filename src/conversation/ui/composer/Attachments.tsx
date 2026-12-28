import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatSize } from '../../../files/view';
import { useT, type TextKey } from '../../../i18n';
import { colors, radius, space, touch, type } from '../../../theme';
import { Glyph } from '../../../theme/Glyph';
import { themed, useTheme } from '../../../theme/store';
import { Button } from '../../../ui/common';
import { Appear } from '../../../ui/motion';
import type { AttachedFile, FileState } from '../../files';

const STATES: Record<FileState, TextKey> = {
  ready: 'native.composer.file_ready',
  saving: 'phone.ui.file_sending',
  saved: 'native.composer.file_saved',
  failed: 'native.composer.file_failed',
};

export function FileTiles({ files, onRemove }: { files: readonly AttachedFile[]; onRemove(file: AttachedFile): void }) {
  useTheme();
  const t = useT();
  if (!files.length) return null;
  return (
    <View accessibilityLabel={t('phone.ui.attachments')} style={styles.files}>
      {files.map((file, i) => (
        <FileTile key={i} file={file} onRemove={() => onRemove(file)} />
      ))}
    </View>
  );
}

function FileTile({ file, onRemove }: { file: AttachedFile; onRemove(): void }) {
  useTheme();
  const t = useT();
  const state = useSyncExternalStore(file.subscribe, file.getState);
  const size = formatSize(file.size);
  const says = t(STATES[state]);
  return (
    <View style={styles.file}>
      <Glyph name="file-text" color={colors.muted} size={16} />
      <View accessible accessibilityLabel={`${file.name}, ${size}, ${says}`} accessibilityLiveRegion="polite" style={styles.about}>
        <Text style={styles.name} numberOfLines={1} ellipsizeMode="middle">
          {file.name}
        </Text>
        <Text style={[styles.state, state === 'failed' && { color: colors.danger }]} numberOfLines={1}>{`${size} · ${says}`}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('phone.ui.file_remove', { name: file.name })} onPress={onRemove} style={({ pressed }) => [styles.remove, pressed && styles.pressed]}>
        <Glyph name="x" color={colors.muted} size={12} />
      </Pressable>
    </View>
  );
}

const TAKES_LONG_MS = 3000;

export function SendingLine({ files, onItsWay }: { files: readonly AttachedFile[]; onItsWay: boolean }) {
  useTheme();
  const t = useT();
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), TAKES_LONG_MS);
    return () => clearTimeout(timer);
  }, []);
  const subscribe = useCallback(
    (listener: () => void) => {
      const offs = files.map((file) => file.subscribe(listener));
      return () => offs.forEach((off) => off());
    },
    [files],
  );
  const saving = useSyncExternalStore(subscribe, () => files.find((file) => file.state === 'saving')?.name ?? null);
  if (!long || (saving === null && !onItsWay)) return null;
  return (
    <Text accessibilityLiveRegion="polite" style={styles.sending}>
      {saving === null ? t('native.center.sending') : t('native.composer.file_saving_long', { name: saving })}
    </Text>
  );
}

export function CameraRefusedLine() {
  useTheme();
  const t = useT();
  return (
    <View style={styles.notice}>
      <Text accessibilityRole="alert" style={styles.noticeText}>
        {t('native.composer.camera_refused')}
      </Text>
      <Button small icon="settings" label={t('native.voice.open_settings')} onPress={() => void Linking.openSettings().catch(() => undefined)} />
    </View>
  );
}

export function ImagesUnseenLine({ model, onChange }: { model: string; onChange?(): void }) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.notice}>
      <Text accessibilityLiveRegion="polite" style={styles.noticeText}>
        {t('native.composer.images_unseen', { model })}
      </Text>
      {onChange ? <Button small label={t('native.composer.change_model')} onPress={onChange} /> : null}
    </View>
  );
}

export function AttachMenu({ onPhoto, onImages, onFiles }: { onPhoto?(): void; onImages(): void; onFiles?(): void }) {
  useTheme();
  const t = useT();
  return (
    <Appear>
      <View style={styles.menu}>
        {onPhoto ? <MenuRow label={t('native.composer.take_photo')} onPress={onPhoto} /> : null}
        <MenuRow label={t('native.composer.attach_images')} onPress={onImages} />
        {onFiles ? <MenuRow label={t('phone.ui.attach_files')} onPress={onFiles} /> : null}
      </View>
    </Appear>
  );
}

function MenuRow({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Text style={styles.name}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    files: { gap: 4 },
    file: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch, paddingLeft: space.gap, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.well },
    about: { flex: 1, minWidth: 0 },
    name: { color: colors.fg, fontSize: type.tab },
    state: { color: colors.muted, fontSize: type.meta },
    remove: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center', borderRadius: radius.row },
    pressed: { backgroundColor: colors.surfaceHover },
    notice: { gap: 6, paddingHorizontal: 4, alignItems: 'flex-start' },
    noticeText: { color: colors.warning, fontSize: 12, lineHeight: 17 },
    sending: { color: colors.muted, fontSize: 12, paddingHorizontal: 4 },
    menu: { padding: 4, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    row: { minHeight: touch, justifyContent: 'center', paddingHorizontal: space.gap, borderRadius: radius.row },
  }),
);
