import { StyleSheet, Text, View } from 'react-native';

import { t as translate, useT } from '../i18n';
import { card, colors, radius, type } from '../theme';
import { SectionLabel } from '../ui/common';
import { Segmented } from '../ui/Segmented';
import { formatTokens } from './controls';
import { formatStatsCost, shortDate, USAGE_TEXT, type StatsSummary } from './stats';
import { themed, useTheme } from '../theme/store';

export type Metric = 'tokens' | 'cost';

const METRICS = [
  {
    value: 'tokens' as Metric,
    get label() {
      return translate('usage.stats.tile.tokens');
    },
  },
  {
    value: 'cost' as Metric,
    get label() {
      return translate('usage.stats.tile.cost');
    },
  },
];

export function UsageChart({ summary, metric, onMetric }: { summary: StatsSummary; metric: Metric; onMetric(metric: Metric): void }) {
  useTheme();
  const t = useT();
  const shown: Metric = summary.dayCost ? metric : 'tokens';
  const value = (d: { tokens: number; cost: number }) => (shown === 'tokens' ? d.tokens : d.cost);
  const max = summary.days.reduce((m, d) => Math.max(m, value(d)), 0);
  const color = shown === 'tokens' ? colors.accent : colors.champagne;
  const first = summary.days[0]?.day;
  const last = summary.days[summary.days.length - 1]?.day;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <SectionLabel style={styles.grow}>{`${t('usage.stats.chart.prefix')} ${summary.days.length} ${t('usage.stats.chart.suffix')}`}</SectionLabel>
        {summary.dayCost ? <Segmented label={USAGE_TEXT.metric} segments={METRICS} value={shown} onChange={onMetric} /> : null}
      </View>
      <View accessibilityLabel={t('native.usage.by_day', { metric: shown === 'tokens' ? t('usage.stats.tile.tokens') : t('usage.stats.tile.cost') })} style={styles.bars}>
        {summary.days.map((d) => {
          const v = value(d);
          return (
            <View key={d.day} testID="day-bar" accessibilityLabel={`${shortDate(d.day)} · ${formatTokens(d.tokens)} ${t('usage.stats.chart.tokens_unit')}${summary.dayCost ? ` · ${formatStatsCost(d.cost)}` : ''}`} style={styles.slot}>
              <View style={[styles.bar, { height: max > 0 ? `${(v / max) * 100}%` : 0, minHeight: v > 0 ? 2 : 0, backgroundColor: color }]} />
            </View>
          );
        })}
      </View>
      <View style={styles.foot}>
        <Text style={styles.date}>{first ? shortDate(first) : ''}</Text>
        <Text style={styles.peak}>{`${t('usage.stats.chart.peak')} ${shown === 'tokens' ? formatTokens(max) : formatStatsCost(max)}`}</Text>
        <Text style={styles.date}>{last ? shortDate(last) : ''}</Text>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { ...card(), gap: 12, padding: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 110, padding: 8, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.well },
  slot: { flex: 1, minWidth: 0, height: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 2 },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  date: { color: colors.faint, fontSize: 12 },
  peak: { color: colors.faint, fontSize: 12, fontFamily: type.monoFamily },
}));
