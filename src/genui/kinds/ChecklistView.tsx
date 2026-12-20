import { useMemo, useRef, useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { useT, type TextKey } from '../../i18n';
import { alpha, colors, field, radius, space, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { themed, useTheme } from '../../theme/store';
import {
  addChange,
  counted,
  idsUnder,
  indentChange,
  listKind,
  type ListChange,
  movedIds,
  nextStep,
  normalList,
  ordered,
  outdentChange,
  placeOf,
  renameChange,
  runChange,
  runMode,
  runningItem,
  skipChange,
  statusOf,
  steps,
  toggleChange,
} from '../model/checklist';
import { dropIndex } from '../model/kanban';
import type { ChecklistItem, ChecklistSpec, ItemStatus } from '../types';
import { Ask } from '../ui/Ask';
import { useDrag, type DragInfo } from '../ui/drag';
import { ChangesBar, type Edits, useEdits } from '../ui/Details';
import { Chip, GenIcon, styles as parts } from '../ui/parts';
import { color } from '../palette';
import { arr, str } from '../util';
import type { KindProps } from './props';

const k = (key: string) => key as TextKey;

const ROW_H = 44;
const INDENT = 26;

const MINI = {
  grip: [5, 12, 19].flatMap((y) => [<Circle key={`a${y}`} cx={9} cy={y} r={1} />, <Circle key={`b${y}`} cx={15} cy={y} r={1} />]),
  trash: [<Path key="a" d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2M10 11v6M14 11v6" />],
  ban: [<Circle key="a" cx={12} cy={12} r={10} />, <Path key="b" d="m4.9 4.9 14.2 14.2" />],
  indent: [<Path key="a" d="M21 12H11M21 18H11M21 6H11m-8 2 4 4-4 4" />],
  outdent: [<Path key="a" d="M21 12H11M21 18H11M21 6H11M7 8l-4 4 4 4" />],
  circle: [<Circle key="a" cx={12} cy={12} r={10} />],
  'circle-check': [<Circle key="a" cx={12} cy={12} r={10} />, <Path key="b" d="m9 12 2 2 4-4" />],
  'circle-x': [<Circle key="a" cx={12} cy={12} r={10} />, <Path key="b" d="m15 9-6 6M9 9l6 6" />],
  loader: [<Path key="a" d="M21 12a9 9 0 1 1-6.219-8.56" />],
  play: [<Path key="a" d="M6 3l14 9-14 9V3z" />],
  'skip-forward': [<Path key="a" d="M5 4l10 8-10 8V4zM19 5v14" />],
  square: [<Rect key="a" x={4} y={4} width={16} height={16} rx={2} />],
  plus: [<Path key="a" d="M5 12h14M12 5v14" />],
};

export type MiniName = keyof typeof MINI;

export function MiniIcon({ name, color: tint, size = 14 }: { name: MiniName; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {MINI[name]}
    </Svg>
  );
}

const STATUS_ICON: Record<ItemStatus, MiniName> = { done: 'circle-check', running: 'loader', failed: 'circle-x', skipped: 'ban', pending: 'circle' };
const statusTint = (status: ItemStatus): string =>
  ({ done: colors.success, running: colors.accent, failed: colors.danger, skipped: colors.faint, pending: colors.faint })[status];

interface RowDrag {
  item: string;
  parent: string | null;
  start: number;
  dy: number;
  index: number | null;
}

function places(spec: ChecklistSpec): Map<string, number> {
  const out = new Map<string, number>();
  let i = 0;
  for (const top of arr<ChecklistItem>(spec.items)) {
    out.set(top.id, i++ * ROW_H);
    for (const sub of arr<ChecklistItem>(top.items)) out.set(sub.id, i++ * ROW_H);
  }
  return out;
}

function glide() {
  try {
    LayoutAnimation.configureNext(LayoutAnimation.create(140, 'easeInEaseOut', 'opacity'));
  } catch {
  }
}

export function ChecklistView({ surface, onEvent, onAsk }: KindProps<'checklist'>) {
  useTheme();
  const t = useT();
  const base = useMemo(() => normalList(surface.spec), [surface.spec]);
  const edits = useEdits(listKind, base, surface, onEvent);
  const working = edits.working;
  const editable = !!onEvent && !surface.closed;
  const disabled = !edits.editable;
  const mode = runMode(working);
  const stepIds = new Set(steps(working).map((s) => s.id));
  const all = counted(working);
  const done = all.filter((i) => statusOf(i) === 'done').length;

  const [selected, setSelected] = useState<string | null>(null);
  const [renaming, setRenamingState] = useState<{ id: string; text: string } | null>(null);
  // The rename in progress, read by submit and blur (both may come for one edit).
  const renameRef = useRef<{ id: string; text: string } | null>(null);
  const setRenaming = (next: { id: string; text: string } | null) => {
    renameRef.current = next;
    setRenamingState(next);
  };
  const [adding, setAdding] = useState<{ parent: string | null; text: string } | null>(null);
  const [drag, setDragState] = useState<RowDrag | null>(null);
  const held = useRef<RowDrag | null>(null);
  const setDrag = (next: RowDrag | null) => {
    held.current = next;
    setDragState(next);
  };

  const commit = (change: ListChange | null) => {
    if (!change) return;
    glide();
    edits.edit(change);
  };

  const commitNow = (change: ListChange) => {
    glide();
    edits.editAndSend([change]);
  };

  const finishRename = () => {
    const now = renameRef.current;
    if (!now) return;
    setRenaming(null);
    commit(renameChange(working, now.id, now.text));
  };

  const finishAdd = () => {
    if (!adding) return;
    const change = addChange(working, adding.text, adding.parent);
    if (!change) return;
    setAdding(null);
    commit(change);
  };

  const shown: ChecklistSpec =
    !drag || drag.index == null ? working : (ordered(working, drag.parent, movedIds(working, drag.item, drag.parent, drag.index)) ?? working);

  const indexOf = (d: RowDrag): number => {
    const flat = places(working);
    const y = d.start + d.dy + ROW_H / 2;
    const slots = idsUnder(working, d.parent)
      .filter((id) => id !== d.item)
      .map((id) => {
        const subs = d.parent == null ? arr(arr<ChecklistItem>(working.items).find((i) => i.id === id)?.items).length : 0;
        return [flat.get(id) ?? 0, (1 + subs) * ROW_H] as const;
      });
    return dropIndex(y, slots);
  };

  const startDrag = (id: string) => {
    const place = placeOf(working, id);
    if (!place) return;
    setSelected(null);
    setRenaming(null);
    setAdding(null);
    setDrag({ item: id, parent: place.parent, start: places(working).get(id) ?? 0, dy: 0, index: null });
  };

  const moveDrag = (info: DragInfo) => {
    const now = held.current;
    if (!now) return;
    const moved = { ...now, dy: info.dy };
    const index = indexOf(moved);
    if (index !== now.index) glide();
    setDrag({ ...moved, index });
  };

  const endDrag = (info: DragInfo) => {
    const now = held.current;
    setDrag(null);
    if (!now) return;
    const index = indexOf({ ...now, dy: info.dy });
    const items = movedIds(working, now.item, now.parent, index);
    if (idsUnder(working, now.parent).join('\u0000') === items.join('\u0000')) return;
    commit({ op: 'order', parent: now.parent, items });
  };

  const shownTops = places(shown);
  const startTops = places(working);
  const lift = drag ? startTops.get(drag.item)! + drag.dy - (shownTops.get(drag.item) ?? 0) : 0;

  const addField = (parent: string | null) =>
    adding && adding.parent === parent ? (
      <View style={[styles.addField, parent != null && styles.addFieldSub]}>
        <MiniIcon name="plus" color={colors.faint} size={12} />
        <TextInput
          testID="checklist-add-input"
          autoFocus
          value={adding.text}
          onChangeText={(text) => setAdding({ parent, text })}
          onSubmitEditing={finishAdd}
          onBlur={() => setAdding(null)}
          blurOnSubmit={false}
          returnKeyType="done"
          placeholder={t(k(parent == null ? 'genui.checklist.add_placeholder' : 'genui.checklist.add_sub_placeholder'))}
          placeholderTextColor={colors.faint}
          style={styles.addInput}
        />
      </View>
    ) : null;

  const row = (item: ChecklistItem, parent: ChecklistItem | null) => {
    const status = statusOf(item);
    const isDone = status === 'done';
    const label = str(item.label);
    const carried = !!drag && (drag.item === item.id || parent?.id === drag.item);
    const isSelected = selected === item.id && !drag;
    const subs = arr<ChecklistItem>(item.items);
    const progress = subs.length ? `${subs.filter((s) => statusOf(s) === 'done').length}/${subs.length}` : null;
    const canSkip = editable && mode !== null && stepIds.has(item.id) && status !== 'done' && status !== 'running';
    const check = editable ? (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked: isDone, disabled }}
        disabled={disabled}
        hitSlop={12}
        onPress={() => commit(toggleChange(item.id, !isDone))}
        style={styles.check}
      >
        <MiniIcon name={STATUS_ICON[status]} color={statusTint(status)} size={16} />
      </Pressable>
    ) : (
      <View accessibilityRole="image" accessibilityLabel={status} style={styles.check}>
        <MiniIcon name={STATUS_ICON[status]} color={statusTint(status)} size={16} />
      </View>
    );
    const place = placeOf(working, item.id);
    const canIndent = !!place && place.parent == null && place.index > 0 && !subs.length;
    return (
      <View key={item.id}>
        <Pressable
          testID={`checklist-item-${item.id}`}
          accessibilityState={{ selected: isSelected }}
          onPress={() => {
            setSelected(selected === item.id ? null : item.id);
            setAdding(null);
          }}
          style={[
            styles.row,
            { paddingLeft: 8 + (parent ? INDENT : 0) },
            isSelected && styles.rowSelected,
            carried && [styles.rowLifted, { transform: [{ translateY: lift }] }],
          ]}
        >
          {carried && drag?.item === item.id ? <View testID="checklist-lifted" pointerEvents="none" style={StyleSheet.absoluteFill} /> : null}
          {editable ? <Grip id={item.id} label={label} enabled={!disabled} onStart={() => startDrag(item.id)} onMove={moveDrag} onEnd={endDrag} onCancel={() => setDrag(null)} /> : null}
          {check}
          {item.icon ? <GenIcon name={item.icon} tint={color(item.color, colors.muted)} /> : null}
          {renaming?.id === item.id ? (
            <TextInput
              testID="checklist-rename-input"
              autoFocus
              selectTextOnFocus
              value={renaming.text}
              onChangeText={(text) => setRenaming({ id: item.id, text })}
              onSubmitEditing={finishRename}
              onBlur={finishRename}
              returnKeyType="done"
              style={styles.renameInput}
            />
          ) : (
            <View style={styles.title}>
              <Text style={[styles.label, (isDone || status === 'skipped') && styles.labelDone]} numberOfLines={1}>
                {label}
              </Text>
              {item.note ? (
                <Text style={styles.note} numberOfLines={1}>
                  {str(item.note)}
                </Text>
              ) : null}
            </View>
          )}
          {progress ? <Text style={styles.progress}>{progress}</Text> : null}
          {canSkip ? (
            <IconButton
              icon="ban"
              label={t(status === 'skipped' ? 'native.genui.unskip_named' : 'native.genui.skip_named', { label })}
              disabled={disabled}
              on={status === 'skipped'}
              onPress={() => commit(skipChange(item.id, status !== 'skipped'))}
            />
          ) : null}
          {onAsk ? (
            <Ask
              testID={`checklist-ask-${item.id}`}
              label={t(k('genui.checklist.ask_item_named'), label)}
              onPress={() => onAsk({ type: 'item', id: item.id, label })}
            />
          ) : null}
        </Pressable>
        {isSelected && editable ? (
          <View style={[styles.strip, { paddingLeft: 8 + (parent ? INDENT : 0) + 22 }]}>
            <IconButton
              testID={`checklist-rename-${item.id}`}
              glyph="pencil"
              label={t(k('genui.checklist.rename'))}
              disabled={disabled}
              onPress={() => setRenaming({ id: item.id, text: label })}
            />
            {parent ? (
              <IconButton
                testID={`checklist-outdent-${item.id}`}
                icon="outdent"
                label={t(k('genui.checklist.outdent'))}
                disabled={disabled}
                onPress={() => commit(outdentChange(working, item.id))}
              />
            ) : (
              <>
                <IconButton
                  testID={`checklist-indent-${item.id}`}
                  icon="indent"
                  label={t(k('genui.checklist.indent'))}
                  disabled={disabled || !canIndent}
                  onPress={() => commit(indentChange(working, item.id))}
                />
                <IconButton
                  testID={`checklist-sub-${item.id}`}
                  icon="plus"
                  label={t(k('genui.checklist.add_sub_item'))}
                  disabled={disabled}
                  onPress={() => setAdding({ parent: item.id, text: '' })}
                />
              </>
            )}
            <IconButton
              testID={`checklist-remove-${item.id}`}
              icon="trash"
              label={t(k('genui.checklist.remove'))}
              disabled={disabled}
              onPress={() => {
                setSelected(null);
                commit({ op: 'remove', item: item.id });
              }}
            />
          </View>
        ) : null}
        {parent ? null : addField(item.id)}
        {parent ? null : subs.map((sub) => row(sub, item))}
      </View>
    );
  };

  const items = arr<ChecklistItem>(shown.items);
  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={[parts.meta, styles.grow]}>{`${done} ${t('genui.panel.stats.of')} ${all.length} ${t('genui.panel.stats.done')}`}</Text>
        {editable ? (
          <Pressable
            testID="checklist-run-plan"
            accessibilityRole="button"
            accessibilityLabel={t(k(mode !== null ? 'genui.checklist.run_plan_on' : 'genui.checklist.run_plan_off'))}
            accessibilityState={{ selected: mode !== null, disabled }}
            disabled={disabled}
            hitSlop={8}
            onPress={() => commit({ op: 'run_mode', on: mode === null })}
            style={({ pressed }) => [styles.tool, mode !== null && styles.toolOn, pressed && styles.pressed]}
          >
            <Glyph name="list-checks" color={mode !== null ? colors.accent : colors.muted} size={14} />
          </Pressable>
        ) : null}
      </View>
      {mode !== null ? (
        <RunBar
          spec={working}
          editable={editable}
          disabled={disabled}
          onRun={(runAs) => commitNow(runChange(working, runAs))}
          onStop={() => commitNow({ op: 'stop' })}
        />
      ) : null}
      <View>{items.map((i) => row(i, null))}</View>
      {!items.length ? (
        <Text testID="checklist-empty" style={styles.empty}>
          {t(k('genui.checklist.empty'))}
        </Text>
      ) : null}
      {editable
        ? (addField(null) ?? (
            <Pressable
              testID="checklist-add"
              accessibilityRole="button"
              accessibilityLabel={t(k('genui.checklist.add_item'))}
              disabled={disabled}
              onPress={() => {
                setSelected(null);
                setAdding({ parent: null, text: '' });
              }}
              style={styles.add}
            >
              {({ pressed }) => (
                <>
                  <MiniIcon name="plus" color={pressed ? colors.muted : colors.faint} size={12} />
                  <Text style={[styles.addText, pressed && { color: colors.muted }]}>{t(k('genui.checklist.add_item'))}</Text>
                </>
              )}
            </Pressable>
          ))
        : null}
      {editable ? <ChangesBar edits={edits as Edits<unknown, unknown>} unit="genui.panel.changes" send="genui.panel.send" discard="genui.panel.discard" /> : null}
    </View>
  );
}

function Grip({
  id,
  label,
  enabled,
  onStart,
  onMove,
  onEnd,
  onCancel,
}: {
  id: string;
  label: string;
  enabled: boolean;
  onStart(): void;
  onMove(info: DragInfo): void;
  onEnd(info: DragInfo): void;
  onCancel(): void;
}) {
  useTheme();
  const t = useT();
  const { gesture, dragging } = useDrag({ testID: `checklist-grip-${id}-drag`, enabled, onStart, onMove, onEnd, onCancel });
  return (
    <GestureDetector gesture={gesture}>
      <View
        testID={`checklist-grip-${id}`}
        accessible
        accessibilityLabel={t(k('genui.checklist.grip'), label)}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
        style={styles.grip}
      >
        <MiniIcon name="grip" color={dragging ? colors.muted : colors.faint} size={14} />
      </View>
    </GestureDetector>
  );
}

function IconButton({
  testID,
  icon,
  glyph,
  label,
  disabled,
  on,
  onPress,
}: {
  testID?: string;
  icon?: MiniName;
  glyph?: 'pencil';
  label: string;
  disabled?: boolean;
  on?: boolean;
  onPress(): void;
}) {
  useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!on }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed, disabled && parts.disabled]}
    >
      {({ pressed }) => {
        const tint = pressed || on ? colors.fg : colors.muted;
        return glyph ? <Glyph name={glyph} color={tint} size={13} /> : <MiniIcon name={icon ?? 'circle'} color={tint} size={13} />;
      }}
    </Pressable>
  );
}

function RunBar({
  spec,
  editable,
  disabled,
  onRun,
  onStop,
}: {
  spec: ChecklistSpec;
  editable: boolean;
  disabled: boolean;
  onRun(mode: 'all' | 'step'): void;
  onStop(): void;
}) {
  useTheme();
  const t = useT();
  const all = steps(spec);
  const done = all.filter((s) => statusOf(s) === 'done' || statusOf(s) === 'skipped').length;
  const running = runningItem(spec);
  const next = nextStep(spec);
  const mode = runMode(spec);
  const busy = !!running || mode === 'all' || mode === 'step';
  const number = (id: string) => all.findIndex((s) => s.id === id) + 1;
  const status = running
    ? `${t('genui.checklist.running_prefix')} ${number(running.id)} · ${str(running.label)}`
    : next
      ? `${t('genui.checklist.next_prefix')} ${number(next.id)} · ${str(next.label)}`
      : t('genui.checklist.all_done');
  return (
    <View style={styles.runBar}>
      <Chip text={`${done}/${all.length}`} tint={busy ? colors.accent : colors.muted} />
      <Text style={[styles.runStatus]} numberOfLines={1}>
        {status}
      </Text>
      {!editable ? null : busy ? (
        <RunButton icon="square" label={t('genui.checklist.stop')} disabled={disabled} onPress={onStop} />
      ) : (
        <>
          <RunButton icon="skip-forward" label={t('genui.checklist.run_next')} disabled={disabled || !next} onPress={() => onRun('step')} />
          <RunButton icon="play" primary label={t('genui.checklist.run')} disabled={disabled || !next} onPress={() => onRun('all')} />
        </>
      )}
    </View>
  );
}

function RunButton({ icon, label, primary, disabled, onPress }: { icon: MiniName; label: string; primary?: boolean; disabled?: boolean; onPress(): void }) {
  useTheme();
  const tint = primary ? colors.onAccent : colors.fg;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.runButton, primary && styles.runPrimary, pressed && styles.pressed, disabled && parts.disabled]}
    >
      <MiniIcon name={icon} color={tint} size={12} />
      <Text style={[styles.runText, { color: tint }]}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { gap: 2 },
    grow: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: 28 },
    tool: { width: 28, height: 28, borderRadius: radius.row, alignItems: 'center', justifyContent: 'center' },
    toolOn: { backgroundColor: alpha(colors.accent, 0.12) },
    pressed: { backgroundColor: colors.hover },
    runBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.gap,
      minHeight: 40,
      paddingHorizontal: 4,
      marginBottom: 2,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    runStatus: { flex: 1, color: colors.muted, fontSize: 12 },
    runButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: 30,
      paddingHorizontal: 10,
      borderRadius: radius.row,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    runPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
    runText: { fontSize: 12, fontWeight: '600' },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: ROW_H,
      paddingRight: 4,
      borderRadius: radius.small,
      backgroundColor: colors.surface,
    },
    rowSelected: { backgroundColor: alpha(colors.accent, 0.08) },
    rowLifted: {
      zIndex: 10,
      backgroundColor: colors.raised,
      shadowColor: '#000000',
      shadowOpacity: 0.3,
      shadowOffset: { width: 0, height: 6 },
      shadowRadius: 10,
      elevation: 8,
    },
    grip: { width: 16, height: ROW_H, alignItems: 'center', justifyContent: 'center' },
    check: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
    title: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.gap },
    label: { flexShrink: 1, color: colors.fg, fontSize: 13 },
    labelDone: { color: colors.faint, textDecorationLine: 'line-through' },
    note: { flex: 1, minWidth: 0, color: colors.muted, fontSize: 11.5 },
    progress: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 11 },
    renameInput: { ...field(), flex: 1, minHeight: 30, height: 30, paddingVertical: 0, color: colors.fg, fontSize: 13, borderColor: alpha(colors.accent, 0.6) },
    strip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2 },
    iconButton: { width: 32, height: 32, borderRadius: radius.row, alignItems: 'center', justifyContent: 'center' },
    empty: { color: colors.muted, fontSize: 13, paddingHorizontal: space.inset, paddingVertical: space.gap },
    add: { flexDirection: 'row', alignItems: 'center', gap: space.gap, height: 36, paddingHorizontal: space.inset },
    addText: { color: colors.faint, fontSize: type.tab },
    addField: { ...field(), flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, height: 32, marginHorizontal: space.inset, marginVertical: 4, paddingHorizontal: 8 },
    addFieldSub: { marginLeft: 8 + INDENT },
    addInput: { flex: 1, color: colors.fg, fontSize: 13, padding: 0 },
  }),
);
