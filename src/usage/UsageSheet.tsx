import { useEffect, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '../i18n';
import type { DesktopLink } from '../controls/desktopLink';
import { USAGE_TEXT } from '../controls/stats';
import { StatsReader } from '../controls/statsReader';
import { colors } from '../theme';
import { Button } from '../ui/common';
import { OverlayScreen } from '../ui/OverlayScreen';
import { Segmented } from '../ui/Segmented';
import { TABS, usageChrome, UsageView, type UsageTab } from './UsageView';
import { themed, useTheme } from '../theme/store';

export function useStatsReader(link: DesktopLink): StatsReader {
  const [reader] = useState(() => new StatsReader(link.relay, link.session, link));
  useEffect(() => () => reader.stop(), [reader]);
  return reader;
}

export function UsageFooter({ reader, tab, status }: { reader: StatsReader; tab: UsageTab; status: string }) {
  useTheme();
  useLanguage();
  const entry = useSyncExternalStore(reader.subscribe, reader.snapshot);
  return (
    <>
      <Text style={styles.status} numberOfLines={1}>
        {status}
      </Text>
      <Button
        kind="primary"
        small
        icon="refresh-cw"
        label={USAGE_TEXT.refresh}
        disabled={tab === 'subscription' ? entry.loading : entry.statsLoading}
        onPress={() => void (tab === 'subscription' ? reader.load(true) : reader.loadStats())}
      />
    </>
  );
}

export function UsageSheet({ link, top, bottom, onClose }: { link: DesktopLink; top: number; bottom: number; onClose(): void }) {
  useTheme();
  useLanguage();
  const reader = useStatsReader(link);
  const entry = useSyncExternalStore(reader.subscribe, reader.snapshot);
  const [tab, setTab] = useState<UsageTab>('subscription');
  const { subtitle, status } = usageChrome(tab, entry);
  return (
    <OverlayScreen
      icon="gauge"
      title={USAGE_TEXT.title}
      subtitle={subtitle}
      top={top}
      bottom={bottom}
      onClose={onClose}
      toolbar={<Segmented<UsageTab> label={USAGE_TEXT.title} segments={TABS} value={tab} onChange={setTab} />}
      footer={<UsageFooter reader={reader} tab={tab} status={status} />}
    >
      <View style={styles.fill}>
        <UsageView reader={reader} entry={entry} tab={tab} />
      </View>
    </OverlayScreen>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  status: { flex: 1, minWidth: 0, color: colors.faint, fontSize: 12 },
}));
