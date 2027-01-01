import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { t, useT } from '../../i18n';
import { contextTone } from '../../conversation/display';
import { AGENT_NAMES } from '../../relay/agents';
import type { SessionAgent } from '../../relay/protocol';
import { alpha, colors, space, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { IslandSheet } from '../IslandSheet';
import { useWriteCancel } from '../useWriteCancel';
import { Button } from '../../ui/common';
import type { SessionControls, SessionStats } from '../controls';
import { ErrorText, Eyebrow, Hint, message } from './parts';
import { themed, useTheme } from '../../theme/store';

export function formatTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  if (tokens < 1_000_000) return `${(tokens / 1e3).toFixed(1)}k`.replace('.0k', 'k');
  return `${(tokens / 1e6).toFixed(1)}M`.replace('.0M', 'M');
}

export function contextAdvice(percent: number): string {
  if (percent >= 90) return t('session.composer.advice_full');
  if (percent >= 70) return t('session.composer.advice_high');
  return t('session.composer.advice_hint');
}

const CANNOT_COMPACT = /can't compact this conversation/;

const TONE = themed(() => ({ success: colors.success, warning: colors.warning, danger: colors.danger }));

export function ContextSheet({ controls, stats, autoCompaction, runsOn, onClose }: { controls: SessionControls; stats: SessionStats; autoCompaction: boolean | null; runsOn?: SessionAgent; onClose(): void }) {
  useTheme();
  const tr = useT();
  const [compacting, setCompacting] = useState(false);
  const cancel = useWriteCancel();
  const [details, setDetails] = useState(false);
  const [error, setError] = useState('');
  const [cannotCompact, setCannotCompact] = useState(false);

  useEffect(() => {
    void controls.readStats();
  }, [controls]);

  const compact = async () => {
    setCompacting(true);
    setError('');
    try {
      await controls.compact(cancel());
    } catch (e) {
      if (runsOn && CANNOT_COMPACT.test(message(e))) setCannotCompact(true);
      else setError(message(e));
    }
    setCompacting(false);
  };

  const toggleAuto = async () => {
    if (autoCompaction == null) return;
    setError('');
    try {
      await controls.setAutoCompaction(!autoCompaction, cancel());
    } catch (e) {
      setError(message(e));
    }
  };

  const percent = stats.percent ?? 0;
  const tone = contextTone(stats.percent);
  const color = TONE[tone];
  const rows: [string, string | null][] = [
    [tr('session.details.used_tokens'), stats.tokens != null ? formatTokens(stats.tokens) : null],
    [tr('session.details.context_window'), stats.contextWindow != null ? formatTokens(stats.contextWindow) : null],
    [tr('session.details.usage'), stats.percent != null ? `${Math.round(stats.percent)}%` : null],
  ];
  return (
    <IslandSheet title={tr('session.composer.context_title')} onClose={onClose}>
      <View style={styles.metrics}>
        {rows.map(([name, value]) => (
          <View key={name} accessible accessibilityLabel={`${name}: ${value ?? '–'}`} style={styles.metric}>
            <Text style={styles.name}>{name}</Text>
            <Text style={[styles.value, { color }]}>{value ?? '–'}</Text>
          </View>
        ))}
      </View>
      <View style={styles.track}>
        {percent > 0 && Number.isFinite(percent) ? <View testID={`context-progress-${tone}`} style={[styles.fill, { width: `${Math.min(100, percent)}%`, backgroundColor: color }]} /> : null}
      </View>
      <View>
        <Text style={styles.advice}>{contextAdvice(percent)}</Text>
        <Text style={styles.advice}>{tr('session.composer.advice_instruction')}</Text>
      </View>
      {runsOn && cannotCompact ? (
        <Hint>{tr('native.agent.no_compaction', { agent: AGENT_NAMES[runsOn] })}</Hint>
      ) : (
        <Button kind="primary" label={compacting ? tr('session.composer.compacting_button') : tr('session.composer.compact_now')} accessibilityLabel={tr('session.composer.compact_now')} disabled={compacting} onPress={compact} />
      )}
      {runsOn ? null : (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={tr('session.composer.auto_compact')}
          accessibilityState={{ checked: autoCompaction === true, disabled: autoCompaction == null }}
          disabled={autoCompaction == null}
          onPress={toggleAuto}
          style={[styles.check, autoCompaction == null && { opacity: 0.5 }]}
        >
          <View style={[styles.box, autoCompaction && styles.boxOn]}>{autoCompaction ? <Glyph name="check" color={colors.bg} size={11} strokeWidth={3} /> : null}</View>
          <Text style={styles.checkText}>{tr('session.composer.auto_compact')}</Text>
        </Pressable>
      )}
      <Pressable accessibilityRole="button" accessibilityLabel={tr('session.composer.session_info')} accessibilityState={{ expanded: details }} onPress={() => setDetails((d) => !d)} style={styles.toggle}>
        <Glyph name={details ? 'chevron-down' : 'chevron-right'} color={colors.muted} size={12} />
        <Text style={styles.toggleText}>{tr('session.composer.session_info')}</Text>
      </Pressable>
      {details ? <SessionDetails stats={stats} /> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </IslandSheet>
  );
}

function SessionDetails({ stats }: { stats: SessionStats }) {
  useTheme();
  const tr = useT();
  const int = (n: number | null) => (n == null ? null : String(n));
  const sections: [string, [string, string | null][]][] = [
    [
      tr('session.details.session_totals'),
      [
        [tr('session.details.total_tokens'), int(stats.totalTokens)],
        [tr('session.details.reported_cost'), stats.cost == null ? null : `$${stats.cost.toFixed(4)}`],
        [tr('session.details.total_messages'), int(stats.messages)],
        [tr('session.details.tool_calls'), int(stats.toolCalls)],
      ],
    ],
    [
      tr('session.details.token_breakdown'),
      [
        [tr('session.details.input_tokens'), int(stats.input)],
        [tr('session.details.output_tokens'), int(stats.output)],
        [tr('session.details.cache_read'), int(stats.cacheRead)],
        [tr('session.details.cache_write'), int(stats.cacheWrite)],
      ],
    ],
    [
      tr('session.details.message_breakdown'),
      [
        [tr('session.details.user_messages'), int(stats.userMessages)],
        [tr('session.details.assistant_messages'), int(stats.assistantMessages)],
        [tr('session.details.tool_results'), int(stats.toolResults)],
      ],
    ],
  ];
  const shown = sections.map(([title, rows]) => [title, rows.filter(([, v]) => v != null)] as const).filter(([, rows]) => rows.length);
  if (!shown.length) return <Text style={styles.advice}>{tr('session.details.none_reported')}</Text>;
  return (
    <View style={styles.details}>
      {shown.map(([title, rows]) => (
        <View key={title}>
          <Eyebrow>{title}</Eyebrow>
          {rows.map(([name, value]) => (
            <View key={name} accessible accessibilityLabel={`${name}: ${value}`} style={styles.detail}>
              <Text style={styles.name}>{name}</Text>
              <Text style={styles.mono}>{value}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  metrics: { flexDirection: 'row', justifyContent: 'space-between', gap: space.gap },
  metric: { gap: 2 },
  name: { color: colors.muted, fontSize: 12 },
  value: { fontFamily: type.monoFamily, fontSize: 13, fontWeight: '600' },
  track: { height: 5, borderRadius: 999, overflow: 'hidden', backgroundColor: colors.borderStrong },
  fill: { height: 5, borderRadius: 999 },
  advice: { color: colors.muted, fontSize: 12 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 },
  box: { width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkText: { color: colors.fg, fontSize: 12 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34 },
  toggleText: { color: colors.fg, fontSize: 12 },
  details: { gap: space.gap },
  detail: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: alpha(colors.fg, 0.06) },
  mono: { color: colors.fg, fontFamily: type.monoFamily, fontSize: 12 },
}));
