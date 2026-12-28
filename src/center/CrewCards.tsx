import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../i18n';
import type { SessionSubagent, SubagentState } from '../relay/protocol';
import { card, colors, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { crewOf, onCard, type Crew } from './crew';
import { Fold } from './motion';
import { Heading } from './parts';
import type { CenterSession } from './rules';

const FIRST = 5;

export const STATES = {
  running: 'command_center.subagent.running',
  waiting: 'command_center.subagent.waiting',
  finished: 'command_center.subagent.finished',
  failed: 'command_center.subagent.failed',
  stopped: 'command_center.subagent.stopped',
} as const satisfies Record<SubagentState, TextKey>;

export function crewColor(state: SubagentState): string {
  switch (state) {
    case 'running':
      return colors.petal;
    case 'waiting':
      return colors.info;
    case 'finished':
      return colors.success;
    case 'failed':
      return colors.danger;
    default:
      return colors.muted;
  }
}

export function SubagentWord({ state }: { state: SubagentState }) {
  const t = useT();
  return <Text style={[styles.state, { color: crewColor(state) }]}>{t(STATES[state])}</Text>;
}

export function moreWords(t: ReturnType<typeof useT>, more: number): string {
  return more === 1 ? t('command_center.map.more_one') : t('command_center.map.more', more);
}

function SubagentCard({ subagent, chosen, onPress }: { subagent: SessionSubagent; chosen: boolean; onPress(): void }) {
  useTheme();
  const t = useT();
  const { name, task, state } = subagent;
  return (
    <Pressable
      testID="center-agent"
      accessibilityRole="button"
      accessibilityLabel={[name, task, t(STATES[state])].filter(Boolean).join(', ')}
      accessibilityState={{ selected: chosen }}
      onPress={onPress}
      style={({ pressed }) => [styles.card, chosen && styles.chosen, pressed && styles.pressed]}
    >
      <Ico name="bot" color={crewColor(state)} size={14} />
      <View style={styles.words}>
        <View style={styles.head}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <SubagentWord state={state} />
        </View>
        {task ? (
          <Text style={styles.task} numberOfLines={1}>
            {task}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export interface CardCrewProps {
  session: CenterSession;
  chosen: string | null;
  onSubagent(session: CenterSession, subagent: SessionSubagent): void;
  onMore(session: CenterSession): void;
}

function sameCrew(a: CardCrewProps, b: CardCrewProps): boolean {
  if (a.chosen !== b.chosen || a.onSubagent !== b.onSubagent || a.onMore !== b.onMore) return false;
  const [was, is] = [a.session, b.session];
  return was.key === is.key && was.title === is.title && JSON.stringify(was.subagents) === JSON.stringify(is.subagents);
}

export const CardCrew = memo(function CardCrew({ session, chosen, onSubagent, onMore }: CardCrewProps) {
  useTheme();
  const t = useT();
  const { subagents } = session;
  if (!subagents) return null;
  return (
    <View accessibilityLabel={t('command_center.subagents')} style={styles.hung}>
      {onCard(subagents).map((one) => (
        <SubagentCard key={one.id} subagent={one} chosen={one.id === chosen} onPress={() => onSubagent(session, one)} />
      ))}
      {subagents.more ? (
        <Pressable accessibilityRole="button" accessibilityLabel={moreWords(t, subagents.more)} onPress={() => onMore(session)} style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
          <Text style={styles.task}>{moreWords(t, subagents.more)}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}, sameCrew);

export interface PanelCrewProps {
  session: CenterSession;
  all: readonly SessionSubagent[];
  onSubagent(session: CenterSession, subagent: SessionSubagent): void;
}

export function PanelCrew({ session, all, onSubagent }: PanelCrewProps) {
  useTheme();
  const t = useT();
  const [open, setOpen] = useState(false);
  const { subagents, more }: Crew = useMemo(() => (session.subagents ? crewOf(session.subagents, all) : { subagents: [], more: 0 }), [session.subagents, all]);
  const draw = (one: SessionSubagent) => <SubagentCard key={one.id} subagent={one} chosen={false} onPress={() => onSubagent(session, one)} />;
  const rest = subagents.slice(FIRST);
  return (
    <View style={styles.list}>
      <Heading>{t('command_center.subagents')}</Heading>
      {subagents.slice(0, FIRST).map(draw)}
      {rest.length ? (
        <>
          <Fold open={open}>
            <View style={styles.list}>{rest.map(draw)}</View>
          </Fold>
          <Button small kind="ghost" label={open ? t('command_center.map.fewer') : t('command_center.tasks.more', rest.length)} onPress={() => setOpen(!open)} style={styles.fold} />
        </>
      ) : null}
      {more ? <Text style={styles.task}>{moreWords(t, more)}</Text> : null}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    hung: { gap: 4, marginTop: 4, marginLeft: space.inset, paddingLeft: space.gap, borderLeftWidth: 1, borderLeftColor: colors.borderStrong },
    list: { gap: 6 },
    card: { ...card(), flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch, paddingHorizontal: space.gap, paddingVertical: 5, borderRadius: radius.row },
    chosen: { backgroundColor: colors.raised, borderColor: colors.petal },
    pressed: { backgroundColor: colors.surfaceHover },
    words: { flex: 1, minWidth: 0, gap: 1 },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    name: { flex: 1, minWidth: 0, color: colors.fg, fontSize: type.tab, fontWeight: '500' },
    task: { color: colors.muted, fontSize: type.tab },
    state: { flexShrink: 0, fontSize: type.tab },
    more: { minHeight: touch, justifyContent: 'center', paddingHorizontal: space.gap, borderRadius: radius.row },
    fold: { alignSelf: 'flex-start' },
  }),
);
