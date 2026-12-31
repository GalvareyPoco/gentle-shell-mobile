import { t as translate, useLanguage, useT } from '../i18n';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { RANGES, USAGE_TEXT, type StatsSummary, type SubscriptionCard, type Tone } from '../controls/stats';
import type { StatsEntry, StatsReader } from '../controls/statsReader';
import { UsageChart, type Metric } from '../controls/UsageChart';
import { barTone } from '../controls/stats';
import { card, colors, radius, space, type } from '../theme';
import { Chip } from '../ui/Chip';
import { SectionLabel } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { Spinner } from '../ui/motion';
import { Segmented, type Segment } from '../ui/Segmented';
import { themed, useTheme } from '../theme/store';

export type UsageTab = 'subscription' | 'stats';

export const TABS: Segment<UsageTab>[] = [
  {
    value: 'subscription',
    get label() {
      return USAGE_TEXT.tabSubscription;
    },
    icon: 'zap',
  },
  {
    value: 'stats',
    get label() {
      return USAGE_TEXT.tabStats;
    },
    icon: 'chart-column',
  },
];

export function usageChrome(tab: UsageTab, entry: StatsEntry): { subtitle: string; status: string } {
  if (tab === 'subscription') {
    const n = entry.usage?.length;
    return { subtitle: USAGE_TEXT.subtitleSubscription, status: n == null ? '' : `${n} ${translate.n('usage.status.providers', n)}` };
  }
  return { subtitle: USAGE_TEXT.subtitleStats, status: entry.stats ? USAGE_TEXT.fromShell : '' };
}

const TONES: Record<Tone, string> = themed(() => ({ info: colors.info, warning: colors.warning, danger: colors.danger, muted: colors.muted }));

export function UsageView({ reader, entry, tab }: { reader: StatsReader; entry: StatsEntry; tab: UsageTab }) {
  useTheme();
  useLanguage();
  const [metric, setMetric] = useState<Metric>('tokens');
  useEffect(() => {
    if (tab === 'subscription' && !entry.usage && !entry.loading && !entry.error && !entry.unavailable) void reader.load();
    if (tab === 'stats' && !entry.stats && !entry.statsLoading && !entry.statsError && !entry.statsUnavailable) void reader.loadStats();
  }, [tab, reader, entry]);
  return (
    <ScrollView contentContainerStyle={styles.body}>
      {tab === 'subscription' ? <Subscription entry={entry} /> : <Stats entry={entry} metric={metric} onMetric={setMetric} onRange={(r) => void reader.loadStats(r)} />}
    </ScrollView>
  );
}

function Loading({ text }: { text: string }) {
  useTheme();
  useLanguage();
  return (
    <View style={styles.loading}>
      <Spinner color={colors.muted} size={12} />
      <Text style={styles.muted}>{text}</Text>
    </View>
  );
}

function Subscription({ entry }: { entry: StatsEntry }) {
  useTheme();
  useLanguage();
  if (!entry.usage && entry.unavailable) return <Text style={styles.muted}>{entry.unavailable}</Text>;
  if (!entry.usage && entry.error) {
    return (
      <View style={[styles.card, styles.failed]} accessibilityRole="alert">
        <View style={styles.row}>
          <Ico name="circle-alert" color={colors.danger} size={14} />
          <SectionLabel>{USAGE_TEXT.errorRead}</SectionLabel>
        </View>
        <Text style={styles.danger}>{entry.error}</Text>
      </View>
    );
  }
  if (!entry.usage) return <Loading text={USAGE_TEXT.loadingSubscription} />;
  return (
    <View style={styles.stack}>
      <SectionLabel>{USAGE_TEXT.subscriptions}</SectionLabel>
      {entry.usage.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.muted}>{USAGE_TEXT.emptyReported}</Text>
        </View>
      ) : null}
      {entry.usage.map((c) => (
        <Card key={c.id} card={c} />
      ))}
      {entry.unavailable ? <Text style={styles.muted}>{entry.unavailable}</Text> : null}
      {entry.error ? <Text style={styles.danger}>{entry.error}</Text> : null}
    </View>
  );
}

function Card({ card: c }: { card: SubscriptionCard }) {
  useTheme();
  const t = useT();
  return (
    <View accessibilityLabel={t('native.usage.card_label', { title: c.title })} style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{c.title}</Text>
        {c.inUse ? <Chip label={USAGE_TEXT.inUse} color={colors.success} /> : null}
        {c.plan ? <Chip label={c.plan} color={colors.accent} /> : null}
        {c.status ? <Chip label={c.status.label} color={TONES[c.status.tone]} /> : null}
        {c.refresh ? <Chip label={c.refresh} color={colors.muted} /> : null}
        <View style={styles.grow} />
        {c.updated ? (
          <Text style={styles.faint} numberOfLines={1}>
            {c.updated}
          </Text>
        ) : null}
      </View>
      {c.note ? (
        <View style={styles.row}>
          {c.noteTone === 'danger' ? <Ico name="circle-alert" color={colors.danger} size={12} /> : c.status?.id === 'pending' ? (
            <View testID="usage-card-pending">
              <Spinner color={colors.muted} size={10} />
            </View>
          ) : null}
          <Text style={[styles.note, { color: TONES[c.noteTone] }]}>{c.note}</Text>
        </View>
      ) : null}
      {c.limits.map((limit, i) => (
        <View key={i} style={styles.limit}>
          <View style={styles.row}>
            <Text style={styles.limitName} numberOfLines={1}>
              {limit.name}
            </Text>
            {limit.reached ? <Chip label={USAGE_TEXT.limitReached} color={colors.danger} /> : null}
          </View>
          {limit.windows.map((w, j) => {
            const tone = barTone(w.percent);
            return (
              <View key={j} style={styles.window}>
                <Text style={styles.windowLabel} numberOfLines={1}>
                  {w.label}
                </Text>
                <View style={styles.meter}>
                  <View style={[styles.fill, { width: `${Math.min(100, w.percent)}%`, backgroundColor: tone }]} />
                </View>
                <Text style={[styles.percent, { color: tone }]}>{w.text}</Text>
                {w.reset ? (
                  <Text style={styles.reset} numberOfLines={1}>
                    {w.reset}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function Stats({ entry, metric, onMetric, onRange }: { entry: StatsEntry; metric: Metric; onMetric(m: Metric): void; onRange(r: (typeof RANGES)[number]['value']): void }) {
  useTheme();
  const t = useT();
  const head = (
    <View style={styles.row}>
      <SectionLabel style={styles.grow}>{USAGE_TEXT.range}</SectionLabel>
      <Segmented label={USAGE_TEXT.range} segments={RANGES} value={entry.range} onChange={onRange} />
    </View>
  );
  if (!entry.stats && entry.statsUnavailable) return <Text style={styles.muted}>{entry.statsUnavailable}</Text>;
  if (!entry.stats) {
    return (
      <View style={styles.stack}>
        {head}
        {entry.statsError ? <Text style={styles.danger}>{entry.statsError}</Text> : <Loading text={USAGE_TEXT.loadingStats} />}
      </View>
    );
  }
  const s: StatsSummary = entry.stats;
  return (
    <View style={styles.stack}>
      {head}
      <View style={styles.tiles}>
        {s.tiles.map((tile) => (
          <View key={tile.id} style={styles.tile}>
            <SectionLabel>{tile.label}</SectionLabel>
            <Text style={[styles.tileValue, tile.id === 'cost' && { color: colors.champagne }]} numberOfLines={1}>
              {tile.value}
            </Text>
          </View>
        ))}
      </View>
      <View style={styles.details}>
        {s.details.map((d) => (
          <Text key={d.label} style={styles.detail}>
            <Text style={styles.faint}>{`${d.label} `}</Text>
            <Text style={styles.mono}>{d.value}</Text>
          </Text>
        ))}
      </View>
      <UsageChart summary={s} metric={metric} onMetric={onMetric} />
      <Table id="model" title={USAGE_TEXT.models} first={t('usage.stats.column.model')} columns={[[t('usage.stats.column.messages'), 64], [t('usage.stats.column.tokens'), 64], [t('usage.stats.column.cost'), 72], [t('usage.stats.column.share'), 44]]} rows={s.models.map((m) => [m.name, m.messages, m.tokens, m.cost, m.share])} />
      {s.providers ? <Table id="provider" title={USAGE_TEXT.providers} first={t('usage.stats.column.provider')} columns={[[t('usage.stats.column.messages'), 64], [t('usage.stats.column.tokens'), 64], [t('usage.stats.column.cost'), 72], [t('usage.stats.column.share'), 44]]} rows={s.providers.map((p) => [p.name, p.messages, p.tokens, p.cost, p.share])} /> : null}
      <Table id="project" title={USAGE_TEXT.projects} first={t('usage.stats.column.project')} columns={[[t('usage.stats.column.sessions'), 60], [t('usage.stats.column.messages'), 64], [t('usage.stats.column.tokens'), 64], [t('usage.stats.column.cost'), 72]]} rows={s.projects.map((p) => [p.name, p.sessions, p.messages, p.tokens, p.cost])} paths />
      {s.notes.map((n) => (
        <View key={n} style={styles.row}>
          <Ico name="circle-alert" color={colors.warning} size={12} />
          <Text style={[styles.note, { color: colors.warning }]}>{n}</Text>
        </View>
      ))}
      {entry.statsLoading ? <Loading text={USAGE_TEXT.loadingStats} /> : null}
    </View>
  );
}

export const PHONE_COLUMN_SCALE = 0.8;
const columnWidth = (desktop: number) => Math.round(desktop * PHONE_COLUMN_SCALE);

export function splitProject(name: string): [string, string] {
  if (!name.startsWith('/')) return ['', name];
  const at = name.lastIndexOf('/');
  return at + 1 < name.length ? [name.slice(0, at + 1), name.slice(at + 1)] : ['', name];
}

function Table({ id, title, first, columns, rows, paths }: { id: string; title: string; first: string; columns: [string, number][]; rows: string[][]; paths?: boolean }) {
  useTheme();
  useLanguage();
  return (
    <View accessibilityLabel={title} style={styles.table}>
      <SectionLabel style={styles.tableTitle}>{title}</SectionLabel>
      <View style={[styles.tr, styles.th]}>
        <Text style={[styles.cellName, styles.faint]} numberOfLines={1}>
          {first}
        </Text>
        {columns.map(([label, width]) => (
          <Text key={label} style={[styles.cell, styles.faint, { width: columnWidth(width) }]} numberOfLines={1}>
            {label}
          </Text>
        ))}
      </View>
      {rows.length === 0 ? <Text style={[styles.muted, styles.emptyRow]}>{USAGE_TEXT.empty}</Text> : null}
      {rows.map(([name, ...cells], i) => {
        const [prefix, leaf] = paths ? splitProject(name) : ['', name];
        return (
          <View key={`${name}-${i}`} testID={`usage-row-${id}-${i}`} style={styles.tr}>
            {prefix ? (
              <Text style={styles.cellName} numberOfLines={1} ellipsizeMode="head" accessibilityLabel={name}>
                <Text style={styles.prefix}>{prefix}</Text>
                <Text style={styles.leaf}>{leaf}</Text>
              </Text>
            ) : (
              <Text style={styles.cellName} numberOfLines={1}>
                {leaf}
              </Text>
            )}
            {cells.map((c, j) => (
              <Text key={j} style={[styles.cell, styles.mono, { width: columnWidth(columns[j][1]) }]} numberOfLines={1}>
                {c}
              </Text>
            ))}
          </View>
        );
      })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  body: { padding: space.section, gap: 16 },
  stack: { gap: 12 },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  muted: { color: colors.muted, fontSize: 13 },
  faint: { color: colors.faint, fontSize: 12 },
  danger: { color: colors.danger, fontSize: 13 },
  mono: { color: colors.muted, fontSize: 12, fontFamily: type.monoFamily },
  note: { flex: 1, fontSize: 12 },
  card: { ...card(), gap: 12, padding: 16 },
  failed: { borderColor: colors.danger },
  cardHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  cardTitle: { color: colors.champagne, fontSize: 14, fontWeight: '600' },
  limit: { gap: 8 },
  limitName: { flexShrink: 1, color: colors.muted, fontSize: 12, fontWeight: '500' },
  window: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  windowLabel: { width: 52, color: colors.muted, fontSize: 12 },
  meter: { flex: 1, minWidth: 60, height: 6, borderRadius: 3, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  percent: { width: 40, textAlign: 'right', fontSize: 12, fontFamily: type.monoFamily },
  reset: { width: '100%', paddingLeft: 62, color: colors.faint, fontSize: 11 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { ...card(), flexGrow: 1, minWidth: 100, gap: 4, paddingHorizontal: 12, paddingVertical: 10 },
  tileValue: { color: colors.fg, fontSize: 18, fontWeight: '600', fontFamily: type.monoFamily },
  details: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingHorizontal: 4 },
  detail: { fontSize: 12 },
  table: { ...card(), gap: 8, padding: 12 },
  tableTitle: { paddingHorizontal: 8, paddingTop: 4 },
  emptyRow: { paddingHorizontal: 8, paddingVertical: 4, fontSize: 12 },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 6, borderRadius: radius.row },
  th: { paddingTop: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  cellName: { flex: 1, minWidth: 0, color: colors.fg, fontSize: 13 },
  prefix: { color: colors.faint },
  leaf: { color: colors.fg },
  cell: { flexShrink: 0, textAlign: 'right' },
}));
