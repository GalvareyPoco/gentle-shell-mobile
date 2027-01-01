import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { colors, type, withAlpha } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { Separator } from '../../theme/live';
import { workColor, workWord } from '../../ui/states';
import { clock } from '../display';
import { messageLine } from '../files';
import { useNow } from './hooks';
import { themed, useTheme } from '../../theme/store';


export interface ActivityLineProps {
  working: boolean;
  waits?: boolean;
  stopping: boolean;
  startedAt: number | null;
  phase: string | null;
  tool: string | null;
  queued: number;
  status?: ReactNode;
  collapse?: boolean;
  onSendNow?(): void;
}

export const TINY = 420;
const LINE = 24;

export function ActivityLine({ working, waits = false, stopping, startedAt, phase, tool, queued, status, collapse = false, onSendNow }: ActivityLineProps) {
  useTheme();
  const t = useT();
  const now = useNow(1000, working && startedAt != null);
  if (!working && !queued && !status) return null;
  const asks = working && waits && !stopping;
  const word = stopping ? t('session.activity.stopping') : waits ? `${workWord(t, 'needs')}…` : phase ? `${phase}…` : t('session.activity.working');
  return (
    <View testID="activity-row" style={styles.line}>
      <View testID="activity-now" style={asks ? styles.whole : styles.left}>
        {working ? (
          <>
            <View testID="activity-clock" style={[styles.piece, styles.first]}>
              {startedAt != null && now ? <Text style={styles.clock}>{clock(now - startedAt)}</Text> : null}
            </View>
            <View testID="activity-word" style={styles.piece}>
              <Separator />
              <Text numberOfLines={1} style={[styles.phase, stopping ? { color: colors.muted } : asks && { color: workColor('needs') }]}>{`✿ ${word}`}</Text>
            </View>
            {tool && !asks ? (
              <View testID="activity-tool" style={[styles.piece, styles.rest]}>
                <Text numberOfLines={1} style={styles.tool}>
                  {tool}
                </Text>
              </View>
            ) : null}
          </>
        ) : null}
      </View>
      <View testID="activity-side" style={[styles.right, asks && styles.gives]}>
        {status}
        {queued ? (
          <>
            <Text style={styles.queued}>{`${queued} ${t.n('session.activity.queued', queued)}`}</Text>
            {working && !stopping && onSendNow ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('session.activity.send_now')}
                accessibilityHint={t('native.conversation.send_now_hint')}
                onPress={onSendNow}
                hitSlop={8}
                style={({ pressed }) => [styles.sendNow, pressed && styles.pressed]}
              >
                <Glyph name="arrow-up" color={colors.muted} size={12} />
                {collapse ? null : <Text style={styles.sendNowText}>{t('session.activity.send_now')}</Text>}
              </Pressable>
            ) : null}
          </>
        ) : null}
      </View>
    </View>
  );
}

export function QueueRows({ queue, disabled, collapse = false, onEdit }: { queue: readonly string[]; disabled: boolean; collapse?: boolean; onEdit(index: number): void }) {
  useTheme();
  const t = useT();
  if (!queue.length) return null;
  const hint = t('native.conversation.edit_queued_hint');
  return (
    <ScrollView style={styles.queue} accessibilityLabel={t('native.conversation.queued_messages')} nestedScrollEnabled>
      {queue.map((text, i) => (
        <Pressable
          key={i}
          accessibilityRole="button"
          accessibilityLabel={t('native.conversation.queued_row', { text: messageLine(text), edit: t('session.activity.edit_queued') })}
          accessibilityHint={disabled ? undefined : hint}
          disabled={disabled}
          onPress={() => onEdit(i)}
          style={({ pressed }) => [styles.queueRow, pressed && styles.pressed]}
        >
          <Text numberOfLines={1} style={styles.queueText}>
            {messageLine(text)}
          </Text>
          {!disabled ? (
            <View style={styles.edit}>
              <Glyph name="pencil" color={colors.faint} size={12} />
              {collapse ? null : <Text style={styles.editText}>{t('session.activity.edit_queued')}</Text>}
            </View>
          ) : null}
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, height: LINE, paddingHorizontal: 4, overflow: 'hidden' },
  left: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', height: LINE, overflow: 'hidden' },
  whole: { flexGrow: 1, flexShrink: 0, flexDirection: 'row', height: LINE },
  gives: { flexShrink: 1, minWidth: 0 },
  piece: { flexDirection: 'row', alignItems: 'center', gap: 8, height: LINE, flexShrink: 0 },
  first: { minWidth: 1 },
  rest: { flex: 1, minWidth: 0, paddingLeft: 8 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  clock: { paddingRight: 8, color: colors.muted, fontFamily: type.monoFamily, fontSize: 11 },
  phase: { color: colors.petal, fontSize: 11, flexShrink: 0 },
  tool: { flexShrink: 1, minWidth: 0, color: colors.muted, fontSize: 11 },
  queued: {
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
    fontSize: 10.5,
    color: colors.warning,
    backgroundColor: withAlpha(colors.warning, 0.12),
    borderColor: withAlpha(colors.warning, 0.22),
  },
  sendNow: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 6, borderRadius: 6 },
  sendNowText: { color: colors.muted, fontSize: 11 },
  pressed: { backgroundColor: colors.surfaceHover },
  queue: { maxHeight: 4 * 22, paddingHorizontal: 4 },
  queueRow: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 22, paddingHorizontal: 8, borderRadius: 6 },
  queueText: { flex: 1, minWidth: 0, color: colors.muted, fontSize: 12 },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  editText: { color: colors.faint, fontSize: 12 },
}));
