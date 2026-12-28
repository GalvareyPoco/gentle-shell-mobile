import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../i18n';
import type { SessionTask, SessionTodo, TaskStatus } from '../relay/protocol';
import { colors, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { tasksAround } from './crew';
import { Heading, TodoLine } from './parts';
import { oneLine } from './text';
import { fillEach } from './words';

const FIRST = 5;
const LINE_LETTERS = 300;

const STATES = {
  done: 'command_center.task.done',
  in_progress: 'command_center.task.now',
  blocked: 'command_center.task.blocked',
  pending: 'command_center.task.pending',
} as const satisfies Record<TaskStatus, TextKey>;

function markColor(status: TaskStatus): string {
  switch (status) {
    case 'done':
      return colors.success;
    case 'in_progress':
      return colors.petal;
    case 'blocked':
      return colors.warning;
    default:
      return colors.muted;
  }
}

export function Tasks({ todo, tasks }: { todo: SessionTodo; tasks: readonly SessionTask[] }) {
  useTheme();
  const t = useT();
  const [all, setAll] = useState(false);
  const shown = useMemo(() => (all ? tasks : tasksAround(tasks, FIRST)), [all, tasks]);
  return (
    <View style={styles.part}>
      <View style={styles.head}>
        <Heading style={styles.label}>{t('command_center.tasks')}</Heading>
        {tasks.length ? <Text style={styles.count}>{fillEach(t('command_center.tasks.done'), todo.done, todo.total)}</Text> : null}
      </View>
      {tasks.length ? null : <TodoLine todo={todo} />}
      {shown.map((task, i) => (
        <Task key={i} task={task} />
      ))}
      {tasks.length > FIRST ? <Button small kind="ghost" label={all ? t('command_center.map.fewer') : t('command_center.tasks.more', tasks.length - FIRST)} onPress={() => setAll(!all)} style={styles.more} /> : null}
    </View>
  );
}

function Task({ task: { title, status, note } }: { task: SessionTask }) {
  const t = useT();
  const name = oneLine(title, LINE_LETTERS);
  const about = note && (status === 'in_progress' || status === 'blocked') ? oneLine(note, LINE_LETTERS) : '';
  const says = about && status === 'blocked' ? t('command_center.task.waits', about) : about;
  const state = t(STATES[status]);
  const color = markColor(status);
  return (
    <View testID="center-task" accessible accessibilityLabel={[name, state, says].filter(Boolean).join(', ')} style={styles.task}>
      <View style={[styles.mark, { borderColor: color }]}>
        {status === 'done' ? <Ico name="check" color={color} size={10} /> : null}
        {status === 'in_progress' ? <View style={[styles.dot, { backgroundColor: color }]} /> : null}
        {status === 'blocked' ? <Text style={[styles.bang, { color }]}>!</Text> : null}
      </View>
      <View style={styles.words}>
        <Text style={[styles.name, status === 'done' && styles.over, status === 'in_progress' && styles.now]}>{name}</Text>
        {says ? <Text style={[styles.note, status === 'blocked' && { color }]}>{says}</Text> : null}
      </View>
      {status === 'pending' || status === 'done' ? null : <Text style={[styles.state, { color }]}>{state}</Text>}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    part: { gap: 4 },
    head: { flexDirection: 'row', alignItems: 'flex-end', gap: space.gap },
    label: { flex: 1 },
    count: { color: colors.muted, fontSize: type.tab },
    task: { flexDirection: 'row', alignItems: 'flex-start', gap: space.gap, paddingVertical: 4 },
    mark: { width: 16, height: 16, marginTop: 2, borderRadius: 5, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    dot: { width: 8, height: 8, borderRadius: 4 },
    bang: { fontSize: 10, lineHeight: 13, fontWeight: '700' },
    words: { flex: 1, gap: 2 },
    name: { color: colors.fg, fontSize: type.body },
    over: { color: colors.muted },
    now: { fontWeight: '600' },
    note: { color: colors.muted, fontSize: type.tab },
    state: { fontSize: type.tab },
    more: { alignSelf: 'flex-start' },
  }),
);
