import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../i18n';
import { Markdown } from '../markdown/Markdown';
import { LinkSheet } from '../terminal/ui/LinkSheet';
import { alpha, colors, radius, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { formatSize } from '../ui/size';
import { useInstallStep } from './app';
import { releasePage, type AppRelease } from './appRelease';
import type { AppUpdates } from './appUpdates';
import type { AppInstaller, InstallStep } from './installer';

const APP_NAME = 'Gentle Shell Mobile';

export interface UpdateSheets {
  open: boolean;
  showNotes(release: AppRelease): void;
  openLink(url: string): void;
  drawn: ReactNode;
}

export function useUpdateSheets(): UpdateSheets {
  const t = useT();
  const [notes, setNotes] = useState<AppRelease | null>(null);
  const [link, setLink] = useState<{ url: string; found?: string } | null>(null);
  return {
    open: notes !== null || link !== null,
    showNotes: setNotes,
    openLink: (url) => setLink({ url }),
    drawn: (
      <>
        {notes ? (
          <BottomSheet title={t('settings.updates.notes.section')} onClose={() => setNotes(null)}>
            <Markdown text={notesText(notes, t('settings.updates.notes.empty'), t('settings.updates.notes.shortened'))} onLink={(url) => setLink({ url, found: t('native.app_update.notes_had') })} />
          </BottomSheet>
        ) : null}
        {link ? <LinkSheet url={link.url} found={link.found} onClose={() => setLink(null)} /> : null}
      </>
    ),
  };
}

function notesText({ notes, notesCut }: AppRelease, none: string, shortened: string): string {
  if (!notes.trim()) return none;
  return notesCut ? `${notes}${shortened}` : notes;
}

export interface AppUpdateCardProps {
  updates: AppUpdates;
  release: AppRelease;
  skipError: string | null;
  sheets: UpdateSheets;
  onLater?(): void;
}

const IN_HAND: ReadonlySet<InstallStep['kind']> = new Set<InstallStep['kind']>(['downloading', 'checking', 'opening']);

export function AppUpdateCard({ updates, release, skipError, sheets, onLater }: AppUpdateCardProps) {
  useTheme();
  const t = useT();
  const step = useInstallStep(updates, release);
  const { installer } = updates;
  const waits = !IN_HAND.has(step.kind);
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ico name="arrow-up" color={colors.accent} size={14} />
        <Text style={styles.title}>{`${APP_NAME} ${release.version} ${t('settings.updates.card.available')}`}</Text>
      </View>
      <Text style={styles.quiet}>{`${t('settings.updates.card.you_have')} ${updates.build?.version ?? ''} · ${formatSize(release.apk.size)}`}</Text>
      <StepLine step={step} release={release} />
      {skipError ? <Problem text={skipError} /> : null}
      <View style={styles.buttons}>
        <Button small label={t('settings.updates.notes.section')} onPress={() => sheets.showNotes(release)} />
        <Button small label={t('native.app_update.github')} onPress={() => sheets.openLink(releasePage(release.version))} />
        {onLater && waits ? <Button small label={t('command_center.later')} onPress={onLater} /> : null}
        {waits ? <Button small label={t('settings.updates.card.skip')} onPress={() => void updates.skip(release.version)} /> : null}
        {installer ? <StepButton step={step} updates={updates} installer={installer} release={release} /> : null}
      </View>
    </View>
  );
}

function StepButton({ step, updates, installer, release }: { step: InstallStep; updates: AppUpdates; installer: AppInstaller; release: AppRelease }) {
  const t = useT();
  const download = () => void updates.download(release);
  const install = () => void installer.install(release);
  switch (step.kind) {
    case 'none':
      return <Button small kind="primary" icon="arrow-down" label={t('native.app_update.download')} onPress={download} />;
    case 'downloading':
      return <Button small label={t('session.dialogs.cancel')} onPress={() => void installer.cancel()} />;
    case 'ready':
      return <Button small kind="primary" label={t('native.app_update.install')} onPress={install} />;
    case 'permission':
      return <Button small kind="primary" label={t('native.app_update.allow')} onPress={() => void installer.allow(release)} />;
    case 'failed':
      return <Button small kind="primary" icon="refresh-cw" label={t('native.app_update.retry')} onPress={step.kept ? install : download} />;
    default:
      return null;
  }
}

function StepLine({ step, release: { version, apk } }: { step: InstallStep; release: AppRelease }) {
  useTheme();
  const t = useT();
  const say = (key: TextKey) => <Text style={styles.quiet}>{t(key)}</Text>;
  switch (step.kind) {
    case 'downloading': {
      const percent = Math.min(100, Math.floor((step.done / apk.size) * 100));
      return (
        <>
          <Text style={styles.quiet}>{t('native.app_update.progress', { version, percent, size: formatSize(apk.size) })}</Text>
          <View accessible accessibilityRole="progressbar" accessibilityLabel={t('settings.updates.app.downloading')} accessibilityValue={{ min: 0, max: 100, now: percent }} style={styles.track}>
            <View style={[styles.done, { width: `${percent}%` }]} />
          </View>
        </>
      );
    }
    case 'checking':
      return say('native.app_update.checking');
    case 'opening':
      return say('native.app_update.opening');
    case 'ready':
      return say(`native.app_update.${step.why ?? 'ready'}`);
    case 'permission':
      return say(step.refused ? 'native.app_update.not_allowed' : 'native.app_update.permission');
    case 'failed':
      return <Problem text={t(`native.app_update.failure.${step.reason}`)} />;
    default:
      return null;
  }
}

function Problem({ text }: { text: string }) {
  useTheme();
  return (
    <Text accessibilityRole="alert" style={styles.error}>
      {text}
    </Text>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    card: { padding: space.inset, gap: space.gap, borderRadius: radius.row, backgroundColor: alpha(colors.accent, 0.1) },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    title: { flex: 1, color: colors.fg, fontSize: type.body, fontWeight: '500' },
    quiet: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    error: { color: colors.danger, fontSize: 12, lineHeight: 17 },
    track: { height: 4, borderRadius: 2, backgroundColor: colors.well, overflow: 'hidden' },
    done: { height: '100%', borderRadius: 2, backgroundColor: colors.accent },
    buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.inset },
  }),
);
