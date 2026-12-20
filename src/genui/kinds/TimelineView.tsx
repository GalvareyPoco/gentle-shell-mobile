import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { G, Line, Path, Polygon, Polyline, Rect as SvgRect, Text as SvgText } from 'react-native-svg';

import { formatMonth, formatShortDate, useT } from '../../i18n';
import { alpha, colors, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { PAD } from '../layout/graph';
import { axisLabels, BAR_H, DAY_W, GANTT_LABEL_W, GANTT_ROW, ganttLayout, roundedPath, taskAt, todayChip, xOfDay, type GanttLayout, type Rect } from '../layout/timeline';
import {
  addDependencyChange,
  addTaskChange,
  criticalPath,
  days,
  late as lateOf,
  setDatesChange,
  type Task,
  taskIndex,
  type Timeline,
  type TimelineChange,
  timelineKind,
  timelineOf,
} from '../model/timeline';
import { COLORS, color } from '../palette';
import { textWidth } from '../util';
import { Ask } from '../ui/Ask';
import { Canvas } from '../ui/Canvas';
import { ChangesBar, type Edits, useEdits } from '../ui/Details';
import { styles as parts } from '../ui/parts';
import { chevron, Details, DetailsAction, Grab, LineIcon, useText } from '../ui/Island';
import type { KindProps } from './props';

const AXIS_H = 26;
const AXIS_ROOM = 34;
const AXIS_FONT = 10.5;
const TODAY_FONT = 10.5;
const CHIP_PAD = 6;
const MS_DAY = 86400000;

type Grip = 'move' | 'start' | 'end';
type Drag = { kind: 'bar'; id: string; grip: Grip; dx: number } | { kind: 'link'; id: string; start: { x: number; y: number }; dx: number; dy: number };

const groupTone = (i: number): string => [COLORS.blue, COLORS.green, COLORS.purple, COLORS.teal, COLORS.yellow, COLORS.pink][i % 6];

function taskTone(t: Task, l: GanttLayout): string {
  const g = t.group == null ? -1 : l.groups.findIndex((x) => x.name === t.group);
  return color(t.color, g >= 0 ? groupTone(g) : COLORS.blue);
}

function dragged(t: Task, grip: Grip, dx: number): [number, number] {
  const d = Math.round(dx / DAY_W);
  if (grip === 'move') return [t.start + d, t.end + d];
  if (grip === 'start') return [Math.min(t.start + d, t.end), t.end];
  return [t.start, Math.max(t.end + d, t.start)];
}

const linkKey = (task: string, on: string) => `d:${task}\n${on}`;

export function TimelineView({ surface, onEvent, onAsk, full }: KindProps<'timeline'>) {
  const { version } = useTheme();
  const t = useT();
  const tx = useText();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const agents = useMemo(() => timelineOf(surface.spec), [surface.spec, version]);
  const edits = useEdits(timelineKind, agents, surface, onEvent);
  const tl = edits.working;
  const base = useMemo(() => ganttLayout(tl), [tl]);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [today] = useState(() => Math.floor(Date.now() / MS_DAY));
  const editable = edits.editable;

  // A bar drag previews its dates on the axis it started on.
  const shown = useMemo<Timeline>(() => {
    if (drag?.kind !== 'bar') return tl;
    const at = taskIndex(tl, drag.id);
    if (at < 0) return tl;
    const [start, end] = dragged(tl.tasks[at], drag.grip, drag.dx);
    const tasks = tl.tasks.map((x, i) => (i === at ? { ...x, start, end: x.milestone ? start : end } : x));
    return { tasks };
  }, [tl, drag]);
  const l = useMemo(() => (shown === tl ? base : ganttLayout(shown, base.origin)), [shown, tl, base]);
  const critical = useMemo(() => criticalPath(shown), [shown]);
  const late = useMemo(() => lateOf(shown), [shown]);

  const go = (change: TimelineChange | null, after?: string | null) => {
    if (!change || !edits.edit(change)) return;
    if (after !== undefined) setSelected(after);
  };
  const bar = <ChangesBar edits={edits as Edits<unknown, unknown>} unit="genui.panel.changes" send="genui.panel.send" discard="genui.panel.discard" />;

  if (!tl.tasks.length) {
    return (
      <View style={styles.wrap}>
        {editable ? <AddTask onPress={() => go(addTaskChange(tl, today))} label={tx('native.genui.timeline.add', 'Add a task')} /> : null}
        <Text style={parts.meta}>{t('native.genui.empty_timeline')}</Text>
        {bar}
      </View>
    );
  }

  const drop = (d: Drag) => {
    setDrag(null);
    if (d.kind === 'bar') {
      const task = tl.tasks[taskIndex(tl, d.id)];
      if (!task) return;
      const [start, end] = dragged(task, d.grip, d.dx);
      go(setDatesChange(tl, d.id, start, end));
      return;
    }
    const target = taskAt(base, { x: d.start.x + d.dx, y: d.start.y + d.dy });
    const id = target == null ? null : tl.tasks[target].id;
    if (!id || id === d.id) return;
    go(addDependencyChange(tl, id, d.id), linkKey(id, d.id));
  };

  const b = l.bounds;
  const bottom = b.y + b.h;
  const right = b.x + b.w;
  const w = Math.ceil(b.w + 2 * PAD);
  const h = Math.ceil(b.h + AXIS_ROOM + PAD);
  const ox = PAD - b.x;
  const oy = AXIS_ROOM;
  const place = (r: Rect) => ({ left: r.x + ox, top: r.y + oy, width: r.w, height: r.h });

  // Day lines at 100 %: a day is 26 px, so every day is drawn.
  const ticks: { day: number }[] = [];
  const weekends: number[] = [];
  for (let day = l.origin; day <= l.last; day++) {
    ticks.push({ day });
    if ((((day + 3) % 7) + 7) % 7 >= 5) weekends.push(day);
  }
  const todayX = xOfDay(l, today) + DAY_W / 2;
  const todayOn = today >= l.origin && today <= l.last;
  const todayText = tx('genui.timeline.today', 'Today');
  const chip = todayChip(l.origin, today, textWidth(todayText, TODAY_FONT) + 2 * CHIP_PAD + 2);
  const labels = axisLabels({
    origin: l.origin,
    last: l.last,
    today,
    month: (day) => formatMonth(day, t.language),
    fontSize: AXIS_FONT * type.codeScale,
    chipW: chip.w,
  });
  const label = t('genui.panel.title.timeline');

  const linkColor = (di: number, ti: number) => {
    const task = shown.tasks[ti].id;
    const on = shown.tasks[di].id;
    if (selected === linkKey(task, on)) return colors.accent;
    if (late.some(([a, c]) => a === di && c === ti)) return colors.danger;
    const onPath = critical.some((id, k) => k > 0 && critical[k - 1] === on && id === task);
    return onPath ? alpha(colors.accent, 0.8) : alpha(colors.muted, 0.85);
  };

  return (
    <View style={[styles.wrap, full && styles.full]}>
      {editable ? <AddTask onPress={() => go(addTaskChange(tl, today))} label={tx('native.genui.timeline.add', 'Add a task')} /> : null}
      <Canvas width={w} height={h} full={full} fit locked={!!drag} label={label}>
        <View style={{ width: w, height: h }}>
          <Svg width={w} height={h} viewBox={`${b.x - PAD} ${-AXIS_ROOM} ${w} ${h}`} accessibilityLabel={label}>
            {weekends.map((day) => (
              <SvgRect key={`w${day}`} x={xOfDay(l, day)} y={0} width={DAY_W} height={bottom} fill={alpha(colors.surface, 0.3)} />
            ))}
            {ticks.map((tick) => (
              <Line key={`t${tick.day}`} x1={xOfDay(l, tick.day)} y1={0} x2={xOfDay(l, tick.day)} y2={bottom} stroke={colors.border} strokeWidth={1} />
            ))}
            {l.groups.map((g) => (
              <SvgRect key={`g${g.name}`} x={g.rect.x} y={g.rect.y} width={g.rect.w} height={g.rect.h} fill={alpha(colors.surface, 0.6)} />
            ))}
            {l.rows.map((r, i) => (
              <Line key={`r${i}`} x1={-GANTT_LABEL_W} y1={r.y + r.h} x2={right} y2={r.y + r.h} stroke={alpha(colors.border, 0.7)} strokeWidth={1} />
            ))}
            <Line x1={0} y1={0} x2={0} y2={bottom} stroke={colors.borderStrong} strokeWidth={1} />
            {todayOn ? <Line x1={todayX} y1={-AXIS_ROOM} x2={todayX} y2={bottom} stroke={alpha(colors.accent, 0.8)} strokeWidth={1.5} /> : null}
            {l.links.map(([di, ti, points]) => {
              const stroke = linkColor(di, ti);
              const picked = selected === linkKey(shown.tasks[ti].id, shown.tasks[di].id);
              const end = points[points.length - 1];
              const before = points[points.length - 2];
              return (
                <G key={`k${shown.tasks[ti].id}-${shown.tasks[di].id}`}>
                  <Path
                    testID={`genui-tl-path-${shown.tasks[ti].id}-${shown.tasks[di].id}`}
                    d={roundedPath(points)}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={picked ? 2 : 1.5}
                  />
                  <Polyline points={chevron(end, before)} fill="none" stroke={stroke} strokeWidth={picked ? 2 : 1.5} strokeLinecap="round" strokeLinejoin="round" />
                </G>
              );
            })}
            {shown.tasks.map((task, i) => {
              if (!task.milestone) return null;
              const r = l.bars[i];
              const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
              const diamond = (s: number) => `${c.x},${c.y - s} ${c.x + s},${c.y} ${c.x},${c.y + s} ${c.x - s},${c.y}`;
              return (
                <G key={`ms${task.id}`}>
                  {critical.includes(task.id) ? <Polygon points={diamond(r.w / 2 + 4)} fill={colors.accent} /> : null}
                  <Polygon points={diamond(r.w / 2 + 2)} fill={taskTone(task, l)} />
                </G>
              );
            })}
            {drag?.kind === 'link' ? (
              <Line x1={drag.start.x} y1={drag.start.y} x2={drag.start.x + drag.dx} y2={drag.start.y + drag.dy} stroke={colors.accent} strokeWidth={1.5} strokeDasharray="4 3" />
            ) : null}
            <SvgRect x={b.x - PAD} y={-AXIS_ROOM} width={w} height={AXIS_H} fill={alpha(colors.surface, 0.92)} />
            <Line x1={b.x - PAD} y1={-AXIS_ROOM + AXIS_H} x2={b.x - PAD + w} y2={-AXIS_ROOM + AXIS_H} stroke={colors.border} strokeWidth={1} />
            {labels.map((a) => (
              <SvgText key={`a${a.day}`} testID={`genui-tl-tick-${a.day}`} x={a.x} y={-AXIS_ROOM + 17} fill={colors.faint} fontSize={AXIS_FONT * type.codeScale} fontFamily={type.monoFamily}>
                {a.text}
              </SvgText>
            ))}
          </Svg>

          {todayOn ? (
            <View pointerEvents="none" style={[styles.today, { left: chip.x + ox, top: 4 }]}>
              <Text style={styles.todayText}>{todayText}</Text>
            </View>
          ) : null}

          {l.groups.map((g, gi) => (
            <View key={`gh${g.name}`} pointerEvents="none" style={[styles.group, { left: -GANTT_LABEL_W + 10 + ox, top: g.rect.y + oy, height: g.rect.h, width: GANTT_LABEL_W - 20 }]}>
              <View style={[styles.dot, { backgroundColor: groupTone(gi) }]} />
              <Text style={styles.groupText} numberOfLines={1}>
                {g.name}
              </Text>
            </View>
          ))}

          {shown.tasks.map((task, i) => {
            const row = l.rows[i];
            const picked = selected === `t:${task.id}`;
            return (
              <Pressable
                key={`n${task.id}`}
                testID={`genui-tl-label-${task.id}`}
                accessibilityRole="button"
                accessibilityLabel={task.label}
                onPress={() => setSelected(`t:${task.id}`)}
                style={({ pressed }) => [
                  styles.name,
                  { left: -GANTT_LABEL_W + 4 + ox, top: row.y + 3 + oy, height: GANTT_ROW - 6, width: GANTT_LABEL_W - 12 },
                  picked && styles.namePicked,
                  pressed && styles.pressed,
                ]}
              >
                {task.milestone ? <LineIcon name="flag" color={taskTone(task, l)} size={11} /> : null}
                <Text style={[styles.nameText, picked && { color: colors.accent }]} numberOfLines={1}>
                  {task.label}
                </Text>
              </Pressable>
            );
          })}

          {l.links.map(([di, ti, points]) => {
            const task = shown.tasks[ti].id;
            const on = shown.tasks[di].id;
            const k = Math.max(1, Math.floor(points.length / 2));
            const at = { x: (points[k - 1].x + points[k].x) / 2, y: (points[k - 1].y + points[k].y) / 2 };
            return (
              <Pressable
                key={`dep${task}-${on}`}
                testID={`genui-tl-dep-${task}-${on}`}
                accessibilityRole="button"
                accessibilityLabel={`${shown.tasks[ti].label}${tx('genui.timeline.depends_mid', ' waits for ')}${shown.tasks[di].label}`}
                onPress={() => setSelected(linkKey(task, on))}
                style={[styles.depHit, { left: at.x + ox - 16, top: at.y + oy - 16 }]}
              />
            );
          })}

          {shown.tasks.map((task, i) => {
            const bar = l.bars[i];
            const tone = taskTone(task, l);
            const picked = selected === `t:${task.id}`;
            const isLate = late.some(([, x]) => x === i);
            const onPath = critical.includes(task.id);
            const progress = task.progress == null ? null : task.progress / 100;
            const grip = Math.min(16, bar.w / 3);
            const touch = (g: Grip) => ({
              draggable: editable,
              onTap: () => setSelected(`t:${task.id}`),
              onStart: () => {
                setSelected(`t:${task.id}`);
                setDrag({ kind: 'bar', id: task.id, grip: g, dx: 0 });
              },
              onMove: (info: { dx: number }) => setDrag({ kind: 'bar', id: task.id, grip: g, dx: info.dx }),
              onEnd: (info: { dx: number }) => drop({ kind: 'bar', id: task.id, grip: g, dx: info.dx }),
              onCancel: () => setDrag(null),
            });
            return (
              <Grab
                key={`bar${task.id}`}
                testID={`genui-tl-bar-${task.id}`}
                label={`${task.label}, ${formatShortDate(task.start, t.language)} – ${formatShortDate(task.end, t.language)}`}
                style={[
                  place(bar),
                  task.milestone
                    ? styles.milestone
                    : {
                        ...styles.bar,
                        backgroundColor: alpha(tone, 0.22),
                        borderWidth: picked ? 2 : onPath ? 1.5 : 1,
                        borderColor: picked ? colors.accent : isLate ? colors.danger : onPath ? colors.accent : alpha(tone, 0.7),
                      },
                ]}
                {...touch('move')}
              >
                {!task.milestone && progress != null ? (
                  <View pointerEvents="none" style={styles.fillClip}>
                    <View style={{ height: '100%', width: bar.w * progress, backgroundColor: alpha(tone, 0.45) }} />
                  </View>
                ) : null}
                {!task.milestone && progress != null && bar.w >= 44 ? (
                  <View pointerEvents="none" style={styles.percent}>
                    <Text style={styles.percentText}>{`${Math.round(progress * 100)}%`}</Text>
                  </View>
                ) : null}
                {!task.milestone && editable ? (
                  <>
                    <Grab testID={`genui-tl-start-${task.id}`} label={tx('native.genui.timeline.start', 'Start of {label}', { label: task.label })} style={[styles.grip, { left: 0, width: grip }]} {...touch('start')} />
                    <Grab testID={`genui-tl-end-${task.id}`} label={tx('native.genui.timeline.end', 'End of {label}', { label: task.label })} style={[styles.grip, { right: 0, width: grip }]} {...touch('end')} />
                  </>
                ) : null}
              </Grab>
            );
          })}

          {editable
            ? shown.tasks.map((task, i) => {
                const bar = l.bars[i];
                const start = { x: bar.x + bar.w, y: bar.y + bar.h / 2 };
                const picked = selected === `t:${task.id}`;
                return (
                  <Grab
                    key={`link${task.id}`}
                    testID={`genui-tl-link-${task.id}`}
                    label={tx('native.genui.timeline.link', 'Link {label} to another task: long-press and drag onto it', { label: task.label })}
                    style={[styles.linkHit, { left: start.x + 11 + ox - 14, top: start.y + oy - 14 }]}
                    draggable
                    onStart={() => setDrag({ kind: 'link', id: task.id, start, dx: 0, dy: 0 })}
                    onMove={(info) => setDrag({ kind: 'link', id: task.id, start, dx: info.dx, dy: info.dy })}
                    onEnd={(info) => drop({ kind: 'link', id: task.id, start, dx: info.dx, dy: info.dy })}
                    onCancel={() => setDrag(null)}
                  >
                    <View style={[styles.link, { opacity: picked ? 1 : 0.55 }]} />
                  </Grab>
                );
              })
            : null}
        </View>
      </Canvas>
      {selected ? (
        <TimelineDetails
          tl={shown}
          layout={l}
          selected={selected}
          critical={critical}
          late={late}
          full={full}
          editable={editable}
          onAsk={onAsk}
          onRemove={(change) => go(change, null)}
        />
      ) : null}
      {editable && !full ? (
        <Text style={parts.meta}>
          {tx('native.genui.timeline.hint', 'Long-press a bar to move it, its ends to resize · long-press ● and drag onto another task to link · tap for details')}
        </Text>
      ) : null}
      {bar}
    </View>
  );
}

function AddTask({ onPress, label }: { onPress: () => void; label: string }) {
  useTheme();
  return (
    <View style={styles.toolbar}>
      <DetailsAction testID="genui-tl-add" icon="plus" label={label} onPress={onPress} />
    </View>
  );
}

function TimelineDetails({
  tl,
  layout,
  selected,
  critical,
  late,
  full,
  editable,
  onAsk,
  onRemove,
}: {
  tl: Timeline;
  layout: GanttLayout;
  selected: string;
  critical: string[];
  late: [number, number][];
  full?: boolean;
  editable: boolean;
  onAsk: KindProps<'timeline'>['onAsk'];
  onRemove: (change: TimelineChange) => void;
}) {
  useTheme();
  const t = useT();
  const tx = useText();
  const ask = t('genui.timeline.ask');
  const nameOf = (id: string) => tl.tasks.find((x) => x.id === id)?.label ?? id;
  if (selected.startsWith('t:')) {
    const ti = taskIndex(tl, selected.slice(2));
    const task = tl.tasks[ti];
    if (!task) return null;
    const date = (d: number) => formatShortDate(d, t.language);
    const count = (n: number) => `${n} ${n === 1 ? tx('genui.timeline.counts.days.one', 'day') : tx('genui.timeline.counts.days.other', 'days')}`;
    const span = task.milestone
      ? `${date(task.start)} · ${tx('genui.timeline.milestone', 'milestone')}`
      : task.start === task.end
        ? `${date(task.start)} · ${count(1)}`
        : `${date(task.start)} – ${date(task.end)} · ${count(days(task))}`;
    return (
      <Details testID="genui-tl-details" tone={taskTone(task, layout)} icon={task.milestone ? 'flag' : 'chart-gantt'} title={task.label} full={full}>
        <Text style={styles.line}>{span}</Text>
        {task.progress != null ? <Text style={styles.line}>{`${task.progress}${tx('genui.timeline.progress_suffix', '% done')}`}</Text> : null}
        {task.dependsOn.length ? (
          <Text style={styles.line}>{`${tx('genui.timeline.after_prefix', 'After')} ${task.dependsOn.map(nameOf).join(', ')}`}</Text>
        ) : null}
        {late
          .filter(([, x]) => x === ti)
          .map(([di]) => (
            <Text key={di} style={[styles.line, { color: colors.danger }]}>
              {`${tx('genui.timeline.starts_before_prefix', 'Starts before')} “${tl.tasks[di].label}” ${tx('genui.timeline.starts_before_suffix', 'ends')}`}
            </Text>
          ))}
        {critical.length > 1 && critical.includes(task.id) ? (
          <Text style={[styles.line, { color: colors.accent }]}>{tx('genui.timeline.critical_path', 'On the critical path')}</Text>
        ) : null}
        <View style={styles.actions}>
          {onAsk ? <Ask variant="action" testID="genui-tl-ask" label={ask} text={ask} onPress={() => onAsk({ type: 'task', label: task.label })} /> : null}
          {editable ? (
            <DetailsAction testID="genui-tl-delete" icon="trash" label={tx('genui.timeline.delete', 'Delete')} onPress={() => onRemove({ op: 'remove_task', task: task.id })} />
          ) : null}
        </View>
      </Details>
    );
  }
  const [task, on] = selected.slice(2).split('\n');
  const first = nameOf(task);
  const second = nameOf(on);
  return (
    <Details testID="genui-tl-details" tone={colors.info} icon="link" title={`${first}${tx('genui.timeline.depends_mid', ' waits for ')}${second}`} full={full}>
      <View style={styles.actions}>
        {editable ? (
          <DetailsAction testID="genui-tl-unlink" icon="unlink" label={tx('genui.timeline.remove', 'Remove')} onPress={() => onRemove({ op: 'remove_dependency', task, on })} />
        ) : null}
        {onAsk ? <Ask variant="action" testID="genui-tl-ask" label={ask} text={ask} onPress={() => onAsk({ type: 'dependency', task: first, on: second })} /> : null}
      </View>
    </Details>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { gap: space.gap },
    full: { flex: 1 },
    toolbar: { flexDirection: 'row', justifyContent: 'flex-end' },
    today: { position: 'absolute', paddingHorizontal: CHIP_PAD, borderRadius: radius.pill, backgroundColor: alpha(colors.accent, 0.16), borderWidth: 1, borderColor: alpha(colors.accent, 0.4) },
    todayText: { color: colors.accent, fontSize: TODAY_FONT },
    group: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 6 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    groupText: { flex: 1, color: colors.muted, fontSize: 11.5, fontWeight: '600' },
    name: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, borderRadius: 6 },
    namePicked: { backgroundColor: alpha(colors.accent, 0.1) },
    nameText: { flex: 1, color: colors.fg, fontSize: 12.5 },
    pressed: { backgroundColor: colors.surfaceHover },
    bar: { position: 'absolute', borderRadius: 6 },
    milestone: { position: 'absolute', borderRadius: BAR_H / 2 },
    fillClip: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 5, overflow: 'hidden' },
    percent: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 8, justifyContent: 'center' },
    percentText: { color: colors.fg, fontSize: 10 * type.codeScale, fontFamily: type.monoFamily },
    grip: { position: 'absolute', top: 0, bottom: 0 },
    linkHit: { position: 'absolute', width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
    link: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: colors.accent, backgroundColor: colors.surface },
    depHit: { position: 'absolute', width: 32, height: 32, borderRadius: 16 },
    line: { color: colors.muted, fontSize: 12 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  }),
);
