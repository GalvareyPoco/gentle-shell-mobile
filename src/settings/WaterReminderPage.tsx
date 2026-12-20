import { ScrollView, StyleSheet, View } from 'react-native';

import { appHydration, useReminder, useReminderNotice, type HydrationClock } from '../hydration';
import { Droplets } from '../hydration/Droplets';
import { INTERVALS, labelKey } from '../hydration/reminder';
import { useT } from '../i18n';
import { Options, Stacked } from '../screens/AppearancePage';
import { Section } from '../screens/SettingsParts';
import { space } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button, styles as common } from '../ui/common';
import { Note, Setting, Switch } from './parts';

export function WaterReminderPage({ clock: given }: { clock?: HydrationClock }) {
  useTheme();
  const t = useT();
  const clock = given ?? appHydration();
  const reminder = useReminder(clock);
  const every = t('settings.notifications.hydration.every');
  return (
    <ScrollView style={common.screen} contentContainerStyle={styles.page}>
      <Section icon="bell" art={(color) => <Droplets color={color} size={14} />} title={t('settings.notifications.hydration.section')}>
        <Setting label={t('settings.notifications.hydration.reminder')} hint={t('settings.notifications.hydration.hint')}>
          <Switch label={t('settings.notifications.hydration.reminder')} value={reminder.enabled} onChange={(enabled) => void clock.set({ ...reminder, enabled })} />
        </Setting>
        <Stacked label={every}>
          <Options
            label={every}
            options={INTERVALS.map((m) => ({ value: String(m), label: t(labelKey(m)) }))}
            value={String(reminder.everyMinutes)}
            disabled={!reminder.enabled}
            onChange={(m) => void clock.set({ ...reminder, everyMinutes: Number(m) })}
          />
        </Stacked>
        <View style={styles.actions}>
          <Button small label={t('settings.notifications.hydration.show_now')} onPress={() => clock.show()} />
        </View>
      </Section>
      {reminder.enabled ? <WhenClosed clock={clock} /> : null}
    </ScrollView>
  );
}

function WhenClosed({ clock }: { clock: HydrationClock }) {
  useTheme();
  const t = useT();
  const { permission, busy } = useReminderNotice(clock);
  return (
    <Section icon="bell" title={t('native.hydration.closed')}>
      {permission === 'granted' ? <Note tone="info">{t('native.hydration.closed_on')}</Note> : null}
      {permission === 'undetermined' ? (
        <>
          <Note tone="info">{t('native.hydration.closed_ask')}</Note>
          <View style={styles.actions}>
            <Button small icon="bell" label={t('native.hydration.allow')} disabled={busy} onPress={() => void clock.allowNotifications()} />
          </View>
        </>
      ) : null}
      {permission === 'denied' ? <Note tone="warning">{t('native.hydration.closed_denied')}</Note> : null}
      {permission === null ? <Note tone="info">{t('native.hydration.closed_unavailable')}</Note> : null}
    </Section>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    page: { padding: space.section, gap: space.section },
    actions: { flexDirection: 'row', gap: space.gap, marginTop: space.gap },
  }),
);
