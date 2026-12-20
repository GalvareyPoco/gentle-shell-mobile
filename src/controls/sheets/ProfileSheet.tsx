import { useContext, useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { useT } from '../../i18n';
import { colors } from '../../theme';
import { IslandSheet } from '../IslandSheet';
import { useWriteCancel } from '../useWriteCancel';
import { EditProfilesContext } from '../../shell/EditProfilesContext';
import { Button } from '../../ui/common';
import { ControlWriteError, type ProfileList, type SessionControls } from '../controls';
import { Hint, message, Option, styles } from './parts';
import { themed, useTheme } from '../../theme/store';

type Tone = 'info' | 'good' | 'bad';

export function notesText(notes: readonly { text: string }[]): string {
  return notes
    .map((n) => n.text.trim())
    .filter(Boolean)
    .join(' ');
}

const TONE: Record<Tone, string> = themed(() => ({ info: colors.muted, good: colors.success, bad: colors.error }));

export function ProfileSheet({ controls, list, current, onClose }: { controls: SessionControls; list: ProfileList; current: string | null; onClose(): void }) {
  useTheme();
  const t = useT();
  const [busy, setBusy] = useState(false);
  // Closing the sheet cancels an apply still waiting for the session: it never applies late.
  const cancel = useWriteCancel();
  const [say, setSay] = useState<{ text: string; tone: Tone } | null>(null);
  const [confirm, setConfirm] = useState<{ name: string; title: string; message: string; token: string } | null>(null);
  const editProfiles = useContext(EditProfilesContext);

  useEffect(() => {
    void controls.readProfiles();
  }, [controls]);

  const apply = async (name: string, confirmation?: string) => {
    setBusy(true);
    setConfirm(null);
    setSay({ text: t('native.profile.applying', { name }), tone: 'info' });
    try {
      const result = await controls.applyProfile(name, confirmation, cancel());
      if (result.status === 'confirm') {
        setSay(null);
        setConfirm({ name, title: result.title, message: result.message, token: result.token });
      } else if (result.status === 'applied') {
        setSay({ text: notesText(result.notes) || t('native.profile.applied', { name }), tone: 'good' });
      } else {
        const failed = result.notes.some((n) => n.level !== 'info');
        setSay({ text: notesText(result.notes) || t('native.profile.not_applied_by_shell', { name }), tone: failed ? 'bad' : 'info' });
      }
    } catch (e) {
      setSay({ text: e instanceof ControlWriteError && e.failure !== 'refused' ? e.message : t('native.profile.not_applied', { name, error: message(e) }), tone: 'bad' });
    }
    setBusy(false);
  };

  let body;
  if (confirm) {
    body = (
      <>
        <Text style={styles.title}>{confirm.title}</Text>
        {confirm.message.split('\n').map((line, i) => (
          <Text key={i} style={styles.muted}>
            {line}
          </Text>
        ))}
        <View style={styles.acts}>
          <View style={{ flex: 1 }}>
            <Button label={t('session.dialogs.cancel')} onPress={() => setConfirm(null)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button kind="primary" label={t('profiles.confirm.apply')} disabled={busy} onPress={() => apply(confirm.name, confirm.token)} />
          </View>
        </View>
      </>
    );
  } else if (list.unavailable) {
    body = <Hint>{list.unavailable}</Hint>;
  } else if (!list.names.length) {
    body = <Hint>{t('native.profile.none')}</Hint>;
  } else {
    body = list.names.map((name) => <Option key={name} title={name} detail={list.summary[name]} on={name === current} disabled={busy} onPress={() => apply(name)} />);
  }
  return (
    <IslandSheet title={t('settings.models.profiles')} onClose={onClose}>
      {body}
      {editProfiles && !confirm ? (
        <Button
          label={t('native.profile.edit')}
          onPress={() => {
            onClose();
            editProfiles();
          }}
        />
      ) : null}
      {say && !confirm ? (
        <Text accessibilityRole={say.tone === 'bad' ? 'alert' : 'text'} style={[styles.muted, { color: TONE[say.tone] }]}>
          {say.text}
        </Text>
      ) : null}
    </IslandSheet>
  );
}
