import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import type { DesktopLink } from '../controls/desktopLink';
import { colors, space } from '../theme';
import { Button } from '../ui/common';
import { Section } from '../screens/SettingsParts';
import { parseAuthStatus, type ProviderAuth } from './auth';
import { readConfig } from './desktopConfig';
import { Note, Row } from './parts';
import { themed, useTheme } from '../theme/store';

export function ProvidersSummary({ link, machine, onProfiles, onProviders }: { link: DesktopLink; machine: string; onProfiles?(): void; onProviders?(): void }) {
  useTheme();
  const t = useT();
  const [profiles, setProfiles] = useState<{ active: string | null; names: string[] } | null | 'unserved'>(null);
  const [auth, setAuth] = useState<ProviderAuth[] | null | 'unserved' | 'unreadable'>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      await readConfig(link, 'profiles').then(
        (state) => {
          if (!live) return;
          const value = state.value ?? {};
          const map = value.profiles && typeof value.profiles === 'object' ? (value.profiles as Record<string, unknown>) : {};
          setProfiles({ active: typeof value.active === 'string' ? value.active : null, names: Object.keys(map) });
        },
        () => live && setProfiles('unserved'),
      );
      // Read, then parse outside the read's handlers: an answer that can't be read says so instead
      // of rejecting with no one to catch it.
      const read = await link.request('get_auth_status').then(
        (data) => ({ ok: true as const, data }),
        () => ({ ok: false as const }),
      );
      if (!live) return;
      if (!read.ok) {
        setAuth('unserved');
        return;
      }
      let providers: ProviderAuth[];
      try {
        providers = parseAuthStatus(read.data).providers;
      } catch {
        setAuth('unreadable');
        return;
      }
      setAuth(providers);
    })();
    return () => {
      live = false;
    };
  }, [link]);

  const signIns = Array.isArray(auth) ? auth.filter((p) => p.configured).map((p) => `${p.provider} (${p.type})`) : [];
  return (
    <Section icon="bot" title={t('settings.models.providers.section')} description={t('native.settings.shell_on', { machine })}>
      {profiles === 'unserved' ? <Text style={styles.quiet}>{t('native.settings.profiles_unserved', { machine })}</Text> : null}
      {profiles && profiles !== 'unserved' ? (
        <>
          <Row label={t('settings.models.active_profile')} value={profiles.active ?? t('settings.models.none')} />
          <Row label={t('settings.models.profiles')} value={profiles.names.length ? profiles.names.join(', ') : '—'} />
        </>
      ) : null}
      {auth === 'unserved' ? <Text style={styles.quiet}>{t('native.settings.sign_ins_unserved', { machine })}</Text> : null}
      {auth === 'unreadable' ? <Text style={styles.quiet}>{t('native.settings.sign_ins_unreadable', { machine })}</Text> : null}
      {Array.isArray(auth) ? <Row label={t('settings.models.sign_ins')} value={signIns.length ? signIns.join(', ') : t('settings.models.none')} /> : null}
      <Note tone="info">{t('settings.models.providers.note')}</Note>
      <View style={styles.actions}>
        {onProfiles ? <Button small label={t('settings.models.manage_profiles')} onPress={onProfiles} /> : null}
        {onProviders ? <Button small icon="key-round" label={t('palette.commands.providers')} onPress={onProviders} /> : null}
      </View>
    </Section>
  );
}

const styles = themed(() => StyleSheet.create({
  quiet: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: space.gap, marginTop: space.gap, flexWrap: 'wrap' },
}));
