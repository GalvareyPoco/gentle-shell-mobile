import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { Section } from '../screens/SettingsParts';
import { colors, space } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { appUpdates, useAppUpdate } from '../updates/app';
import { AppUpdateCard, useUpdateSheets } from '../updates/AppUpdateCard';
import type { AppUpdates } from '../updates/appUpdates';
import { Note, Row, Setting, Switch } from './parts';

export function AppUpdateSection({ updates: given }: { updates?: AppUpdates }) {
  useTheme();
  const t = useT();
  const [updates] = useState(() => given ?? appUpdates());
  const { automatic, checking, outcome, release, skipping, skipError } = useAppUpdate(updates);
  const sheets = useUpdateSheets();
  const { build } = updates;
  if (!build) return null;
  const version = build.release ? build.version : `${build.version} (${t('settings.updates.app.development_build')})`;
  return (
    <Section icon="info" title={t('settings.updates.app.section')}>
      <Row label={t('settings.updates.app.version')} value={version} />
      {build.release ? (
        <>
          <Setting label={t('native.app_update.automatic')} hint={t('native.app_update.automatic_hint')}>
            <Switch label={t('native.app_update.automatic')} value={automatic} onChange={(on) => void updates.setAutomatic(on)} />
          </Setting>
          {checking ? <Text style={styles.quiet}>{t('settings.updates.app.checking')}</Text> : null}
          {outcome === 'latest' ? <Note tone="success">{t('settings.updates.app.up_to_date')}</Note> : null}
          {outcome === 'failed' ? <Note tone="danger">{t('native.app_update.failed')}</Note> : null}
          {release && skipping ? <Note tone="info">{`${t('settings.updates.app.skipping_prefix')} ${release.version}. ${t('settings.updates.app.skipping_suffix')}`}</Note> : null}
          {release && !skipping ? <AppUpdateCard updates={updates} release={release} skipError={skipError} sheets={sheets} /> : null}
          <View style={styles.actions}>
            <Button small icon="refresh-cw" label={t('settings.updates.check')} disabled={checking} onPress={() => void updates.check()} />
          </View>
        </>
      ) : (
        <Note tone="info">{t('settings.updates.app.dev_checks_off')}</Note>
      )}
      {sheets.drawn}
    </Section>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    quiet: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    actions: { flexDirection: 'row', gap: space.gap, marginTop: space.gap },
  }),
);
