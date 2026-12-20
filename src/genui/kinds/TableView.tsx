import { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT, type TextKey } from '../../i18n';
import { alpha, colors, radius, space, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import {
  cellText,
  type Column,
  columnsOf,
  cycleSort,
  editable as isEditable,
  fillColumns,
  linkUrl,
  type Row,
  rowLabel,
  rowsOf,
  selectable,
  selectionOf,
  setCell,
  type Sort,
  statusTone,
  tableChanges,
  tableEvent,
  type TableWork,
  type Tone,
  toggleAll,
  toggleRow,
  valueFromText,
  visibleRows,
} from '../model/table';
import { str, textWidth } from '../util';
import { Ask } from '../ui/Ask';
import { Chip, ErrorText, useSend } from '../ui/parts';
import type { KindProps } from './props';
import { themed, useTheme } from '../../theme/store';

const K = (key: string) => key as TextKey;

const TONE: Record<Tone, string> = themed(() => ({ success: colors.success, danger: colors.error, warning: colors.warning, info: colors.info, muted: colors.muted }));

/** Typed columns are as wide as their values (px at 100 %); text columns fit their text. */
const TYPED_WIDTH: Partial<Record<Column['type'], number>> = { number: 96, date: 112, status: 136, link: 110 };
const ROW_H = 40;
const BORDER = 1;
const ROW_PAD = 6;
const PICK_W = 30;
const ASK_W = 30;
const CELL_GAP = 4;

function Cell({ value, column }: { value: unknown; column: Column }) {
  useTheme();
  const t = useT();
  const text = cellText(value);
  if (!text) return <Text style={[styles.cell, styles.faint]}>—</Text>;
  if (column.type === 'status') return <Chip text={text} tint={TONE[statusTone(text)]} label={t('native.genui.status', { status: text })} />;
  const url = column.type === 'link' ? linkUrl(value) : null;
  if (url) {
    return (
      <Text style={[styles.cell, styles.link]} numberOfLines={1} accessibilityRole="link" onPress={() => void Linking.openURL(url)}>
        {text}
      </Text>
    );
  }
  const code = column.type === 'number' || column.type === 'date';
  return (
    <Text style={[styles.cell, code && styles.code, column.type === 'date' && styles.muted, { textAlign: column.align }]} numberOfLines={1}>
      {text}
    </Text>
  );
}

function Box({ on }: { on: boolean }) {
  useTheme();
  return <View style={[styles.box, on && styles.boxOn]}>{on ? <Glyph name="check" color={colors.onAccent} size={12} strokeWidth={3} /> : null}</View>;
}

export function TableView({ surface, onEvent, onAsk }: KindProps<'table'>) {
  useTheme();
  const t = useT();
  const spec = surface.spec;
  const columns = useMemo(() => columnsOf(spec), [spec]);
  const base = useMemo<TableWork>(() => {
    const rows = rowsOf(spec, columns);
    return { rows, selection: selectionOf(spec, rows) };
  }, [spec, columns]);
  const [work, setWork] = useState<TableWork>(base);
  const [sort, setSort] = useState<Sort>(() =>
    spec.sort?.column ? { column: str(spec.sort.column), direction: spec.sort.direction === 'desc' ? 'desc' : 'asc' } : null,
  );
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<{ row: string; column: string; text: string } | null>(null);
  const [refused, setRefused] = useState('');
  const { send, waiting, sent, error } = useSend(onEvent);
  const live = !!onEvent && !surface.closed;
  const canSelect = selectable(spec) && live;
  const canEdit = isEditable(spec) && live;
  const locked = waiting || sent;
  const shown = useMemo(() => visibleRows(work.rows, columns, sort, filter), [work.rows, columns, sort, filter]);
  const changes = useMemo(() => tableChanges(columns, base, work), [columns, base, work]);
  const onlySelection = changes.length > 0 && changes.every((c) => c.op === 'select');
  const allOn = shown.length > 0 && shown.every((r) => work.selection.includes(r.id));

  const natural = useMemo(
    () =>
      columns.map(
        (c) =>
          TYPED_WIDTH[c.type] ??
          Math.min(260, Math.max(96, textWidth(c.label, 12) + 30, ...work.rows.map((r) => textWidth(cellText(r.cells[c.key]), 13) + 24))),
      ),
    [columns, work.rows],
  );
  const [room, setRoom] = useState(0);
  const items = columns.length + (canSelect ? 1 : 0) + (onAsk ? 1 : 0);
  const besides = 2 * BORDER + 2 * ROW_PAD + (canSelect ? PICK_W : 0) + (onAsk ? ASK_W : 0) + CELL_GAP * Math.max(0, items - 1);
  const widths = useMemo(() => fillColumns(natural, columns.map((c) => c.type), room - besides), [natural, columns, room, besides]);

  const select = (id: string) => {
    if (!canSelect || locked) return;
    setWork((w) => ({ ...w, selection: toggleRow(w.rows, w.selection, id) }));
  };
  const selectAll = () => {
    if (!canSelect || locked) return;
    setWork((w) => ({ ...w, selection: toggleAll(w.rows, w.selection, shown.map((r) => r.id)) }));
  };
  const startEdit = (row: Row, column: Column) => {
    if (!canEdit || locked) return;
    setRefused('');
    setEditing({ row: row.id, column: column.key, text: cellText(row.cells[column.key]) });
  };
  const finishEdit = () => {
    const edit = editing;
    if (!edit) return;
    setEditing(null);
    const column = columns.find((c) => c.key === edit.column);
    if (!column) return;
    const read = valueFromText(column, edit.text);
    if ('error' in read) return setRefused(t('genui.table.needs_number' as TextKey, read.error));
    setRefused('');
    setWork((w) => ({ ...w, rows: setCell(w.rows, edit.row, edit.column, read.value) }));
  };
  const discard = () => {
    setEditing(null);
    setRefused('');
    setWork(base);
  };

  if (!columns.length) return <Text style={styles.cell}>{t('native.genui.empty_table')}</Text>;
  const count =
    shown.length === work.rows.length
      ? `${work.rows.length} ${t(K('genui.table.rows'))}`
      : `${shown.length} ${t(K('genui.table.of'))} ${work.rows.length} ${t(K('genui.table.rows'))}`;
  const pending = changes.length === 1 ? t(K('genui.panel.changes.one')) : t(K('genui.panel.changes.other'));

  return (
    <View style={styles.wrap}>
      <View style={styles.toolbar}>
        <View style={styles.filter}>
          <Glyph name="search" color={colors.faint} size={13} />
          <TextInput
            testID="genui-table-filter"
            accessibilityLabel={t(K('genui.table.filter_placeholder'))}
            value={filter}
            onChangeText={setFilter}
            placeholder={t(K('genui.table.filter_placeholder'))}
            placeholderTextColor={colors.faint}
            autoCorrect={false}
            autoCapitalize="none"
            style={styles.filterInput}
          />
        </View>
        <Text testID="genui-table-count" style={styles.count}>
          {count}
        </Text>
      </View>
      <ScrollView
        horizontal
        testID="genui-table-scroll"
        style={styles.scroll}
        accessibilityLabel={t('genui.panel.title.table')}
        onLayout={(e) => setRoom(e.nativeEvent.layout.width)}
      >
        <View>
          <View style={[styles.row, styles.head]}>
            {canSelect ? (
              <Pressable
                testID="genui-table-all"
                accessibilityRole="checkbox"
                accessibilityLabel={t(K('genui.table.select_all'))}
                accessibilityState={{ checked: allOn, disabled: locked }}
                disabled={locked}
                onPress={selectAll}
                hitSlop={6}
                style={styles.pick}
              >
                <Box on={allOn} />
              </Pressable>
            ) : null}
            {columns.map((c, i) => {
              const on = sort?.column === c.key ? sort.direction : null;
              return (
                <Pressable
                  key={c.key}
                  testID={`genui-th-${c.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={t('native.genui.sort_by', { column: c.label })}
                  accessibilityValue={{ text: t(K(on === 'asc' ? 'genui.table.sorted_ascending' : on === 'desc' ? 'genui.table.sorted_descending' : 'genui.table.unsorted')) }}
                  accessibilityState={{ selected: !!on }}
                  onPress={() => setSort((s) => cycleSort(s, c.key))}
                  style={[styles.th, { width: widths[i], justifyContent: c.align === 'right' ? 'flex-end' : c.align === 'center' ? 'center' : 'flex-start' }]}
                >
                  <Text style={[styles.thText, on && styles.thOn]} numberOfLines={1}>
                    {c.label}
                  </Text>
                  {on ? <Glyph name={on === 'asc' ? 'arrow-up' : 'arrow-down'} color={colors.accent} size={12} /> : null}
                </Pressable>
              );
            })}
            {onAsk ? <View style={styles.ask} /> : null}
          </View>
          {shown.length === 0 ? (
            <Text testID="genui-table-empty" style={[styles.cell, styles.muted, styles.empty]}>
              {t(K('genui.table.empty'))}
            </Text>
          ) : (
            shown.map((r) => {
              const on = work.selection.includes(r.id);
              const label = rowLabel(r, columns);
              return (
                <Pressable
                  key={r.id}
                  testID={`genui-row-${r.id}`}
                  accessible={false}
                  accessibilityState={{ selected: on }}
                  disabled={!canSelect || locked}
                  onPress={() => select(r.id)}
                  style={({ pressed }) => [styles.row, styles.body, pressed && styles.pressed, on && styles.picked]}
                >
                  {canSelect ? (
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel={t('native.genui.select_row', { row: label })}
                      accessibilityState={{ checked: on, disabled: locked }}
                      disabled={locked}
                      onPress={() => select(r.id)}
                      hitSlop={6}
                      style={styles.pick}
                    >
                      <Box on={on} />
                    </Pressable>
                  ) : null}
                  {columns.map((c, i) => {
                    const id = `genui-cell-${r.id}-${c.key}`;
                    const box = [styles.td, { width: widths[i], alignItems: c.align === 'right' ? 'flex-end' : c.align === 'center' ? 'center' : 'flex-start' }] as const;
                    if (editing?.row === r.id && editing.column === c.key) {
                      return (
                        <View key={c.key} testID={id} style={box}>
                          <TextInput
                            testID={`genui-cell-input-${r.id}-${c.key}`}
                            accessibilityLabel={t(K('genui.table.edit_cell'), { column: c.label, row: label })}
                            value={editing.text}
                            autoFocus
                            selectTextOnFocus
                            keyboardType={c.type === 'number' ? 'numbers-and-punctuation' : 'default'}
                            returnKeyType="done"
                            onChangeText={(text) => setEditing((e) => (e ? { ...e, text } : e))}
                            onSubmitEditing={finishEdit}
                            onBlur={finishEdit}
                            style={[styles.cellInput, c.type === 'number' && styles.code]}
                          />
                        </View>
                      );
                    }
                    if (canEdit) {
                      return (
                        <Pressable
                          key={c.key}
                          testID={id}
                          accessibilityRole="button"
                          accessibilityLabel={`${c.label}: ${cellText(r.cells[c.key]) || '—'}`}
                          accessibilityHint={t(K('genui.table.edit_cell'), { column: c.label, row: label })}
                          accessibilityActions={[{ name: 'longpress' }]}
                          onAccessibilityAction={() => startEdit(r, c)}
                          disabled={locked}
                          onPress={() => select(r.id)}
                          onLongPress={() => startEdit(r, c)}
                          style={box}
                        >
                          <Cell value={r.cells[c.key]} column={c} />
                        </Pressable>
                      );
                    }
                    return (
                      <View key={c.key} testID={id} style={box}>
                        <Cell value={r.cells[c.key]} column={c} />
                      </View>
                    );
                  })}
                  {onAsk ? (
                    <View style={styles.ask}>
                      <Ask label={t('genui.table.ask_row_named', label)} onPress={() => onAsk({ type: 'row', id: r.id, label })} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })
          )}
        </View>
      </ScrollView>
      {refused ? (
        <View style={styles.refused}>
          <Glyph name="circle-x" color={colors.error} size={13} />
          <Text style={styles.refusedText}>{refused}</Text>
        </View>
      ) : null}
      {live && (changes.length > 0 || sent) ? (
        <View style={styles.footer}>
          {!sent && !onlySelection ? <Text style={styles.count}>{`${changes.length} ${pending}`}</Text> : null}
          <View style={styles.spacer} />
          {!sent ? (
            <Pressable testID="genui-table-discard" accessibilityRole="button" accessibilityLabel={t(K('genui.panel.discard'))} disabled={waiting} onPress={discard} hitSlop={6} style={styles.discard}>
              <Text style={styles.discardText}>{t(K('genui.panel.discard'))}</Text>
            </Pressable>
          ) : null}
          <Pressable
            testID="genui-table-send"
            accessibilityRole="button"
            accessibilityState={{ disabled: locked }}
            disabled={locked}
            onPress={() => void send(tableEvent(surface, base, work))}
            hitSlop={6}
            style={({ pressed }) => [styles.send, pressed && styles.sendDown, locked && styles.off]}
          >
            {!sent ? <Glyph name="arrow-up" color={colors.onAccent} size={12} /> : null}
            <Text style={[styles.sendText, sent && styles.sentText]}>
              {sent
                ? onlySelection
                  ? t('native.genui.selection_sent')
                  : t('genui.panel.sent')
                : onlySelection
                  ? t('native.genui.send_selection')
                  : t(K('genui.panel.send'))}
            </Text>
          </Pressable>
        </View>
      ) : null}
      <ErrorText text={error} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: space.gap },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  filter: {
    flex: 1,
    maxWidth: 280,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: radius.row,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.well,
  },
  filterInput: { flex: 1, color: colors.fg, fontSize: type.tab, paddingVertical: 6 },
  count: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 11 },
  scroll: { borderRadius: radius.row, borderWidth: BORDER, borderColor: colors.border, flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: ROW_PAD, gap: CELL_GAP },
  head: { minHeight: 34, backgroundColor: colors.well },
  body: { minHeight: ROW_H, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: alpha(colors.border, 0.6) },
  pressed: { backgroundColor: colors.hover },
  picked: { backgroundColor: alpha(colors.accent, 0.1) },
  th: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, minHeight: 34 },
  thText: { color: colors.muted, fontSize: 11, fontWeight: '600', flexShrink: 1 },
  thOn: { color: colors.fg },
  td: { paddingHorizontal: 6, paddingVertical: 4, minHeight: ROW_H, justifyContent: 'center' },
  cell: { color: colors.fg, fontSize: 13 },
  code: { fontFamily: type.monoFamily, fontSize: 12.5 },
  muted: { color: colors.muted },
  faint: { color: colors.faint },
  empty: { padding: space.inset },
  link: { color: colors.accent },
  cellInput: {
    alignSelf: 'stretch',
    minHeight: 30,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.small,
    borderWidth: 1,
    borderColor: alpha(colors.accent, 0.6),
    backgroundColor: colors.well,
    color: colors.fg,
    fontSize: 13,
  },
  pick: { width: PICK_W, minHeight: 34, alignItems: 'center', justifyContent: 'center' },
  ask: { width: ASK_W, alignItems: 'center', justifyContent: 'center' },
  box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  refused: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  refusedText: { flex: 1, color: colors.error, fontSize: type.tab },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  spacer: { flex: 1 },
  discard: { minHeight: 32, justifyContent: 'center', paddingHorizontal: space.gap },
  discardText: { color: colors.muted, fontSize: type.tab, fontWeight: '600' },
  send: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: space.inset, borderRadius: radius.row, backgroundColor: colors.accent },
  sendDown: { opacity: 0.85 },
  off: { opacity: 0.6 },
  sendText: { color: colors.onAccent, fontSize: type.tab, fontWeight: '600' },
  sentText: { color: colors.onAccent },
}));
