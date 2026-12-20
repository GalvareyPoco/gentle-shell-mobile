import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import type { Usage } from '../../conversation/types';
import { colors, type } from '../../theme';
import { IslandSheet } from '../IslandSheet';
import { formatTokens } from './ContextSheet';
import { Hint } from './parts';
import { themed, useTheme } from '../../theme/store';

export function UsageSheet({ usage, cost, onClose }: { usage: Usage | null; cost: number | null; onClose(): void }) {
  useTheme();
  const t = useT();
  const rows: [string, string][] = [];
  if (usage) rows.push([t('session.usage.input'), formatTokens(usage.input)], [t('session.usage.output'), formatTokens(usage.output)], [t('session.usage.cache_read'), formatTokens(usage.cacheRead)]);
  if (cost != null && cost > 0) rows.push([t('session.usage.session_cost'), `$${cost.toFixed(2)}`]);
  return (
    <IslandSheet title={t('session.usage.title')} onClose={onClose}>
      {rows.length ? (
        rows.map(([name, value]) => (
          <View key={name} accessible accessibilityLabel={`${name}: ${value}`} style={styles.row}>
            <Text style={styles.name}>{name}</Text>
            <Text style={styles.value}>{value}</Text>
          </View>
        ))
      ) : (
        <Hint>{t('native.usage.none_reported')}</Hint>
      )}
    </IslandSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  name: { flex: 1, color: colors.muted, fontSize: 12 },
  value: { color: colors.fg, fontFamily: type.monoFamily, fontSize: 12 },
}));
