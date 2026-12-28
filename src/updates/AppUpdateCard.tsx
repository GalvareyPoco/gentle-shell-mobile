import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { Markdown } from '../markdown/Markdown';
import { LinkSheet } from '../terminal/ui/LinkSheet';
import { alpha, colors, radius, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { formatSize } from '../ui/size';
import type { AppRelease } from './appRelease';
import type { AppUpdates } from './appUpdates';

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

export function AppUpdateCard({ updates, release, skipError, sheets, onLater }: AppUpdateCardProps) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ico name="arrow-up" color={colors.accent} size={14} />
        <Text style={styles.title}>{`${APP_NAME} ${release.version} ${t('settings.updates.card.available')}`}</Text>
      </View>
      <Text style={styles.quiet}>{`${t('settings.updates.card.you_have')} ${updates.build?.version ?? ''} · ${formatSize(release.apk.size)}`}</Text>
      {skipError ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {skipError}
        </Text>
      ) : null}
      <View style={styles.buttons}>
        <Button small label={t('settings.updates.notes.section')} onPress={() => sheets.showNotes(release)} />
        {onLater ? <Button small label={t('command_center.later')} onPress={onLater} /> : null}
        <Button small label={t('settings.updates.card.skip')} onPress={() => void updates.skip(release.version)} />
        <Button small kind="primary" icon="arrow-down" label={t('native.app_update.download')} onPress={() => updates.installer.download(release, { openLink: sheets.openLink })} />
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    card: { padding: space.inset, gap: space.gap, borderRadius: radius.row, backgroundColor: alpha(colors.accent, 0.1) },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    title: { flex: 1, color: colors.fg, fontSize: type.body, fontWeight: '500' },
    quiet: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    error: { color: colors.danger, fontSize: 12, lineHeight: 17 },
    buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.inset },
  }),
);
