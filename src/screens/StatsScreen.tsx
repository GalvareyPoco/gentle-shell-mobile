import { useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useLanguage, useT } from '../i18n';
import { pickSession, USAGE_TEXT } from '../controls/stats';
import { useDesktopLink } from '../controls/useDesktopLink';
import type { RelayClient } from '../relay/client';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import { colors, space } from '../theme';
import { EmptyState, styles as common } from '../ui/common';
import { OverlayScreen } from '../ui/OverlayScreen';
import { Segmented } from '../ui/Segmented';
import { UsageFooter, useStatsReader } from '../usage/UsageSheet';
import { TABS, usageChrome, UsageView, type UsageTab } from '../usage/UsageView';
import { themed, useTheme } from '../theme/store';

export function StatsScreen({ tab }: { tab?: UsageTab } = {}) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const readable = machines.filter((m) => m.state === 'connected' && m.sessions.length > 0 && fleet.client(m.machine.id));
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = readable.find((m) => m.machine.id === chosen) ?? readable[0];
  if (!machines.length) {
    return (
      <View style={common.screen}>
        <EmptyState icon="chart" title={t('native.machines.none')} body={t('native.usage.add_machine')} />
      </View>
    );
  }
  const others = machines.filter((m) => !readable.includes(m));
  return (
    <View style={common.screen}>
      <View style={styles.top}>
        {readable.length ? (
          <Segmented label={t('phone.ui.details_machine')} segments={readable.map((m) => ({ value: m.machine.id, label: m.machine.name, icon: 'server' as const }))} value={shown?.machine.id ?? null} onChange={setChosen} />
        ) : null}
        {others.map((m) => (
          <Text key={m.machine.id} style={[styles.hint, styles.other]}>
            {m.state === 'connected' ? t('native.usage.open_session', { name: m.machine.name }) : t('native.usage.not_reachable', { name: m.machine.name })}
          </Text>
        ))}
      </View>
      {shown ? <MachineUsage key={shown.machine.id} client={fleet.client(shown.machine.id)!} session={pickSession(shown.sessions)!.id} tab={tab} /> : null}
    </View>
  );
}

export function StatsOverlay({ top, bottom, onClose }: { top: number; bottom: number; onClose(): void }) {
  useTheme();
  useLanguage();
  const [tab, setTab] = useState<UsageTab>('subscription');
  return (
    <OverlayScreen
      icon="gauge"
      title={USAGE_TEXT.title}
      subtitle={tab === 'subscription' ? USAGE_TEXT.subtitleSubscription : USAGE_TEXT.subtitleStats}
      top={top}
      bottom={bottom}
      onClose={onClose}
      toolbar={<Segmented<UsageTab> label={USAGE_TEXT.title} segments={TABS} value={tab} onChange={setTab} />}
    >
      <StatsScreen tab={tab} />
    </OverlayScreen>
  );
}

function MachineUsage({ client, session, tab: framed }: { client: RelayClient; session: string; tab?: UsageTab }) {
  useTheme();
  // The session asked first stays the one asked while this machine is shown.
  const link = useDesktopLink(client, session);
  const reader = useStatsReader(link);
  const entry = useSyncExternalStore(reader.subscribe, reader.snapshot);
  const [own, setTab] = useState<UsageTab>('subscription');
  const tab = framed ?? own;
  const { subtitle, status } = usageChrome(tab, entry);
  return (
    <View style={styles.fill}>
      {framed ? null : (
        <View style={styles.tabs}>
          <Segmented<UsageTab> label={USAGE_TEXT.title} segments={TABS} value={tab} onChange={setTab} />
          <Text style={styles.hint}>{subtitle}</Text>
        </View>
      )}
      <View style={styles.fill}>
        <UsageView reader={reader} entry={entry} tab={tab} />
      </View>
      <View style={styles.footer}>
        <UsageFooter reader={reader} tab={tab} status={status} />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  top: { gap: 8, paddingHorizontal: space.section, paddingTop: space.section },
  tabs: { gap: 8, paddingHorizontal: space.section, paddingTop: 12 },
  hint: { color: colors.muted, fontSize: 12 },
  other: { paddingHorizontal: space.inset },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.section, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
}));
