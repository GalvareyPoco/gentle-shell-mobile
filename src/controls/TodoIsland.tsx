import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { useT } from '../i18n';
import { planProgress, selectPlan, type TodoStatus, type TodoTask } from '../conversation/plan';
import type { Item } from '../conversation/types';
import { alpha, colors, motion, springCurve, type } from '../theme';
import { Glyph } from '../theme/Glyph';
import { PopIn } from '../theme/live';
import { themed, useTheme } from '../theme/store';
import { useBackFolds } from '../ui/useBackClose';

const PILL = 36;
const PILL_W = 200;
const CARD_W = 420;
const MAX_BODY = 288;
const LIST_PAD = 10;
const ROW = 24;
const ROW_NOTE = 38;
const ROW_GAP = 2;
const BARS = [8, 12, 9, 14, 11, 6];
const WIDE = 800;
const EDGE = 24;
const TOP = 10;
const FRAME = 2;
const BELOW = 12;
export const TODO_BAND = TOP + PILL + FRAME;


function contentHeight(tasks: readonly TodoTask[]): number {
  if (!tasks.length) return 0;
  const rows = tasks.reduce((h, t) => h + (t.note?.trim() ? ROW_NOTE : ROW), 0);
  return rows + ROW_GAP * (tasks.length - 1) + 2 * LIST_PAD;
}

export function TodoIsland({ items, inFront = false }: { items: readonly Item[]; inFront?: boolean }) {
  useTheme();
  const tr = useT();
  const plan = useMemo(() => selectPlan(items), [items]);
  const [open, setOpen] = useState(false);
  useBackFolds(() => setOpen(false), inFront && open && !!plan?.length);
  const [pane, setPane] = useState(360);
  const [paneHeight, setPaneHeight] = useState(Infinity);
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    const to = open ? 1 : 0;
    if (reduced) t.value = to;
    else t.value = withTiming(to, { duration: motion.todoMorph.duration, easing: open ? springCurve : Easing.out(Easing.cubic) });
  }, [open, reduced, t]);
  const body = Math.max(0, Math.min(contentHeight(plan ?? []), MAX_BODY, paneHeight - TOP - PILL - FRAME - BELOW));
  const full = Math.max(PILL_W, Math.min(pane - 32, CARD_W));
  const card = useAnimatedStyle(() => ({ width: PILL_W + (full - PILL_W) * t.value, height: 2 + PILL + body * Math.max(0, t.value) }));
  const fade = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, t.value / 0.55)) }));
  if (!plan?.length) return null;
  const { done, total } = planProgress(plan);
  const allDone = done === total;
  const color = allDone ? colors.success : colors.accent;
  const filled = Math.round((done / total) * Math.min(total, BARS.length));
  return (
    <View
      testID="todo-layer"
      pointerEvents="box-none"
      style={styles.layer}
      onLayout={(e: LayoutChangeEvent) => {
        setPane(e.nativeEvent.layout.width);
        setPaneHeight(e.nativeEvent.layout.height);
      }}
    >
      {open ? <Pressable testID="todo-outside" accessible={false} onPress={() => setOpen(false)} style={StyleSheet.absoluteFill} /> : null}
      <View testID="todo-slot" pointerEvents="box-none" style={[styles.slot, pane >= WIDE && styles.docked]}>
      <PopIn>
        <Animated.View style={[styles.card, { shadowColor: color }, card]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={open ? tr('session.todo.hide') : tr('session.todo.show')}
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((now) => !now)}
            style={({ pressed }) => [styles.pill, open && styles.pillOpen, pressed && { backgroundColor: alpha(colors.surfaceHover, 0.45) }]}
          >
            <View style={[styles.badge, { backgroundColor: alpha(color, 0.14) }]}>
              <Glyph name="list-todo" color={color} size={12} />
            </View>
            <Text style={styles.title}>{tr('session.todo.title')}</Text>
            <Text style={[styles.count, { color: allDone ? colors.success : colors.muted }]}>{`${done}/${total}`}</Text>
            <View style={styles.spacer} />
            <View style={styles.bars}>
              {BARS.slice(0, Math.max(1, Math.min(total, BARS.length))).map((h, i) => (
                <View key={i} style={[styles.bar, { height: h, backgroundColor: i < filled ? color : colors.border }]} />
              ))}
            </View>
            <View style={open ? styles.flip : null}>
              <Glyph name="chevron-down" color={colors.faint} size={12} />
            </View>
          </Pressable>
          {open ? (
            <Animated.View testID="todo-body" style={[styles.body, { height: body }, fade]}>
              <ScrollView accessibilityLabel={tr('session.todo.panel_tasks')} contentContainerStyle={styles.list}>
                {plan.map((task, i) => (
                  <TaskRow key={i} task={task} />
                ))}
              </ScrollView>
            </Animated.View>
          ) : null}
        </Animated.View>
      </PopIn>
      </View>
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

const styles = themed(() => StyleSheet.create({
  layer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 5 },
  slot: { position: 'absolute', top: TOP, left: 0, right: 0, alignItems: 'center' },
  docked: { alignItems: 'flex-end', paddingRight: EDGE },
  card: {
    overflow: 'hidden',
    borderRadius: 19,
    backgroundColor: colors.popover,
    borderWidth: 1,
    borderColor: alpha(colors.borderStrong, 0.8),
    shadowOpacity: 0.3,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  pill: { height: PILL, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 18 },
  pillOpen: { borderBottomWidth: 1, borderBottomColor: colors.border, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  badge: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.fg, fontSize: 11.5, fontWeight: '500' },
  count: { fontFamily: type.monoFamily, fontSize: 10.5 },
  spacer: { flex: 1 },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  bar: { width: 3, borderRadius: 2 },
  flip: { transform: [{ rotate: '180deg' }] },
  body: { overflow: 'hidden' },
  list: { padding: LIST_PAD, gap: ROW_GAP },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, borderRadius: 8 },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: { fontSize: 12 },
  struck: { textDecorationLine: 'line-through' },
  note: { fontSize: 10.5 },
  disc: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  live: { width: 6, height: 6, borderRadius: 3 },
  bang: { color: colors.warning, fontSize: 10, fontWeight: '600', lineHeight: 12 },
  dash: { width: 6, height: 1.5, borderRadius: 1, backgroundColor: colors.faint },
}));
