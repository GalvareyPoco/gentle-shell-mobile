import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { useT } from '../../i18n';
import { alpha, codeSize, colors, motion, space, springCurve, type } from '../../theme';
import { useStyle, type TodoStyle } from '../../theme/appearance';
import { Glyph } from '../../theme/Glyph';
import { island } from '../../theme/surfaces';
import { Appear, Spinner } from '../../ui/motion';
import { planChanges, planProgress, selectPlan, type PlanProgress, type TodoStatus, type TodoTask } from '../plan';
import { cardHead } from '../tools';
import type { Item, ToolItem } from '../types';
import { themed, useTheme } from '../../theme/store';

const LINE_ROW = 30;
const LINE_TOP = 8;
export const LINE_ROOM = LINE_TOP + LINE_ROW + 3 + 7 + 2 + 6;
const CORNER_W = 220;
const CORNER_OPEN_W = 320;
const CORNER_EDGE = 16;
const CARD_ROWS = 3;
const DRAWER_TUCK = 14;
const MAX_BODY = 288;
const ROW = 24;
const ROW_NOTE = 38;
const STEP_ROWS = 6;
const BOARD_BODY = 280;
export const NOTICE_MS = 4000;

interface Props {
  items: readonly Item[];
  open: boolean;
  onToggle(): void;
}

export function tone(p: PlanProgress): string {
  return p.total > 0 && p.done === p.total ? colors.success : p.blocked > 0 ? colors.warning : colors.accent;
}

function statusColor(status: string): string {
  switch (status) {
    case 'done':
      return colors.success;
    case 'in_progress':
      return colors.accent;
    case 'blocked':
      return colors.warning;
    case 'dropped':
      return colors.faint;
    default:
      return colors.borderStrong;
  }
}

function usePlan(items: readonly Item[]) {
  const tasks = useMemo(() => selectPlan(items), [items]);
  return tasks?.length ? { tasks, progress: planProgress(tasks) } : null;
}

export function ProgressRing({ fraction, color, size }: { fraction: number; color: string; size: number }) {
  useTheme();
  const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  const r = (size * (17 / 25)) / 2 - 1.5;
  const total = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size}>
      <Circle cx={size / 2} cy={size / 2} r={r + 1} stroke={colors.borderStrong} strokeWidth={2} fill="none" />
      {f > 0 ? (
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={2}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${total * f} ${total}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      ) : null}
    </Svg>
  );
}

function Heading({ progress }: { progress: PlanProgress }) {
  useTheme();
  const t = useT();
  const finished = progress.done === progress.total;
  return (
    <View style={styles.heading}>
      <Glyph name="list-todo" color={tone(progress)} size={12} />
      <Text style={styles.headingTitle}>{t('session.todo.title')}</Text>
      <Text style={[styles.count, { color: finished ? colors.success : colors.muted }]}>{`${progress.done}/${progress.total}`}</Text>
    </View>
  );
}

function ProgressBar({ progress }: { progress: PlanProgress }) {
  useTheme();
  return (
    <View style={styles.bar}>
      <View style={[styles.barFill, { width: `${(progress.total ? progress.done / progress.total : 0) * 100}%`, backgroundColor: tone(progress) }]} />
    </View>
  );
}

const TITLE_TONE: Record<TodoStatus, [string, string]> = themed(() => ({
  done: [colors.muted, colors.faint],
  in_progress: [colors.fg, colors.accent],
  blocked: [colors.fg, colors.warning],
  dropped: [colors.muted, colors.faint],
  pending: [colors.fg, colors.faint],
}));

function TaskRow({ task }: { task: TodoTask }) {
  useTheme();
  const note = task.note?.trim();
  const [titleColor, noteColor] = TITLE_TONE[task.status as TodoStatus] ?? TITLE_TONE.pending;
  return (
    <View
      accessible
      accessibilityLabel={`${task.title}, ${task.status.replace('_', ' ')}`}
      style={[styles.row, { height: note ? ROW_NOTE : ROW }, task.status === 'in_progress' && { backgroundColor: alpha(colors.accent, 0.07) }]}
    >
      <Badge status={task.status as TodoStatus} />
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={[styles.rowTitle, { color: titleColor }, task.status === 'done' && styles.struck]}>
          {task.title}
        </Text>
        {note ? (
          <Text numberOfLines={1} style={[styles.note, { color: noteColor }]}>
            {note}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function Badge({ status }: { status: TodoStatus }) {
  useTheme();
  switch (status) {
    case 'done':
      return (
        <View style={[styles.disc, { backgroundColor: alpha(colors.success, 0.14), borderColor: alpha(colors.success, 0.3) }]}>
          <Glyph name="check" color={colors.success} size={10} strokeWidth={2.5} />
        </View>
      );
    case 'in_progress':
      return (
        <View style={[styles.disc, { backgroundColor: alpha(colors.accent, 0.08), borderColor: alpha(colors.accent, 0.55) }]}>
          <View style={[styles.live, { backgroundColor: colors.accent }]} />
        </View>
      );
    case 'blocked':
      return (
        <View style={[styles.disc, { backgroundColor: alpha(colors.warning, 0.12), borderColor: alpha(colors.warning, 0.32) }]}>
          <Text style={styles.bang}>!</Text>
        </View>
      );
    case 'dropped':
      return (
        <View style={[styles.disc, { borderColor: alpha(colors.faint, 0.3) }]}>
          <View style={styles.dash} />
        </View>
      );
    default:
      return <View style={[styles.disc, { borderColor: colors.borderStrong }]} />;
  }
}

function TaskList({ tasks, label, maxHeight = MAX_BODY, testID }: { tasks: readonly TodoTask[]; label: string; maxHeight?: number; testID?: string }) {
  useTheme();
  return (
    <ScrollView testID={testID} accessibilityLabel={label} style={{ maxHeight }} contentContainerStyle={styles.list}>
      {tasks.map((task, i) => (
        <TaskRow key={i} task={task} />
      ))}
    </ScrollView>
  );
}

function useToggleLabel(open: boolean) {
  const t = useT();
  return open ? t('session.todo.hide') : t('session.todo.show');
}

export function todoFolds(look: TodoStyle, items: readonly Item[]): boolean {
  const tasks = selectPlan(items)?.length ?? 0;
  if (look === 'island' || look === 'panel') return false;
  if (look === 'card') return tasks > CARD_ROWS;
  return tasks > 0 || (look === 'board' && runSteps(items).length > 0);
}

export function TodoChip({ items, open, onToggle }: Props) {
  useTheme();
  const plan = usePlan(items);
  const label = useToggleLabel(open);
  if (!plan) return null;
  const { progress } = plan;
  const title = progress.current?.title ?? '';
  const text = title ? `${progress.done}/${progress.total} · ${[...title].slice(0, 22).join('')}${[...title].length > 22 ? '…' : ''}` : `${progress.done}/${progress.total}`;
  return (
    <Pressable
      testID="todo-chip"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      onPress={onToggle}
      hitSlop={6}
      style={({ pressed }) => [styles.chip, pressed && { backgroundColor: colors.surfaceHover }]}
    >
      <Glyph name="list-todo" color={tone(progress)} size={12} />
      <Text numberOfLines={1} style={styles.chipText}>
        {text}
      </Text>
    </Pressable>
  );
}

export function TodoOver({ look, items, open, onToggle }: Props & { look: TodoStyle }) {
  useTheme();
  if (look === 'line') return <LineBar items={items} open={open} onToggle={onToggle} />;
  if (look === 'corner') return <CornerWidget items={items} open={open} onToggle={onToggle} />;
  return null;
}

function LineBar({ items, open, onToggle }: Props) {
  useTheme();
  const t = useT();
  const plan = usePlan(items);
  const label = useToggleLabel(open);
  if (!plan) return null;
  const { tasks, progress } = plan;
  const current = progress.current;
  return (
    <View pointerEvents="box-none" style={styles.lineLayer}>
      {open ? <Pressable accessible={false} onPress={onToggle} style={StyleSheet.absoluteFill} /> : null}
      <View testID="todo-line" style={[styles.lineCard, open && styles.lifted]}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={onToggle} style={styles.lineRow}>
          {current ? (
            <View style={styles.current}>
              <Badge status={current.status as TodoStatus} />
              <Text numberOfLines={1} style={styles.currentText}>
                {current.title}
              </Text>
            </View>
          ) : (
            <Text style={styles.allDone}>{t('session.todo.all_done')}</Text>
          )}
          <Text style={[styles.count, { color: colors.muted }]}>{`${progress.done}/${progress.total}`}</Text>
          <View style={open ? styles.flip : null}>
            <Glyph name="chevron-down" color={colors.faint} size={12} />
          </View>
        </Pressable>
        <View style={styles.segments}>
          {tasks.map((task, i) => (
            <View key={i} testID="todo-segment" style={[styles.segment, { backgroundColor: statusColor(task.status) }]} />
          ))}
        </View>
        {open ? (
          <View style={styles.lineList}>
            <TaskList tasks={tasks} label={t('session.todo.panel_tasks')} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function CornerWidget({ items, open, onToggle }: Props) {
  useTheme();
  const t = useT();
  const plan = usePlan(items);
  const { todoCorner } = useStyle();
  const label = useToggleLabel(open);
  if (!plan) return null;
  const { tasks, progress } = plan;
  const current = progress.current;
  const at = current ? tasks.indexOf(current) : -1;
  const next = at >= 0 ? tasks.slice(at + 1).find((task) => task.status === 'pending') : undefined;
  const top = todoCorner.startsWith('top');
  const left = todoCorner.endsWith('left');
  const head = (
    <Pressable key="head" accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={onToggle} style={styles.cornerHead}>
      <ProgressRing fraction={progress.total ? progress.done / progress.total : 0} color={tone(progress)} size={22} />
      <View style={styles.cornerText}>
        <Text style={[styles.count, { color: colors.muted }]}>{`${progress.done}/${progress.total}`}</Text>
        <Text numberOfLines={1} style={[styles.cornerTitle, current?.status === 'blocked' && { color: colors.warning }]}>
          {current?.title ?? t('session.todo.all_done')}
        </Text>
        {next && !open ? (
          <Text numberOfLines={1} style={styles.cornerNext}>
            {`${t('session.todo.next.prefix')} ${next.title}`}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
  const list = open ? <TaskList key="list" tasks={tasks} label={t('session.todo.panel_tasks')} /> : null;
  return (
    <View
      testID="todo-corner"
      style={[
        styles.corner,
        { width: open ? CORNER_OPEN_W : CORNER_W },
        top ? { top: CORNER_EDGE } : { bottom: CORNER_EDGE },
        left ? { left: CORNER_EDGE } : { right: CORNER_EDGE },
      ]}
    >
      {top ? [head, list] : [list, head]}
    </View>
  );
}

export function TodoAbove({ look, items, open, onToggle, working = false }: Props & { look: TodoStyle; working?: boolean }) {
  useTheme();
  if (look === 'chip') return open ? <ChipList items={items} open={open} onToggle={onToggle} /> : null;
  if (look === 'card') return <TodoCard items={items} open={open} onToggle={onToggle} />;
  if (look === 'board') return <TodoBoard items={items} open={open} onToggle={onToggle} working={working} />;
  return null;
}

function ChipList({ items }: Props) {
  useTheme();
  const t = useT();
  const plan = usePlan(items);
  if (!plan) return null;
  return (
    <Appear>
      <View testID="todo-chip-list" style={[island(), styles.chipList]}>
        <View style={styles.chipHead}>
          <Heading progress={plan.progress} />
        </View>
        <TaskList tasks={plan.tasks} label={t('session.todo.panel_tasks')} />
      </View>
    </Appear>
  );
}

function TodoCard({ items, open, onToggle }: Props) {
  useTheme();
  const t = useT();
  const plan = usePlan(items);
  if (!plan) return null;
  const { tasks, progress } = plan;
  const at = progress.current ? tasks.indexOf(progress.current) : tasks.length - 1;
  const folded = !open && tasks.length > CARD_ROWS;
  const start = folded ? Math.min(Math.max(0, at - 1), tasks.length - CARD_ROWS) : 0;
  const shown = folded ? tasks.slice(start, start + CARD_ROWS) : tasks;
  const more = open ? t('session.todo.show_less') : `+${tasks.length - shown.length} ${t('session.todo.more')}`;
  return (
    <Appear>
      <View testID="todo-card" style={styles.card}>
        <View style={styles.cardHead}>
          <Heading progress={progress} />
          <View style={styles.flex}>
            <ProgressBar progress={progress} />
          </View>
        </View>
        <TaskList tasks={shown} label={t('session.todo.panel_tasks')} />
        {tasks.length > CARD_ROWS ? (
          <Pressable accessibilityRole="button" accessibilityLabel={more} accessibilityState={{ expanded: open }} onPress={onToggle} hitSlop={8} style={styles.more}>
            <Text style={styles.moreText}>{more}</Text>
          </Pressable>
        ) : null}
      </View>
    </Appear>
  );
}

function runSteps(items: readonly Item[]): ToolItem[] {
  let from = 0;
  for (let i = items.length - 1; i >= 0; i--)
    if (items[i].kind === 'user') {
      from = i + 1;
      break;
    }
  return items.slice(from).filter((item): item is ToolItem => item.kind === 'tool' && item.name !== 'todo');
}

function TodoBoard({ items, open, onToggle, working }: Props & { working: boolean }) {
  useTheme();
  const t = useT();
  const plan = usePlan(items);
  const steps = useMemo(() => runSteps(items).slice(-STEP_ROWS), [items]);
  if (!plan && !steps.length) return null;
  const progress = plan?.progress;
  const title = progress?.current?.title ?? (working ? t('session.todo.board_working') : plan ? t('session.todo.all_done') : t('session.todo.board_title'));
  return (
    <View testID="todo-board" style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? t('session.todo.board_fold') : t('session.todo.board_unfold')}
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={styles.cardHead}
      >
        <Glyph name="list-todo" color={progress ? tone(progress) : colors.muted} size={12} />
        <Text numberOfLines={1} style={[styles.currentText, styles.flex]}>
          {title}
        </Text>
        {progress ? <Text style={[styles.count, { color: colors.muted }]}>{`${progress.done}/${progress.total}`}</Text> : null}
        <View style={open ? styles.flip : null}>
          <Glyph name="chevron-down" color={colors.faint} size={12} />
        </View>
      </Pressable>
      {open ? (
        <ScrollView style={{ maxHeight: BOARD_BODY }} contentContainerStyle={styles.boardBody}>
          {plan ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionLabel}>
                {t('session.todo.title')}
              </Text>
              {plan.tasks.map((task, i) => (
                <TaskRow key={i} task={task} />
              ))}
            </View>
          ) : null}
          {steps.length ? (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionLabel}>
                {t('session.todo.board_activity')}
              </Text>
              {steps.map((step) => (
                <StepLine key={step.key} step={step} />
              ))}
            </View>
          ) : null}
        </ScrollView>
      ) : null}
    </View>
  );
}

function StepLine({ step }: { step: ToolItem }) {
  useTheme();
  const head = cardHead(step);
  return (
    <View accessible accessibilityLabel={[head.title, head.subject, step.status].filter(Boolean).join(', ')} style={styles.step}>
      <View style={styles.marker}>
        {step.status === 'running' ? <Spinner color={colors.accent} size={10} /> : <View style={[styles.dot, { backgroundColor: step.status === 'failed' ? colors.danger : colors.faint }]} />}
      </View>
      <Text numberOfLines={1} style={styles.stepTitle}>
        {head.title}
      </Text>
      <Text numberOfLines={1} style={styles.stepSubject}>
        {head.subject}
      </Text>
    </View>
  );
}

export function TodoRing({ items, open, onToggle }: Props) {
  useTheme();
  const plan = usePlan(items);
  const label = useToggleLabel(open);
  if (!plan) return null;
  const { progress } = plan;
  return (
    <Pressable
      testID="todo-ring"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      onPress={onToggle}
      hitSlop={8}
      style={({ pressed }) => [styles.ring, pressed && { backgroundColor: colors.surfaceHover }]}
    >
      <ProgressRing fraction={progress.total ? progress.done / progress.total : 0} color={tone(progress)} size={16} />
      <Text style={[styles.count, { color: progress.done === progress.total ? colors.success : colors.muted }]}>{`${progress.done}/${progress.total}`}</Text>
    </Pressable>
  );
}

export function TodoDrawer({ items, open, onToggle }: Props) {
  useTheme();
  const t = useT();
  const plan = usePlan(items);
  const reduced = useReducedMotion();
  const rise = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!open) return;
    if (reduced) rise.value = 1;
    else rise.value = withTiming(1, { duration: motion.todoMorph.duration, easing: springCurve });
  }, [open, reduced, rise]);
  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - Math.min(1, rise.value)) * 60 }], opacity: Math.min(1, rise.value * 2) }));
  if (!plan || !open) return null;
  return (
    <View testID="todo-drawer" style={styles.drawerClip} pointerEvents="box-none">
      <Animated.View style={[styles.drawer, sheet]}>
        <View style={styles.drawerHead}>
          <Heading progress={plan.progress} />
          <View style={styles.flex}>
            <ProgressBar progress={plan.progress} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('session.todo.hide')} onPress={onToggle} hitSlop={10} style={styles.close}>
            <Glyph name="chevron-down" color={colors.faint} size={12} />
          </Pressable>
        </View>
        <TaskList tasks={plan.tasks} label={t('session.todo.panel_tasks')} />
        <View style={{ height: DRAWER_TUCK }} />
      </Animated.View>
    </View>
  );
}

export function TodoNotices({ items }: { items: readonly Item[] }) {
  useTheme();
  const t = useT();
  const { todoToasts } = useStyle();
  const tasks = useMemo(() => selectPlan(items), [items]);
  const before = useRef<readonly TodoTask[] | null>(tasks);
  const [notice, setNotice] = useState<{ title: string; count: string; at: number } | null>(null);
  useEffect(() => {
    const was = before.current;
    before.current = tasks;
    if (!tasks || !was || was === tasks || !todoToasts) return;
    const done = planChanges(was, tasks).filter((c) => c.kind === 'done');
    if (!done.length) return;
    const p = planProgress(tasks);
    setNotice({ title: done[done.length - 1].title, count: `${p.done}/${p.total}`, at: Date.now() });
  }, [tasks, todoToasts]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return (
    <View pointerEvents="box-none" style={styles.noticeLayer}>
      <Appear>
        <View testID="task-notice" accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Pressable accessibilityRole="button" accessibilityHint={t('files.viewer.banner.dismiss_why')} onPress={() => setNotice(null)} style={[island(), styles.notice]}>
            <Glyph name="check" color={colors.success} size={14} />
            <View style={styles.flex}>
              <Text style={styles.noticeTitle}>{`${t('session.todo.task_done.prefix')} ${notice.count}`}</Text>
              <Text numberOfLines={2} style={styles.noticeBody}>
                {notice.title}
              </Text>
            </View>
          </Pressable>
        </View>
      </Appear>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headingTitle: { color: colors.fg, fontSize: 11.5, fontWeight: '500' },
  count: { fontFamily: type.monoFamily, fontSize: codeSize(10.5) },
  bar: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.border },
  barFill: { height: 4, borderRadius: 2 },
  list: { padding: 10, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, borderRadius: 8 },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: { fontSize: 12 },
  struck: { textDecorationLine: 'line-through' },
  note: { fontSize: 10.5 },
  disc: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  live: { width: 6, height: 6, borderRadius: 3 },
  bang: { color: colors.warning, fontSize: 10, fontWeight: '600', lineHeight: 12 },
  dash: { width: 6, height: 1.5, borderRadius: 1, backgroundColor: colors.faint },
  flip: { transform: [{ rotate: '180deg' }] },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 24, paddingHorizontal: 6, borderRadius: 6, flexShrink: 1, minWidth: 0 },
  chipText: { flexShrink: 1, color: colors.muted, fontSize: 12 },
  chipList: { marginHorizontal: 12 },
  chipHead: { paddingHorizontal: 12, paddingTop: 10 },
  lineLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 5 },
  lineCard: {
    position: 'absolute',
    top: LINE_TOP,
    left: 12,
    right: 12,
    overflow: 'hidden',
    borderRadius: 12,
    backgroundColor: colors.popover,
    borderWidth: 1,
    borderColor: alpha(colors.borderStrong, 0.6),
  },
  lifted: { shadowColor: '#000000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  lineRow: { height: LINE_ROW, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  current: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  currentText: { flexShrink: 1, color: colors.fg, fontSize: 12 },
  allDone: { flex: 1, color: colors.success, fontSize: 12 },
  segments: { flexDirection: 'row', gap: 3, height: 3, marginHorizontal: 12, marginBottom: 7 },
  segment: { flex: 1, height: 3, borderRadius: 2 },
  lineList: { borderTopWidth: 1, borderTopColor: colors.border },
  corner: {
    position: 'absolute',
    zIndex: 5,
    maxWidth: '90%',
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.popover,
    borderWidth: 1,
    borderColor: alpha(colors.borderStrong, 0.8),
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  cornerHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cornerText: { flex: 1, minWidth: 0 },
  cornerTitle: { color: colors.fg, fontSize: 11.5 },
  cornerNext: { color: colors.faint, fontSize: 10.5 },
  card: { marginHorizontal: 12, padding: 12, gap: 8, borderRadius: 12, backgroundColor: alpha(colors.surface, 0.55), borderWidth: 1, borderColor: colors.border },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 24 },
  more: { paddingHorizontal: 8 },
  moreText: { color: colors.muted, fontSize: 12 },
  boardBody: { gap: space.inset },
  section: { gap: 2 },
  sectionLabel: { color: colors.faint, fontSize: type.group, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase', paddingHorizontal: 8, paddingBottom: 4 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 22, paddingHorizontal: 8 },
  marker: { width: 14, alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2 },
  stepTitle: { flexShrink: 0, maxWidth: '50%', color: colors.fg, fontSize: 12 },
  stepSubject: { flex: 1, minWidth: 0, color: colors.faint, fontFamily: type.monoFamily, fontSize: codeSize(11) },
  ring: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 20, paddingHorizontal: 4, borderRadius: 6 },
  drawerClip: { position: 'absolute', left: 12, right: 12, bottom: '100%', marginBottom: -DRAWER_TUCK, overflow: 'hidden' },
  drawer: {
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    backgroundColor: colors.popover,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: alpha(colors.borderStrong, 0.8),
  },
  drawerHead: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 },
  close: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  noticeLayer: { position: 'absolute', top: 8, left: 12, right: 12, alignItems: 'center', zIndex: 6 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, maxWidth: 420 },
  noticeTitle: { color: colors.fg, fontSize: 12.5, fontWeight: '600' },
  noticeBody: { color: colors.muted, fontSize: 12 },
}));
