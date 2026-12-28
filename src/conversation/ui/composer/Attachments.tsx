import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatSize } from '../../../files/view';
import { useT, type TextKey } from '../../../i18n';
import { colors, radius, space, touch, type } from '../../../theme';
import { Glyph } from '../../../theme/Glyph';
import { Ico } from '../../../ui/Lucide';
import { themed, useTheme } from '../../../theme/store';
import { Button } from '../../../ui/common';
import { Appear } from '../../../ui/motion';
import type { AttachedFile, FileState } from '../../files';
import type { PickedImage } from '../images';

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

const CORNER = { top: 8, right: 8, bottom: 18, left: 18 };

export function ImageTiles({ images, onRemove }: { images: readonly PickedImage[]; onRemove(image: PickedImage): void }) {
  useTheme();
  const t = useT();
  if (!images.length) return null;
  return (
    <View style={styles.thumbs} accessibilityLabel={t('native.composer.images_to_send')}>
      {images.map((img, i) => (
        <View key={i} style={styles.thumbBox}>
          <Image source={{ uri: img.uri }} accessibilityLabel={t('native.conversation.image_n', { n: i + 1 })} style={styles.thumb} />
          <Text style={styles.badge}>{`#${i + 1}`}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('session.composer.remove_image', i + 1)} onPress={() => onRemove(img)} hitSlop={CORNER} style={styles.removeImage}>
            <Glyph name="x" color={colors.fg} size={10} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

export function AttachButton({ choices, open, disabled, plus = false, onPress }: { choices: boolean; open: boolean; disabled: boolean; plus?: boolean; onPress(): void }) {
  useTheme();
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(choices ? 'session.submit.attach_prompt' : 'native.composer.attach_images')}
      accessibilityState={choices ? { disabled, expanded: open } : { disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={10}
      style={({ pressed }) => [styles.attach, pressed && styles.pressed, disabled && styles.off]}
    >
      {plus ? <Ico name="plus" color={colors.muted} size={14} /> : <Glyph name="paperclip" color={colors.muted} size={14} />}
    </Pressable>
  );
}

export function PreparingLine({ onCancel }: { onCancel(): void }) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.preparing}>
      <Text accessibilityLiveRegion="polite" style={styles.preparingText}>
        {t('native.composer.attaching')}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('native.composer.attaching_cancel')} onPress={onCancel} hitSlop={14}>
        <Text style={styles.preparingCancel}>{t('session.dialogs.cancel')}</Text>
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
    thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    thumbBox: { width: 64, height: 64 },
    thumb: { width: 64, height: 64, borderRadius: 8, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.borderStrong },
    badge: { position: 'absolute', left: 3, bottom: 3, paddingHorizontal: 4, borderRadius: 4, overflow: 'hidden', fontFamily: type.monoFamily, fontSize: 10, color: colors.info, backgroundColor: colors.well },
    removeImage: { position: 'absolute', top: -6, right: -6, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.popover, borderWidth: 1, borderColor: colors.borderStrong },
    attach: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
    off: { opacity: 0.45 },
    preparing: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
    preparingText: { flexShrink: 1, color: colors.muted, fontSize: 12 },
    preparingCancel: { color: colors.accent, fontSize: 12, fontWeight: '600' },
    menu: { padding: 4, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    row: { minHeight: touch, justifyContent: 'center', paddingHorizontal: space.gap, borderRadius: radius.row },
  }),
);
