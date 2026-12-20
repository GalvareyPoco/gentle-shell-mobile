import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';

import { useT } from '../../i18n';
import { alpha, colors, mix, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import type { AskSubject } from '../ask';
import { COLUMN_ROW, columnAt, columnY, erdCanvas, TABLE_HEADER } from '../layout/erd';
import { type Area, pointAlong, type Point } from '../layout/graph';
import {
  CARDINALITIES,
  type Cardinality,
  type Column,
  columnOf,
  type End,
  type Erd,
  erdKind,
  type ErdChange,
  freshColumn,
  freshRelationId,
  freshTableId,
  implied,
  many,
  parseErd,
  relationOf,
  type Table,
  tableOf,
} from '../model/erd';
import { COLORS, type TintName } from '../palette';
import { Canvas, useTapDrag } from '../ui/Canvas';
import { Action, AddButton, Badge, ChangesBar, DetailsPanel, type Edits, Note, Pills, pk, TextField, tk, useEdits } from '../ui/Details';
import { dragTo, snap } from '../ui/drag';
import { GenIcon, styles as parts } from '../ui/parts';
import type { KindProps } from './props';

type Selection = { type: 'table'; id: string } | { type: 'column'; end: End } | { type: 'relation'; id: string };
type Renaming = 'name' | 'type' | null;

const CYCLE: TintName[] = ['blue', 'green', 'purple', 'teal', 'yellow', 'pink'];
const tableTone = (t: Table, i: number) => COLORS[t.color ?? CYCLE[i % CYCLE.length]];
const short = (c: Cardinality) => c.replace('-', ':');
const sameEnd = (a: End, b: End) => a.table === b.table && a.column === b.column;

function Marker({ p, d, manyEnd, optional, color }: { p: Point; d: number; manyEnd: boolean; optional: boolean; color: string }) {
  const at = (k: number) => p.x + d * k;
  const lines: [number, number, number, number][] = manyEnd
    ? [
        [at(14), p.y, p.x, p.y - 7],
        [at(14), p.y, p.x, p.y + 7],
        [at(14), p.y, p.x, p.y],
      ]
    : [[at(8), p.y - 7, at(8), p.y + 7]];
  if (!optional) lines.push([at(20), p.y - 7, at(20), p.y + 7]);
  return (
    <G>
      {lines.map(([x1, y1, x2, y2], i) => (
        <Line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={1.5} />
      ))}
      {optional ? <Circle cx={at(23)} cy={p.y} r={4} fill={colors.well} stroke={color} strokeWidth={1} /> : null}
    </G>
  );
}

export function ErdView({ surface, onEvent, onAsk, full }: KindProps<'erd'>) {
  const { version } = useTheme();
  const t = useT();
  const base = useMemo(() => parseErd(surface.spec), [surface.spec]);
  const edits = useEdits(erdKind, base, surface, onEvent);
  const e = edits.working;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const laid = useMemo(() => erdCanvas(e), [e, version]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [renaming, setRenaming] = useState<Renaming>(null);
  const [linking, setLinking] = useState<End | null>(null);
  const [drag, setDrag] = useState<{ table: string; dx: number; dy: number } | null>(null);
  const [link, setLink] = useState<{ from: End; start: Point; dx: number; dy: number } | null>(null);
  const editable = edits.editable;

  const select = (next: Selection | null) => {
    setRenaming(null);
    setSelection(next);
  };

  const relate = (from: End, to: End) => {
    if (sameEnd(from, to)) return;
    const relation = { id: freshRelationId(e, from, to), from, to, cardinality: implied(e, from, to) };
    if (edits.edit({ op: 'add_relation', relation })) select({ type: 'relation', id: relation.id });
  };

  const tapColumn = (end: End) => {
    if (linking) {
      const from = linking;
      setLinking(null);
      return relate(from, end);
    }
    select({ type: 'column', end });
  };

  const dropTable = (table: Table, dx: number, dy: number) => {
    setDrag(null);
    const area = laid.tables.get(table.id);
    if (!area || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) return;
    const to = dragTo({ x: area.x, y: area.y }, { dx, dy });
    edits.edit({ op: 'move', table: table.id, x: to.x, y: to.y });
  };

  const rowCentre = (end: End): Point | null => {
    const tbl = tableOf(e, end.table);
    const area = laid.tables.get(end.table);
    const i = tbl ? tbl.columns.findIndex((c) => c.name === end.column) : -1;
    return area && i >= 0 ? { x: area.x + area.w / 2, y: columnY(area, i) } : null;
  };

  const dropLink = (from: End, dx: number, dy: number) => {
    const start = rowCentre(from);
    setLink(null);
    if (!start || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) return;
    const target = columnAt(e, laid, { x: start.x + dx, y: start.y + dy });
    if (target) relate(from, target);
  };

  const addTable = () => {
    const name = `table_${e.tables.length + 1}`;
    const right = e.tables.length ? Math.max(...[...laid.tables.values()].map((a) => a.x + a.w)) + 40 : 0;
    const top = e.tables.length ? Math.min(...[...laid.tables.values()].map((a) => a.y)) : 0;
    const table: Table = { id: freshTableId(e, name), name, columns: [{ name: 'id', type: 'uuid', pk: true, nullable: false, unique: false }], x: snap(right), y: snap(top) };
    if (edits.edit({ op: 'add_table', table })) {
      setSelection({ type: 'table', id: table.id });
      setRenaming('name');
    }
  };

  const b = laid.bounds;
  const nullable = (end: End) => !!columnOf(e, end)?.nullable;
  const drawing = (
    <View style={{ width: b.w, height: b.h }}>
      <Svg width={b.w} height={b.h} viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`} style={StyleSheet.absoluteFill}>
        {e.relations.map((r, i) => {
          const g = laid.relations[i];
          if (!g?.d) return null;
          const picked = selection?.type === 'relation' && selection.id === r.id;
          const color = picked ? colors.accent : alpha(colors.muted, 0.85);
          const [manyFrom, manyTo] = many(r.cardinality);
          return (
            <G key={r.id}>
              <Path d={g.d} fill="none" stroke={color} strokeWidth={picked ? 2 : 1.5} />
              <Marker p={g.points[0]} d={g.fromDir} manyEnd={manyFrom} optional={nullable(r.to)} color={color} />
              <Marker p={g.points[g.points.length - 1]} d={g.toDir} manyEnd={manyTo} optional={nullable(r.from)} color={color} />
            </G>
          );
        })}
        {link
          ? (() => {
              const s = rowCentre(link.from);
              return s ? <Line x1={s.x} y1={s.y} x2={s.x + link.dx} y2={s.y + link.dy} stroke={colors.accent} strokeWidth={1.5} strokeDasharray="4 3" /> : null;
            })()
          : null}
      </Svg>
      {e.relations.map((r, i) => {
        const g = laid.relations[i];
        if (!g?.points.length) return null;
        const p = pointAlong(g.points, 0.5);
        const picked = selection?.type === 'relation' && selection.id === r.id;
        return (
          <Pressable
            key={r.id}
            testID={`genui-relation-${r.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${r.from.table}.${r.from.column} → ${r.to.table}.${r.to.column} (${r.cardinality})`}
            onPress={() => select({ type: 'relation', id: r.id })}
            hitSlop={6}
            style={[styles.relSpot, { left: p.x - b.x - 70, top: p.y - b.y - 10 }]}
          >
            <View style={[styles.pill, picked && styles.pillPicked]}>
              <Text style={[styles.pillText, picked && { color: colors.accent }]} numberOfLines={1}>
                {r.label ? `${short(r.cardinality)} · ${r.label}` : short(r.cardinality)}
              </Text>
            </View>
          </Pressable>
        );
      })}
      {e.tables.map((tbl, ti) => {
        const area = laid.tables.get(tbl.id);
        if (!area) return null;
        const moving = drag?.table === tbl.id ? drag : null;
        return (
          <TableCard
            key={tbl.id}
            table={tbl}
            tone={tableTone(tbl, ti)}
            area={{ ...area, x: area.x - b.x + (moving?.dx ?? 0), y: area.y - b.y + (moving?.dy ?? 0) }}
            selection={selection}
            lifted={!!moving}
            linking={!!linking}
            draggable={editable}
            noColumns={t(tk('genui.erd.no_columns'))}
            onTapTable={() => {
              setLinking(null);
              select({ type: 'table', id: tbl.id });
            }}
            onTableStart={() => {
              select({ type: 'table', id: tbl.id });
              setDrag({ table: tbl.id, dx: 0, dy: 0 });
            }}
            onTableMove={(dx, dy) => setDrag({ table: tbl.id, dx, dy })}
            onTableEnd={(dx, dy) => dropTable(tbl, dx, dy)}
            onTableCancel={() => setDrag(null)}
            onTapColumn={tapColumn}
            onLinkStart={(end) => setLink({ from: end, start: rowCentre(end) ?? { x: 0, y: 0 }, dx: 0, dy: 0 })}
            onLinkMove={(end, dx, dy) => setLink((l) => (l ? { ...l, dx, dy } : { from: end, start: { x: 0, y: 0 }, dx, dy }))}
            onLinkEnd={dropLink}
            onLinkCancel={() => setLink(null)}
          />
        );
      })}
    </View>
  );

  if (!e.tables.length && !editable) return <Text style={parts.meta}>{t('native.genui.empty_erd')}</Text>;

  const details = selection ? (
    <ErdDetails
      e={e}
      selection={selection}
      edits={edits}
      renaming={renaming}
      setRenaming={setRenaming}
      onClose={() => select(null)}
      onSelect={select}
      onLink={(end) => {
        setLinking(end);
        setRenaming(null);
      }}
      onAsk={onAsk}
      tone={(tbl) => tableTone(tbl, e.tables.indexOf(tbl))}
      floating={full}
    />
  ) : null;
  const tools = editable ? (
    <View style={styles.tools}>
      <AddButton testID="genui-add-table" label={t(tk('genui.panel.add_table'))} onPress={addTable} />
    </View>
  ) : null;
  const hint = linking ? (
    <Text testID="genui-connect-hint" style={styles.hint}>
      {t(tk('genui.erd.relate_hint'), { column: `${linking.table}.${linking.column}` })}
    </Text>
  ) : null;
  const empty = !e.tables.length ? <Text style={[parts.meta, styles.empty]}>{t(tk('genui.erd.empty'))}</Text> : null;
  const bar = <ChangesBar edits={edits as Edits<unknown, unknown>} unit="genui.panel.changes" send="genui.panel.send" discard="genui.panel.discard" />;
  const locked = !!drag || !!link;

  if (full)
    return (
      <Canvas
        width={b.w}
        height={b.h}
        full
        locked={locked}
        label={t('genui.panel.title.erd')}
        top={
          <>
            {tools}
            {hint}
            {empty}
            {bar}
          </>
        }
        overlay={details}
      >
        {drawing}
      </Canvas>
    );
  return (
    <View style={styles.wrap}>
      {tools}
      {empty}
      {e.tables.length ? (
        <Canvas width={b.w} height={b.h} fit locked={locked} label={t('genui.panel.title.erd')}>
          {drawing}
        </Canvas>
      ) : null}
      {hint}
      {details}
      {bar}
    </View>
  );
}

interface TableCardProps {
  table: Table;
  tone: string;
  area: Area;
  selection: Selection | null;
  lifted: boolean;
  linking: boolean;
  draggable: boolean;
  noColumns: string;
  onTapTable: () => void;
  onTableStart: () => void;
  onTableMove: (dx: number, dy: number) => void;
  onTableEnd: (dx: number, dy: number) => void;
  onTableCancel: () => void;
  onTapColumn: (end: End) => void;
  onLinkStart: (end: End) => void;
  onLinkMove: (end: End, dx: number, dy: number) => void;
  onLinkEnd: (end: End, dx: number, dy: number) => void;
  onLinkCancel: () => void;
}

function TableCard(props: TableCardProps) {
  useTheme();
  const { table: tbl, tone, area, selection, lifted, draggable, noColumns } = props;
  const picked = selection?.type === 'table' && selection.id === tbl.id;
  const { gesture } = useTapDrag({
    testID: `genui-table-${tbl.id}`,
    draggable,
    onTap: props.onTapTable,
    onStart: () => props.onTableStart(),
    onMove: (i) => props.onTableMove(i.dx, i.dy),
    onEnd: (i) => props.onTableEnd(i.dx, i.dy),
    onCancel: props.onTableCancel,
  });
  return (
    <View
      style={[
        styles.card,
        { left: area.x, top: area.y, width: area.w, height: area.h, backgroundColor: mix(tone, colors.surface, 0.14), borderColor: alpha(tone, 0.55) },
        picked && { borderColor: colors.accent },
        lifted && styles.lifted,
      ]}
    >
      <GestureDetector gesture={gesture}>
        <View
          testID={`genui-table-${tbl.id}`}
          accessible
          accessibilityRole="button"
          accessibilityLabel={tbl.name}
          accessibilityState={{ selected: picked }}
          onAccessibilityTap={props.onTapTable}
          style={[styles.head, { height: TABLE_HEADER, borderBottomColor: alpha(tone, 0.55), backgroundColor: alpha(tone, 0.14) }]}
        >
          <Badge tone={tone} icon={tbl.icon ?? 'database'} size={22} />
          <Text style={styles.name} numberOfLines={1}>
            {tbl.name}
          </Text>
          <Text style={styles.count}>{tbl.columns.length}</Text>
        </View>
      </GestureDetector>
      {tbl.columns.map((c) => (
        <ColumnRow key={c.name} {...props} column={c} />
      ))}
      {!tbl.columns.length ? (
        <View style={[styles.row, { height: COLUMN_ROW }]}>
          <Text style={styles.faint}>{noColumns}</Text>
        </View>
      ) : null}
    </View>
  );
}

function ColumnRow({ table: tbl, column: c, selection, linking, draggable, onTapColumn, onLinkStart, onLinkMove, onLinkEnd, onLinkCancel }: TableCardProps & { column: Column }) {
  useTheme();
  const end = { table: tbl.id, column: c.name };
  const picked = selection?.type === 'column' && sameEnd(selection.end, end);
  const { gesture } = useTapDrag({
    testID: `genui-column-${tbl.id}.${c.name}`,
    draggable,
    onTap: () => onTapColumn(end),
    onStart: () => onLinkStart(end),
    onMove: (i) => onLinkMove(end, i.dx, i.dy),
    onEnd: (i) => onLinkEnd(end, i.dx, i.dy),
    onCancel: onLinkCancel,
  });
  const mark = c.pk ? { icon: 'key-round', tone: colors.warning } : c.fk ? { icon: 'link', tone: colors.info } : null;
  return (
    <GestureDetector gesture={gesture}>
    <View
      testID={`genui-column-${tbl.id}.${c.name}`}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${tbl.name}.${c.name}${c.type ? ` ${c.type}` : ''}`}
      accessibilityState={{ selected: picked }}
      onAccessibilityTap={() => onTapColumn(end)}
      style={[styles.row, { height: COLUMN_ROW }, picked && styles.rowPicked, linking && styles.rowTarget]}
    >
      <View style={styles.mark}>{mark ? <GenIcon name={mark.icon} tint={mark.tone} size={11} /> : null}</View>
      <Text style={[styles.colName, c.pk && styles.colPk]} numberOfLines={1}>
        {c.name}
      </Text>
      <Text style={styles.colType} numberOfLines={1}>
        {`${c.type ?? ''}${c.nullable ? '?' : ''}${c.unique && !c.pk ? ' uq' : ''}`}
      </Text>
    </View>
    </GestureDetector>
  );
}

interface DetailsProps {
  e: Erd;
  selection: Selection;
  edits: Edits<Erd, ErdChange>;
  renaming: Renaming;
  setRenaming: (r: Renaming) => void;
  onClose: () => void;
  onSelect: (s: Selection | null) => void;
  onLink: (end: End) => void;
  onAsk?: (subject: AskSubject) => void;
  tone: (t: Table) => string;
  floating?: boolean;
}

function ErdDetails({ e, selection, edits, renaming, setRenaming, onClose, onSelect, onLink, onAsk, tone, floating }: DetailsProps) {
  useTheme();
  const t = useT();
  const editable = edits.editable;
  const action = (testID: string, label: string, onPress: () => void, icon: 'pencil' | 'plus' | 'chevron-right' = 'pencil') =>
    editable ? <Action testID={testID} icon={icon} label={label} onPress={onPress} /> : null;
  const remove = (change: ErdChange) =>
    editable ? (
      <Action
        testID="genui-erd-delete"
        icon="x"
        label={t(tk('genui.erd.delete'))}
        onPress={() => {
          if (edits.edit(change)) onSelect(null);
        }}
      />
    ) : null;
  const ask = (subject: AskSubject) => (onAsk ? <Action testID="genui-erd-ask" icon="message-square" label={t('genui.erd.ask')} onPress={() => onAsk(subject)} /> : null);
  const field = (value: string, commit: (text: string) => void) => (
    <TextField
      testID="genui-rename-field"
      label={t(tk('genui.erd.rename'))}
      value={value}
      autoFocus
      onCommit={(text) => {
        setRenaming(null);
        commit(text);
      }}
    />
  );

  if (selection.type === 'table') {
    const tbl = tableOf(e, selection.id);
    if (!tbl) return null;
    return (
      <DetailsPanel
        icon={tbl.icon ?? 'database'}
        tone={tone(tbl)}
        title={tbl.name}
        onClose={onClose}
        floating={floating}
        actions={
          <>
            {action('genui-erd-rename', t(tk('genui.erd.rename')), () => setRenaming('name'))}
            {action(
              'genui-erd-add-column',
              t(tk('genui.erd.column')),
              () => {
                const column: Column = { name: freshColumn(tbl, 'column'), type: 'text', pk: false, nullable: false, unique: false };
                if (edits.edit({ op: 'add_column', table: tbl.id, column })) {
                  onSelect({ type: 'column', end: { table: tbl.id, column: column.name } });
                  setRenaming('name');
                }
              },
              'plus',
            )}
            {ask({ type: 'table', name: tbl.name })}
            {remove({ op: 'remove_table', table: tbl.id })}
          </>
        }
      >
        {renaming === 'name'
          ? field(tbl.name, (text) => {
              if (text && text !== tbl.name) edits.edit({ op: 'update_table', table: tbl.id, name: text });
            })
          : null}
        <Note>{`${tbl.columns.length} ${t.n(pk('genui.erd.counts.columns'), tbl.columns.length)} · ${tbl.id}`}</Note>
        {tbl.note ? <Note>{tbl.note}</Note> : null}
      </DetailsPanel>
    );
  }

  if (selection.type === 'column') {
    const { end } = selection;
    const tbl = tableOf(e, end.table);
    const c = columnOf(e, end);
    if (!tbl || !c) return null;
    const flag = (name: 'pk' | 'nullable' | 'unique') => ({ value: name, label: name });
    return (
      <DetailsPanel
        icon={c.pk ? 'key-round' : 'table'}
        tone={tone(tbl)}
        title={`${tbl.name}.${c.name}`}
        onClose={onClose}
        floating={floating}
        actions={
          <>
            {action('genui-erd-rename', t(tk('genui.erd.rename')), () => setRenaming('name'))}
            {action('genui-erd-type', t(tk('genui.erd.type')), () => setRenaming('type'))}
            {action('genui-erd-relate', t(tk('genui.erd.relate')), () => onLink(end), 'chevron-right')}
            {ask({ type: 'column', table: tbl.name, column: c.name })}
            {remove({ op: 'remove_column', table: tbl.id, column: c.name })}
          </>
        }
      >
        {renaming === 'name'
          ? field(c.name, (text) => {
              if (text && text !== c.name && edits.edit({ op: 'update_column', table: tbl.id, column: c.name, patch: { name: text } }))
                onSelect({ type: 'column', end: { table: tbl.id, column: text } });
            })
          : null}
        {renaming === 'type'
          ? field(c.type ?? '', (text) => {
              const ty = text || undefined;
              if (ty !== c.type) edits.edit({ op: 'update_column', table: tbl.id, column: c.name, patch: { type: ty ?? null } });
            })
          : null}
        <Note mono>{c.type ?? t(tk('genui.erd.no_type'))}</Note>
        {(['pk', 'nullable', 'unique'] as const).map((name) => (
          <Pills
            key={name}
            testID={`genui-erd-flag-${name}`}
            disabled={!editable}
            options={[flag(name)]}
            value={c[name] ? name : ''}
            onPick={() => edits.edit({ op: 'update_column', table: tbl.id, column: c.name, patch: { [name]: !c[name] } })}
          />
        ))}
        {c.fk ? <Note tone={colors.info}>{`→ ${c.fk.table}.${c.fk.column}`}</Note> : null}
      </DetailsPanel>
    );
  }

  const r = relationOf(e, selection.id);
  if (!r) return null;
  const title = `${r.from.table}.${r.from.column} → ${r.to.table}.${r.to.column}`;
  return (
    <DetailsPanel
      icon="link"
      tone={colors.info}
      title={title}
      onClose={onClose}
      floating={floating}
      actions={
        <>
          {action('genui-erd-rename', t(tk('genui.erd.label')), () => setRenaming('name'))}
          {ask({ type: 'relation', from: r.from, to: r.to })}
          {remove({ op: 'remove_relation', relation: r.id })}
        </>
      }
    >
      {renaming === 'name'
        ? field(r.label ?? '', (text) => {
            const label = text || undefined;
            if (label !== r.label) edits.edit({ op: 'update_relation', relation: r.id, label: label ?? null });
          })
        : null}
      <Pills
        testID="genui-erd-cardinality"
        disabled={!editable}
        options={CARDINALITIES.map((c) => ({ value: c, label: c }))}
        value={r.cardinality}
        onPick={(c) => {
          if (c !== r.cardinality) edits.edit({ op: 'update_relation', relation: r.id, cardinality: c as Cardinality });
        }}
      />
      {r.label ? <Note>{r.label}</Note> : null}
    </DetailsPanel>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { gap: space.gap },
    tools: { flexDirection: 'row', alignItems: 'center', gap: space.gutter, flexWrap: 'wrap' },
    hint: { color: colors.accent, fontSize: type.tab },
    empty: { paddingVertical: space.section, textAlign: 'center' },
    relSpot: { position: 'absolute', width: 140, height: 20, alignItems: 'center', justifyContent: 'center' },
    pill: { maxWidth: '100%', paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.well },
    pillPicked: { borderColor: alpha(colors.accent, 0.6) },
    pillText: { color: alpha(colors.fg, 0.82), fontSize: 10.5, lineHeight: 13, fontFamily: type.monoFamily },
    card: { position: 'absolute', borderRadius: 12, borderWidth: 1, overflow: 'hidden', shadowColor: '#000000', shadowOpacity: 0.28, shadowOffset: { width: 0, height: 3 }, shadowRadius: 5, elevation: 3 },
    lifted: { shadowOpacity: 0.4, shadowRadius: 10, elevation: 8 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, borderBottomWidth: 1 },
    name: { flex: 1, color: colors.fg, fontSize: 13, fontWeight: '600' },
    count: { color: colors.faint, fontSize: 10.5, fontFamily: type.monoFamily },
    row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 },
    rowPicked: { backgroundColor: alpha(colors.accent, 0.1) },
    rowTarget: { backgroundColor: alpha(colors.accent, 0.05) },
    mark: { width: 13, alignItems: 'center' },
    colName: { flex: 1, color: colors.muted, fontSize: 12 },
    colPk: { color: colors.fg, fontWeight: '500' },
    colType: { maxWidth: 90, color: colors.faint, fontSize: 10.5, fontFamily: type.monoFamily },
    faint: { color: colors.faint, fontSize: 11 },
  }),
);
