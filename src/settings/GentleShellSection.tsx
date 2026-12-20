import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { t as translate, useT } from '../i18n';
import { linkFailure, type DesktopLink } from '../controls/desktopLink';
import { colors, space } from '../theme';
import { styles as common } from '../ui/common';
import { Section } from '../screens/SettingsParts';
import { Chip, Note, Row } from './parts';
import { parseShellStatus, statusRows, warns, type ShellStatus } from './shellStatus';
import { themed, useTheme } from '../theme/store';

type Read = { kind: 'reading' } | { kind: 'ok'; status: ShellStatus } | { kind: 'unserved' } | { kind: 'failed'; message: string };

export function GentleShellSection({ link, machine }: { link: DesktopLink; machine: string }) {
  useTheme();
  const t = useT();
  const [read, setRead] = useState<Read>({ kind: 'reading' });
  useEffect(() => {
    let live = true;
    link.request('get_status').then(
      (data) => {
        if (!live) return;
        try {
          setRead({ kind: 'ok', status: parseShellStatus(data) });
        } catch (e) {
          setRead({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
        }
      },
      (error) => {
        if (!live) return;
        const failure = linkFailure(error, link);
        setRead(failure.kind === 'failed' ? { kind: 'failed', message: failure.message } : failure.kind === 'unserved' ? { kind: 'unserved' } : { kind: 'failed', message: translate('native.settings.not_connected', { machine }) });
      },
    );
    return () => {
      live = false;
    };
  }, [link, machine]);

  return (
    <Section icon="square-terminal" title="Gentle Shell" description={t('native.settings.shell_description', { machine })}>
      {read.kind === 'reading' ? <Text style={styles.quiet}>{t('settings.reading')}</Text> : null}
      {read.kind === 'unserved' ? <Text style={styles.quiet}>{t('native.settings.shell_unserved', { machine })}</Text> : null}
      {read.kind === 'failed' ? <Note tone="danger">{t('native.settings.shell_failed', { error: read.message })}</Note> : null}
      {read.kind === 'ok' ? (
        <>
          <View style={styles.head}>
            <Text style={common.eyebrow}>{t('settings.general.status.section')}</Text>
            {warns(read.status) ? <Chip label={t('settings.general.status.needs_attention')} tone="warning" /> : <Chip label={t('settings.general.status.ok')} tone="success" />}
          </View>
          {warns(read.status) ? <Text style={styles.quiet}>{t('settings.general.status.doctor_hint')}</Text> : null}
          {statusRows(read.status).map(([label, value]) => (
            <Row key={label} label={label} value={value} />
          ))}
        </>
      ) : null}
      <Note tone="info">{t('native.settings.shell_local_files', { machine })}</Note>
    </Section>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingTop: space.gap, paddingBottom: 4 },
  quiet: { color: colors.muted, fontSize: 12, lineHeight: 17 },
}));
