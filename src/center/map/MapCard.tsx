import { memo, useRef, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import type { SessionSubagent } from '../../relay/protocol';
import { alpha, card, colors, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Ico } from '../../ui/Lucide';
import { PulseDot } from '../../ui/motion';
import { helperWord, workColor } from '../../ui/states';
import { crewColor, SubagentWord } from '../CrewCards';
import type { Spot } from '../mapShape';
import { NumberBadge, TodoLine } from '../parts';
import type { CenterSession } from '../rules';
import { fillEach, stateColor, stateWord } from '../words';

export const DIM = 0.28;
const DOT = 7;
const BORDER = 1;

export type Pressed = ComponentRef<typeof View> | null;

interface Placed extends Spot {
  dim: boolean;
  chosen: boolean;
}

export interface MapCardProps extends Placed {
  session: CenterSession;
  quiet: boolean;
  titleLines: number;
  since: string;
  told?: string;
  why?: string;
  headRoom?: number;
  breathes: boolean;
  number: number;
  total: number;
  onChoose(session: CenterSession, from: Pressed): void;
}

export const MapCard = memo(function MapCard({ session, quiet, titleLines, since, told, why: failure, headRoom, breathes, number, total, dim, chosen, onChoose, ...spot }: MapCardProps) {
  useTheme();
  const t = useT();
  const me = useRef<Pressed>(null);
  const { title, folder, state } = session;
  const todo = quiet ? undefined : session.todo;
  const why = failure?.split('\n')[0];
  const color = stateColor(state);
  const word = stateWord(t, state);
  const place = number ? fillEach(t('command_center.position'), number, total) : '';
  const tasks = todo ? [t('command_center.tasks.heard', fillEach(t('command_center.tasks.done'), todo.done, todo.total)), todo.now] : [];
  return (
    <Pressable
      ref={me}
      testID={quiet ? 'center-folded' : 'center-card'}
      accessibilityRole="button"
      accessibilityLabel={[title, folder, word, since, place, ...tasks, why, told].filter(Boolean).join(', ')}
      accessibilityState={{ selected: chosen }}
      onPress={() => onChoose(session, me.current)}
      style={({ pressed }) => [quiet ? styles.quiet : styles.card, !quiet && state === 'needs' && styles.needs, chosen && styles.chosen, pressed && styles.pressed, headRoom !== undefined && styles.fromTop, styles.placed, spot, dim && styles.dim]}
    >
      <View style={[styles.head, headRoom !== undefined && { height: headRoom - 2 * BORDER }]}>
        <View style={[styles.robot, { backgroundColor: alpha(color, 0.14) }]}>
          <Ico name="bot" color={color} size={16} />
        </View>
        <View style={styles.words}>
          <Text style={styles.title} numberOfLines={titleLines}>
            {title}
          </Text>
          <View style={styles.about}>
            {folder ? (
              <Text style={[styles.detail, styles.shrinks]} numberOfLines={1}>
                {folder}
              </Text>
            ) : null}
            <Text style={[styles.detail, styles.standing]} numberOfLines={1}>
              {folder ? ' · ' : ''}
              <Text style={{ color }}>{word}</Text>
              {since ? ` · ${since}` : ''}
            </Text>
          </View>
        </View>
        {number ? <NumberBadge number={number} /> : state === 'working' ? <WorkingDot color={color} breathes={breathes} /> : null}
      </View>
      {todo ? <TodoLine todo={todo} /> : null}
      {why ? (
        <Text style={styles.why} numberOfLines={1}>
          {why}
        </Text>
      ) : null}
      {told ? (
        <Text style={styles.told} numberOfLines={1}>
          {told}
        </Text>
      ) : null}
    </Pressable>
  );
}, sameCard);

function sameFields<T extends object>(a: T, b: T): boolean {
  const fields = Object.keys(a) as (keyof T)[];
  return fields.length === Object.keys(b).length && fields.every((name) => a[name] === b[name]);
}

function sameCard<T extends { session: CenterSession }>({ session, ...rest }: T, { session: next, ...others }: T): boolean {
  return (session === next || sameSession(session, next)) && sameFields(rest, others);
}

function sameSession({ question: _, subagents, todo, ...session }: CenterSession, { question: __, subagents: nextSubagents, todo: nextTodo, ...next }: CenterSession): boolean {
  return sameFields(session, next) && !subagents === !nextSubagents && (todo === nextTodo || (!!todo && !!nextTodo && sameFields(todo, nextTodo)));
}

function WorkingDot({ color, breathes }: { color: string; breathes: boolean }) {
  if (!breathes) return <View style={[styles.dot, { backgroundColor: color }]} />;
  return (
    <View testID="center-breathes">
      <PulseDot color={color} size={DOT} />
    </View>
  );
}

export interface MapAgentProps extends Placed {
  session: CenterSession;
  subagent: SessionSubagent;
  onChoose(session: CenterSession, from: Pressed, subagent: SessionSubagent): void;
}

export function MapAgent({ session, subagent, dim, chosen, onChoose, ...spot }: MapAgentProps) {
  useTheme();
  const t = useT();
  const me = useRef<Pressed>(null);
  const { name, task, state } = subagent;
  return (
    <Pressable
      ref={me}
      testID="center-agent"
      accessibilityRole="button"
      accessibilityLabel={[name, task, helperWord(t, state)].filter(Boolean).join(', ')}
      accessibilityState={{ selected: chosen }}
      onPress={() => onChoose(session, me.current, subagent)}
      style={({ pressed }) => [styles.agent, chosen && styles.chosen, pressed && styles.pressed, styles.placed, spot, dim && styles.dim]}
    >
      <Ico name="bot" color={crewColor(state)} size={14} />
      <View style={styles.words}>
        <View style={styles.names}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <SubagentWord state={state} />
        </View>
        {task ? (
          <Text style={styles.detail} numberOfLines={1}>
            {task}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    placed: { position: 'absolute' },
    dim: { opacity: DIM },
    fromTop: { justifyContent: 'flex-start', gap: 0 },
    card: { ...card(), justifyContent: 'center', gap: 2, paddingHorizontal: space.gap, overflow: 'hidden' },
    quiet: { justifyContent: 'center', paddingHorizontal: space.gap, borderRadius: radius.row, borderWidth: 1, borderColor: 'transparent' },
    agent: { ...card(), flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingHorizontal: space.gap, borderRadius: radius.row, overflow: 'hidden' },
    needs: { borderColor: workColor('needs') },
    chosen: { backgroundColor: colors.raised, borderColor: colors.petal },
    pressed: { backgroundColor: colors.surfaceHover },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    robot: { width: 30, height: 30, borderRadius: radius.row, alignItems: 'center', justifyContent: 'center' },
    words: { flex: 1, minWidth: 0 },
    title: { color: colors.fg, fontSize: type.body, lineHeight: type.body * 1.28, fontWeight: '500' },
    about: { flexDirection: 'row' },
    standing: { flexShrink: 0, maxWidth: '100%' },
    shrinks: { flexShrink: 1 },
    detail: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.28 },
    names: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    name: { flex: 1, minWidth: 0, color: colors.fg, fontSize: type.tab, lineHeight: type.tab * 1.28, fontWeight: '500' },
    why: { color: colors.danger, fontSize: type.tab, lineHeight: type.tab * 1.28 },
    told: { color: colors.petal, fontSize: type.tab, lineHeight: type.tab * 1.28 },
    dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  }),
);
