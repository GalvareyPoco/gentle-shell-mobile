import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import type { SessionSubagent, SubagentState } from '../relay/protocol';
import { card, colors, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { helperColor, helperWord } from '../ui/states';
import { crewOf, type Crew } from './crew';
import { Fold } from './motion';
import { Heading } from './parts';
import type { CenterSession } from './rules';

const FIRST = 5;

export const crewColor = (state: SubagentState): string => helperColor(state);

export function SubagentWord({ state }: { state: SubagentState }) {
  const t = useT();
  return <Text style={[styles.state, { color: crewColor(state) }]}>{helperWord(t, state)}</Text>;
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
      accessibilityLabel={[name, task, helperWord(t, state)].filter(Boolean).join(', ')}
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
    list: { gap: 6 },
    card: { ...card(), flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch, paddingHorizontal: space.gap, paddingVertical: 5, borderRadius: radius.row },
    chosen: { backgroundColor: colors.raised, borderColor: colors.petal },
    pressed: { backgroundColor: colors.surfaceHover },
    words: { flex: 1, minWidth: 0, gap: 1 },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    name: { flex: 1, minWidth: 0, color: colors.fg, fontSize: type.tab, fontWeight: '500' },
    task: { color: colors.muted, fontSize: type.tab },
    state: { flexShrink: 0, fontSize: type.tab },
    fold: { alignSelf: 'flex-start' },
  }),
);
