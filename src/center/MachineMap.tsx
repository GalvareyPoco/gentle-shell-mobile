import { memo, useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../i18n';
import { ago } from '../inbox/grouping';
import type { MachineView } from '../machines/fleet';
import type { SessionSubagent } from '../relay/protocol';
import { CONNECTION_WORDS } from '../shell/sidebar';
import { RowMark } from '../shell/StateMark';
import { alpha, card, colors, field, lineText, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { CardCrew } from './CrewCards';
import { Fold } from './motion';
import { useReconnect } from './reconnect';
import { NumberBadge, Some, TodoLine } from './parts';
import { CARD_GAP, columns, machineBoxes, outOfReach, totals, type CenterSession, type MachineBox } from './rules';
import { countWords, fillEach, joined, stateColor, stateWord } from './words';

export interface MachineMapProps {
  machines: readonly MachineView[];
  sessions: readonly CenterSession[];
  asking: readonly CenterSession[];
  chosen: string | null;
  now: number;
  width: number;
  query: string;
  onQuery(query: string): void;
  open: ReadonlySet<string>;
  onFold(machineId: string): void;
  onChoose(session: CenterSession): void;
  subagent: string | null;
  onSubagent(session: CenterSession, subagent: SessionSubagent): void;
  onSession(session: CenterSession): void;
}

export function MachineMap({ machines, sessions, asking, chosen, now, width, query, onQuery, open, onFold, onChoose, subagent, onSubagent, onSession }: MachineMapProps) {
  useTheme();
  const t = useT();
  const boxes = useMemo(() => machineBoxes(machines, sessions, query, chosen), [machines, sessions, query, chosen]);
  const numbers = useMemo(() => new Map(asking.map((session, i) => [session.key, i + 1])), [asking]);
  const room = width - 2 * (space.inset + 1);
  const across = columns(room);
  const cardWidth = across === 1 ? undefined : Math.floor((room - CARD_GAP * (across - 1)) / across);
  const drawCard = (session: CenterSession, folded: boolean) => (
    <SessionCard
      key={session.key}
      session={session}
      since={ago(session.since, now)}
      number={numbers.get(session.key) ?? 0}
      total={asking.length}
      chosen={session.key === chosen && subagent === null}
      folded={folded}
      onChoose={onChoose}
    />
  );
  const draw = (session: CenterSession, folded: boolean) =>
    folded ? (
      drawCard(session, true)
    ) : (
      <View key={session.key} style={{ width: cardWidth ?? '100%' }}>
        {drawCard(session, false)}
        <CardCrew session={session} chosen={session.key === chosen ? subagent : null} onSubagent={onSubagent} onMore={onSession} />
      </View>
    );
  return (
    <View accessibilityLabel={t('command_center.map')} style={styles.map}>
      <Search query={query} onQuery={onQuery} />
      {boxes.length === 0 ? <NothingFound query={query} onQuery={onQuery} /> : null}
      {boxes.map((box) => (
        <View key={box.machineId} testID="center-machine" accessibilityLabel={box.name} style={styles.box}>
          <Head box={box} />
          {outOfReach(box.connection) ? <Retry box={box} /> : null}
          {box.cards.length ? (
            <View style={styles.cards}>
              <Some items={box.cards}>{(session) => draw(session, false)}</Some>
            </View>
          ) : null}
          {box.folded.length ? <Folded box={box} open={open.has(box.machineId)} onFold={onFold} draw={draw} /> : null}
        </View>
      ))}
    </View>
  );
}

type SearchProps = Pick<MachineMapProps, 'query' | 'onQuery'>;

export function Search({ query, onQuery }: SearchProps) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.search}>
      <Ico name="search" color={colors.faint} size={14} />
      <TextInput
        value={query}
        onChangeText={onQuery}
        placeholder={t('command_center.find')}
        accessibilityLabel={t('command_center.find')}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
        style={styles.searchInput}
      />
    </View>
  );
}

export function NothingFound({ query, onQuery }: SearchProps) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.none}>
      <Text style={styles.quiet}>{t('command_center.find.none', query.trim())}</Text>
      <Button small label={t('command_center.find.clear')} onPress={() => onQuery('')} />
    </View>
  );
}

function Head({ box }: { box: MachineBox }) {
  const t = useT();
  const near = box.connection === 'connected';
  return (
    <View style={styles.head}>
      <Text accessibilityRole="header" style={styles.machine} numberOfLines={1}>
        {box.name}
      </Text>
      <Text style={styles.quiet}>{box.count === 1 ? t('command_center.map.session') : t('command_center.map.sessions', box.count)}</Text>
      <View style={styles.connection}>
        <View style={[styles.dot, { backgroundColor: near ? colors.success : colors.warning }]} />
        <Text style={[styles.quiet, !near && { color: colors.warning }]}>{CONNECTION_WORDS[box.connection]}</Text>
      </View>
    </View>
  );
}

function Retry({ box }: { box: MachineBox }) {
  useTheme();
  const t = useT();
  const { trying, reconnect } = useReconnect(box.machineId);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('native.center.reconnect', { machine: box.name })}
      accessibilityState={{ disabled: trying, busy: trying }}
      disabled={trying}
      onPress={reconnect}
      style={({ pressed }) => [styles.fold, pressed && styles.pressed]}
    >
      <Ico name="refresh-cw" color={trying ? colors.muted : colors.fg} size={14} />
      <Text style={trying ? styles.quiet : styles.show}>{trying ? CONNECTION_WORDS.connecting : t('session.view.try_again')}</Text>
    </Pressable>
  );
}

function Folded({ box, open, onFold, draw }: { box: MachineBox; open: boolean; onFold(machineId: string): void; draw(session: CenterSession, folded: boolean): ReactNode }) {
  const t = useT();
  const words = joined(...totals(box.folded).map(([state, count]) => countWords(t, state, count)));
  const does = t(open ? 'command_center.map.fold' : 'command_center.map.show');
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={words}
        accessibilityHint={does}
        accessibilityState={{ expanded: open }}
        onPress={() => onFold(box.machineId)}
        style={({ pressed }) => [styles.fold, pressed && styles.pressed]}
      >
        <View style={styles.hollow} />
        <Text style={[styles.quiet, styles.shrinks]}>{words}</Text>
        <Text style={styles.show}>{does}</Text>
      </Pressable>
      <Fold open={open}>
        <Some items={box.folded}>{(session) => draw(session, true)}</Some>
      </Fold>
    </View>
  );
}

export interface SessionCardProps {
  session: CenterSession;
  since: string;
  number: number;
  total: number;
  chosen: boolean;
  folded: boolean;
  onChoose(session: CenterSession): void;
}

function sameFields<T extends object>(a: T, b: T): boolean {
  const fields = Object.keys(a) as (keyof T)[];
  return fields.length === Object.keys(b).length && fields.every((name) => a[name] === b[name]);
}

export function sameCard<T extends { session: CenterSession }>({ session, ...rest }: T, { session: next, ...others }: T): boolean {
  return (session === next || sameSession(session, next)) && sameFields(rest, others);
}

function sameSession({ question: _, subagents, todo, ...session }: CenterSession, { question: __, subagents: nextSubagents, todo: nextTodo, ...next }: CenterSession): boolean {
  return sameFields(session, next) && !subagents === !nextSubagents && (todo === nextTodo || (!!todo && !!nextTodo && sameFields(todo, nextTodo)));
}

const SessionCard = memo(function SessionCard({ session, since, number, total, chosen, folded, onChoose }: SessionCardProps) {
  useTheme();
  const t = useT();
  const { title, folder, state } = session;
  const todo = folded ? undefined : session.todo;
  const color = stateColor(state);
  const word = stateWord(t, state);
  const place = number ? fillEach(t('command_center.position'), number, total) : '';
  const tasks = todo ? [t('command_center.tasks.heard', fillEach(t('command_center.tasks.done'), todo.done, todo.total)), todo.now] : [];
  return (
    <Pressable
      testID={folded ? 'center-folded' : 'center-card'}
      accessibilityRole="button"
      accessibilityLabel={[title, folder, word, since, place, ...tasks].filter(Boolean).join(', ')}
      accessibilityState={{ selected: chosen }}
      onPress={() => onChoose(session)}
      style={({ pressed }) => [
        folded ? styles.row : styles.card,
        !folded && state === 'needs' && { borderColor: colors.warning },
        chosen && styles.chosen,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.robot, { backgroundColor: alpha(color, 0.14) }]}>
        <Ico name="bot" color={color} size={16} />
      </View>
      <View style={styles.words}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.about}>
          {folder ? (
            <Text style={[styles.quiet, styles.shrinks]} numberOfLines={1}>
              {folder}
            </Text>
          ) : null}
          <Text style={[styles.quiet, styles.standing]} numberOfLines={1}>
            {folder ? ' · ' : ''}
            <Text style={{ color }}>{word}</Text>
            {since ? ` · ${since}` : ''}
          </Text>
        </View>
      </View>
      {number ? <NumberBadge number={number} /> : state === 'working' ? <RowMark mark="working" /> : null}
      {todo ? <TodoLine todo={todo} /> : null}
    </Pressable>
  );
}, sameCard);

const styles = themed(() =>
  StyleSheet.create({
    map: { gap: space.section },
    search: { ...field(), flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch },
    searchInput: { ...lineText(type.body), flex: 1, minHeight: touch },
    none: { alignItems: 'flex-start', gap: space.gap },
    box: { padding: space.inset, gap: space.gap, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.gap, minHeight: 28 },
    machine: { flexShrink: 1, color: colors.fg, fontSize: type.title, fontWeight: '600' },
    connection: { flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 'auto' },
    dot: { width: 6, height: 6, borderRadius: 3 },
    hollow: { width: 7, height: 7, borderRadius: 4, borderWidth: 1, borderColor: colors.muted },
    quiet: { color: colors.muted, fontSize: type.tab },
    shrinks: { flexShrink: 1 },
    cards: { flexDirection: 'row', flexWrap: 'wrap', gap: CARD_GAP },
    card: { ...card(), flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap, minHeight: 56, paddingHorizontal: space.gap, paddingVertical: space.gutter },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch, paddingHorizontal: space.gap, paddingVertical: 4, borderRadius: radius.row, borderWidth: 1, borderColor: 'transparent' },
    chosen: { backgroundColor: colors.raised, borderColor: colors.petal },
    pressed: { backgroundColor: colors.surfaceHover },
    robot: { width: 30, height: 30, borderRadius: radius.row, alignItems: 'center', justifyContent: 'center' },
    words: { flex: 1, gap: 2 },
    title: { color: colors.fg, fontSize: type.body, fontWeight: '500' },
    about: { flexDirection: 'row' },
    standing: { flexShrink: 0, maxWidth: '100%' },
    fold: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch, paddingHorizontal: space.gap, borderRadius: radius.row },
    show: { color: colors.fg, fontSize: type.tab, textDecorationLine: 'underline' },
  }),
);
