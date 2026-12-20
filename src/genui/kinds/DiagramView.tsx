import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { G, Path, Polyline, Rect } from 'react-native-svg';

import { useT } from '../../i18n';
import { alpha, colors, mix, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import type { AskSubject } from '../ask';
import { diagramCanvas, GROUP_PAD, kindTone, nodeCentres, nodeIcon, nodeTone } from '../layout/diagram';
import { type Area, centre, contains, labelSize, pointAlong } from '../layout/graph';
import {
  type Diagram,
  diagramKind,
  type DiagramChange,
  EDGE_STYLES,
  type EdgeStyle,
  edgeOf,
  freshEdgeId,
  freshGroupId,
  freshNodeId,
  groupOf,
  type Node,
  NODE_KINDS,
  nodeOf,
  parseDiagram,
  STATUSES,
} from '../model/diagram';
import { COLORS } from '../palette';
import { Canvas, useTapDrag } from '../ui/Canvas';
import { Action, AddButton, Badge, ChangesBar, DetailsPanel, type Edits, Field, Note, Pills, pk, TextField, tk, useEdits } from '../ui/Details';
import { dragTo, snap } from '../ui/drag';
import { styles as parts } from '../ui/parts';
import type { KindProps } from './props';

type Selection = { type: 'node' | 'edge' | 'group'; id: string };

function edgeLook(style: EdgeStyle): { color: string; width: number; dash?: string } {
  switch (style) {
    case 'async':
      return { color: colors.warning, width: 1.5, dash: '6 4' };
    case 'data':
      return { color: colors.info, width: 2.25, dash: '10 5' };
    case 'dependency':
      return { color: colors.faint, width: 1.5, dash: '2 4' };
    default:
      return { color: alpha(colors.muted, 0.85), width: 1.5 };
  }
}

const STYLE_KEY: Record<EdgeStyle, string> = {
  sync: 'genui.details.style.sync_call',
  async: 'genui.details.style.async',
  data: 'genui.details.style.data_flow',
  dependency: 'genui.details.style.dependency',
};

const statusTone = (s: string) => (s === 'planned' ? colors.info : s === 'existing' ? colors.success : s === 'deprecated' ? colors.faint : colors.danger);

function groupOnDrop(d: Diagram, groups: Map<string, Area>, node: Node, area: Area): string | null | undefined {
  const c = centre(area);
  const inside = d.groups.filter((g) => {
    const box = groups.get(g.id);
    return box && contains(box, c);
  });
  const target = [...inside].reverse().find((g) => g.id !== node.group)?.id ?? (inside.some((g) => g.id === node.group) ? node.group : undefined);
  const alone = !!node.group && !d.nodes.some((n) => n.id !== node.id && n.group === node.group);
  if (target === node.group || (!target && alone)) return undefined;
  return target ?? null;
}

export function DiagramView({ surface, onEvent, onAsk, full }: KindProps<'diagram'>) {
  const { version } = useTheme();
  const t = useT();
  const base = useMemo(() => parseDiagram(surface.spec), [surface.spec]);
  const kind = useMemo(() => diagramKind(nodeCentres), []);
  const edits = useEdits(kind, base, surface, onEvent);
  const d = edits.working;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const laid = useMemo(() => diagramCanvas(d), [d, version]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const editable = edits.editable;

  const select = (next: Selection | null) => {
    setRenaming(false);
    setSelection(next);
  };
  const edit = (...changes: DiagramChange[]) => edits.edit(...changes);

  const tapNode = (id: string) => {
    if (connecting && connecting !== id) {
      const edge = { id: freshEdgeId(d, connecting, id), from: connecting, to: id, style: 'sync' as const };
      setConnecting(null);
      if (edit({ op: 'add_edge', edge })) select({ type: 'edge', id: edge.id });
      return;
    }
    setConnecting(null);
    select({ type: 'node', id });
  };

  const dropNode = (node: Node, dx: number, dy: number) => {
    setDrag(null);
    const area = laid.nodes.get(node.id);
    if (!area || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) return;
    const to = dragTo({ x: area.x, y: area.y }, { dx, dy });
    const changes: DiagramChange[] = [{ op: 'move', node: node.id, x: to.x, y: to.y }];
    const group = groupOnDrop(d, laid.groups, node, { ...area, x: area.x + dx, y: area.y + dy });
    if (group !== undefined) changes.push({ op: 'update_node', node: node.id, patch: { group } });
    edit(...changes);
  };

  const addNode = () => {
    const id = freshNodeId(d, 'new-node');
    const right = d.nodes.length ? Math.max(...[...laid.nodes.values()].map((a) => a.x + a.w)) + 40 : 0;
    const top = d.nodes.length ? Math.min(...[...laid.nodes.values()].map((a) => a.y)) : 0;
    const group = selection?.type === 'group' ? selection.id : undefined;
    const node: Node = { id, label: 'New node', kind: 'service', x: snap(right), y: snap(top), group };
    if (edit({ op: 'add_node', node })) {
      setSelection({ type: 'node', id });
      setRenaming(true);
    }
  };

  const ask = (subject: AskSubject) => onAsk?.(subject);

  const b = laid.bounds;
  const drawing = (
    <View style={{ width: b.w, height: b.h }}>
      <Svg width={b.w} height={b.h} viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`} style={StyleSheet.absoluteFill}>
        {d.groups.map((g) => {
          const box = laid.groups.get(g.id);
          if (!box) return null;
          const tone = g.color ? COLORS[g.color] : colors.muted;
          const picked = selection?.type === 'group' && selection.id === g.id;
          return <Rect key={g.id} x={box.x} y={box.y} width={box.w} height={box.h} rx={16} fill={alpha(tone, 0.07)} stroke={picked ? colors.accent : alpha(tone, 0.42)} strokeWidth={1.5} />;
        })}
        {d.edges.map((e, i) => {
          const r = laid.edges[i];
          if (!r?.d) return null;
          const picked = selection?.type === 'edge' && selection.id === e.id;
          const look = edgeLook(e.style);
          const stroke = picked ? colors.accent : e.color ? COLORS[e.color] : look.color;
          return (
            <G key={e.id}>
              <Path d={r.d} fill="none" stroke={stroke} strokeWidth={picked ? 2.25 : look.width} strokeDasharray={look.dash} />
              <Polyline points={r.chevron} fill="none" stroke={stroke} strokeWidth={picked ? 2.25 : look.width} strokeLinecap="round" strokeLinejoin="round" />
            </G>
          );
        })}
      </Svg>
      {d.groups.map((g) => {
        const box = laid.groups.get(g.id);
        if (!box) return null;
        const picked = selection?.type === 'group' && selection.id === g.id;
        const tone = picked ? colors.accent : g.color ? COLORS[g.color] : colors.muted;
        return (
          <Pressable
            key={g.id}
            testID={`genui-group-${g.id}`}
            accessibilityRole="button"
            accessibilityLabel={g.label}
            onPress={() => select({ type: 'group', id: g.id })}
            hitSlop={8}
            style={[styles.tag, { left: box.x - b.x + 10, top: box.y - b.y + 4, maxWidth: box.w - GROUP_PAD, borderColor: alpha(tone, 0.4), backgroundColor: alpha(tone, 0.16) }]}
          >
            <Text style={[styles.tagText, { color: tone }]} numberOfLines={1}>
              {g.label.toUpperCase()}
            </Text>
          </Pressable>
        );
      })}
      {d.edges.map((e, i) => {
        const r = laid.edges[i];
        if (!r?.points.length) return null;
        const picked = selection?.type === 'edge' && selection.id === e.id;
        const at = laid.labels[i] ?? pointAlong(r.points, 0.5);
        const size = e.label ? labelSize(e.label, e.style !== 'sync') : { w: 28, h: 28 };
        return (
          <Pressable
            key={e.id}
            testID={`genui-edge-${e.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${nodeOf(d, e.from)?.label ?? e.from} → ${nodeOf(d, e.to)?.label ?? e.to}`}
            onPress={() => select({ type: 'edge', id: e.id })}
            hitSlop={6}
            style={[styles.labelSpot, { left: at.x - b.x - size.w / 2, top: at.y - b.y - size.h / 2, width: size.w, height: size.h }]}
          >
            {e.label ? (
              <View style={[styles.pill, picked && styles.pillPicked]}>
                <Text style={[styles.pillText, picked && { color: colors.accent }]} numberOfLines={2}>
                  {e.label}
                </Text>
                {e.style !== 'sync' ? <Text style={styles.pillCaption}>{t(tk(STYLE_KEY[e.style]))}</Text> : null}
              </View>
            ) : null}
          </Pressable>
        );
      })}
      {d.nodes.map((n) => {
        const area = laid.nodes.get(n.id);
        if (!area) return null;
        const moving = drag?.id === n.id ? drag : null;
        return (
          <NodeCard
            key={n.id}
            node={n}
            area={{ ...area, x: area.x - b.x + (moving?.dx ?? 0), y: area.y - b.y + (moving?.dy ?? 0) }}
            selected={selection?.type === 'node' && selection.id === n.id}
            target={!!connecting && connecting !== n.id}
            lifted={!!moving}
            draggable={editable}
            onTap={() => tapNode(n.id)}
            onStart={() => {
              setConnecting(null);
              select({ type: 'node', id: n.id });
              setDrag({ id: n.id, dx: 0, dy: 0 });
            }}
            onMove={(dx, dy) => setDrag({ id: n.id, dx, dy })}
            onEnd={(dx, dy) => dropNode(n, dx, dy)}
            onCancel={() => setDrag(null)}
          />
        );
      })}
    </View>
  );

  if (!d.nodes.length && !editable) return <Text style={parts.meta}>{t('native.genui.empty_diagram')}</Text>;

  const details = selection ? (
    <SelectionDetails
      d={d}
      selection={selection}
      edits={edits}
      renaming={renaming}
      setRenaming={setRenaming}
      onClose={() => select(null)}
      onConnect={(id) => {
        setConnecting(id);
        setRenaming(false);
      }}
      onAsk={onAsk ? ask : undefined}
      onGone={() => select(null)}
      onSelect={select}
      floating={full}
    />
  ) : null;

  const tools = editable ? (
    <View style={styles.tools}>
      <AddButton testID="genui-add-node" label={t(tk('genui.diagram.add_node'))} onPress={addNode} />
      <Pressable
        testID="genui-direction"
        accessibilityRole="button"
        accessibilityLabel={t(tk(d.direction === 'LR' ? 'genui.diagram.direction_left_right' : 'genui.diagram.direction_top_bottom'))}
        onPress={() => edit({ op: 'set_direction', direction: d.direction === 'LR' ? 'TB' : 'LR' })}
        hitSlop={6}
        style={({ pressed }) => [styles.toolButton, pressed && styles.pressed]}
      >
        <Text style={styles.toolText}>{d.direction === 'LR' ? '→' : '↓'}</Text>
      </Pressable>
    </View>
  ) : null;

  const hint = connecting ? (
    <Text testID="genui-connect-hint" style={styles.hint}>
      {t(tk('genui.diagram.connect_hint'), { node: nodeOf(d, connecting)?.label ?? connecting })}
    </Text>
  ) : null;

  const empty = !d.nodes.length ? <Text style={[parts.meta, styles.empty]}>{t(tk('genui.diagram.empty'))}</Text> : null;

  if (full)
    return (
      <Canvas
        width={b.w}
        height={b.h}
        full
        locked={!!drag}
        label={t('genui.panel.title.diagram')}
        top={
          <>
            {tools}
            {hint}
            {empty}
            <ChangesBar edits={edits as Edits<unknown, unknown>} />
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
      {d.nodes.length ? (
        <Canvas width={b.w} height={b.h} fit locked={!!drag} label={t('genui.panel.title.diagram')}>
          {drawing}
        </Canvas>
      ) : null}
      {hint}
      {details}
      <ChangesBar edits={edits as Edits<unknown, unknown>} />
    </View>
  );
}

interface NodeCardProps {
  node: Node;
  area: Area;
  selected: boolean;
  target: boolean;
  lifted: boolean;
  draggable: boolean;
  onTap: () => void;
  onStart: () => void;
  onMove: (dx: number, dy: number) => void;
  onEnd: (dx: number, dy: number) => void;
  onCancel: () => void;
}

function NodeCard({ node: n, area, selected, target, lifted, draggable, onTap, onStart, onMove, onEnd, onCancel }: NodeCardProps) {
  useTheme();
  const tone = nodeTone(n);
  const { gesture } = useTapDrag({
    testID: `genui-node-${n.id}`,
    draggable,
    onTap,
    onStart: () => onStart(),
    onMove: (i) => onMove(i.dx, i.dy),
    onEnd: (i) => onEnd(i.dx, i.dy),
    onCancel,
  });
  const flat = n.kind === 'note' || n.kind === 'external';
  const meta = n.tech ? `${n.kind.toUpperCase()} · ${n.tech}` : n.kind.toUpperCase();
  return (
    <GestureDetector gesture={gesture}>
    <View
      testID={`genui-node-${n.id}`}
      accessible
      accessibilityRole="button"
      accessibilityLabel={n.label}
      accessibilityState={{ selected }}
      onAccessibilityTap={onTap}
      style={[
        styles.card,
        {
          left: area.x,
          top: area.y,
          width: area.w,
          height: area.h,
          backgroundColor: mix(tone, colors.surface, 0.14),
          borderColor: n.status === 'risk' ? alpha(colors.danger, 0.7) : alpha(tone, 0.55),
          borderStyle: n.status === 'planned' ? 'dashed' : 'solid',
          opacity: n.status === 'deprecated' ? 0.55 : 1,
        },
        !flat && styles.shadow,
        (selected || target) && { borderColor: colors.accent, borderWidth: selected ? 2 : 1 },
        lifted && styles.lifted,
      ]}
    >
      <View style={styles.cardHead}>
        <Badge tone={tone} icon={nodeIcon(n)} />
        <Text style={styles.cardTitle} numberOfLines={1}>
          {n.label}
        </Text>
        {n.status ? <View style={[styles.dot, { backgroundColor: statusTone(n.status) }]} /> : null}
      </View>
      {n.description ? (
        <Text style={[styles.cardText, n.kind === 'note' && styles.italic]} numberOfLines={2}>
          {n.description}
        </Text>
      ) : null}
      <Text style={styles.cardMeta} numberOfLines={1}>
        {meta}
      </Text>
    </View>
    </GestureDetector>
  );
}

interface DetailsProps {
  d: Diagram;
  selection: Selection;
  edits: Edits<Diagram, DiagramChange>;
  renaming: boolean;
  setRenaming: (on: boolean) => void;
  onClose: () => void;
  onConnect: (node: string) => void;
  onAsk?: (subject: AskSubject) => void;
  onGone: () => void;
  onSelect: (s: Selection) => void;
  floating?: boolean;
}

function SelectionDetails({ d, selection, edits, renaming, setRenaming, onClose, onConnect, onAsk, onGone, onSelect, floating }: DetailsProps) {
  useTheme();
  const t = useT();
  const editable = edits.editable;
  const rename = editable ? <Action testID="genui-rename" icon="pencil" label={t(tk('genui.details.rename'))} onPress={() => setRenaming(true)} /> : null;
  const remove = (change: DiagramChange, label = t(tk('genui.details.delete'))) =>
    editable ? (
      <Action
        testID="genui-delete"
        icon="x"
        label={label}
        onPress={() => {
          if (edits.edit(change)) onGone();
        }}
      />
    ) : null;
  const askButton = (subject: AskSubject) => (onAsk ? <Action testID="genui-ask" icon="message-square" label={t('genui.details.ask')} onPress={() => onAsk(subject)} /> : null);

  if (selection.type === 'node') {
    const n = nodeOf(d, selection.id);
    if (!n) return null;
    const none = t(tk('genui.details.none'));
    const patch = (p: Parameters<typeof patchNode>[2]) => patchNode(edits, n, p);
    return (
      <DetailsPanel
        icon={nodeIcon(n)}
        tone={nodeTone(n)}
        title={n.label}
        onClose={onClose}
        floating={floating}
        actions={
          <>
            {rename}
            {editable ? <Action testID="genui-connect" icon="chevron-right" label={t(tk('genui.details.connect'))} onPress={() => onConnect(n.id)} /> : null}
            {askButton({ type: 'node', id: n.id, label: n.label })}
            {remove({ op: 'remove_node', node: n.id })}
          </>
        }
      >
        {renaming ? (
          <TextField
            testID="genui-rename-field"
            label={t(tk('genui.details.rename'))}
            value={n.label}
            autoFocus
            onCommit={(text) => {
              setRenaming(false);
              if (text && text !== n.label) patch({ label: text });
            }}
          />
        ) : null}
        {editable ? (
          <>
            <Field name={t(tk('genui.details.field.kind'))}>
              <Pills testID="genui-field-kind" options={NODE_KINDS.map((k) => ({ value: k, label: k }))} value={n.kind} onPick={(k) => patch({ kind: k as Node['kind'] })} />
            </Field>
            <Field name={t(tk('genui.details.field.status'))}>
              <Pills
                testID="genui-field-status"
                options={[{ value: '', label: none }, ...STATUSES.map((s) => ({ value: s, label: s }))]}
                value={n.status ?? ''}
                onPick={(s) => patch({ status: (s || null) as Node['status'] | null })}
              />
            </Field>
            <Field name={t(tk('genui.details.field.group'))}>
              <Pills
                testID="genui-field-group"
                options={[{ value: '', label: t(tk('genui.details.no_group')) }, ...d.groups.map((g) => ({ value: g.id, label: g.label })), { value: '\n', label: t(tk('genui.details.new_group')) }]}
                value={n.group ?? ''}
                onPick={(g) => {
                  if (g !== '\n') return patch({ group: g || null });
                  const id = freshGroupId(d, 'group');
                  if (edits.edit({ op: 'add_group', group: { id, label: 'New group' } }, { op: 'update_node', node: n.id, patch: { group: id } })) {
                    onSelect({ type: 'group', id });
                    setRenaming(true);
                  }
                }}
              />
            </Field>
            <TextField key={`tech:${n.id}:${n.tech ?? ''}`} testID="genui-field-tech" label={t(tk('genui.diagram.tech_placeholder'))} placeholder={t(tk('genui.diagram.tech_placeholder'))} value={n.tech ?? ''} onCommit={(text) => patch({ tech: text || null })} />
            <TextField
              key={`description:${n.id}:${n.description ?? ''}`}
              testID="genui-field-description"
              label={t(tk('genui.diagram.description_placeholder'))}
              placeholder={t(tk('genui.diagram.description_placeholder'))}
              value={n.description ?? ''}
              onCommit={(text) => patch({ description: text || null })}
            />
          </>
        ) : (
          <>
            <View style={styles.chips}>
              <Chip text={n.kind} tone={kindTone(n.kind)} />
              {n.status ? <Chip text={n.status} tone={statusTone(n.status)} /> : null}
              {n.group ? <Chip text={groupOf(d, n.group)?.label ?? n.group} tone={colors.muted} /> : null}
            </View>
            {n.tech ? <Note mono>{n.tech}</Note> : null}
            {n.description ? <Note>{n.description}</Note> : null}
          </>
        )}
        <Text style={styles.id}>{n.id}</Text>
      </DetailsPanel>
    );
  }

  if (selection.type === 'edge') {
    const e = edgeOf(d, selection.id);
    if (!e) return null;
    const name = (id: string) => nodeOf(d, id)?.label ?? id;
    return (
      <DetailsPanel
        icon="arrow-right"
        tone={colors.info}
        title={`${name(e.from)} → ${name(e.to)}`}
        onClose={onClose}
        floating={floating}
        actions={
          <>
            {rename}
            {askButton({ type: 'edge', id: e.id, from: name(e.from), to: name(e.to) })}
            {remove({ op: 'remove_edge', edge: e.id })}
          </>
        }
      >
        {renaming ? (
          <TextField
            testID="genui-rename-field"
            label={t(tk('genui.details.rename'))}
            value={e.label ?? ''}
            autoFocus
            onCommit={(text) => {
              setRenaming(false);
              const label = text || undefined;
              if (label !== e.label) edits.edit({ op: 'update_edge', edge: e.id, label: label ?? null });
            }}
          />
        ) : null}
        {editable ? (
          <Pills
            testID="genui-style"
            options={EDGE_STYLES.map((s) => ({ value: s, label: t(tk(STYLE_KEY[s])) }))}
            value={e.style}
            onPick={(s) => {
              if (s !== e.style) edits.edit({ op: 'update_edge', edge: e.id, style: s as EdgeStyle });
            }}
          />
        ) : (
          <View style={styles.chips}>
            <Chip text={t(tk(STYLE_KEY[e.style]))} tone={colors.info} />
          </View>
        )}
        {e.label ? <Note>{e.label}</Note> : null}
      </DetailsPanel>
    );
  }

  const g = groupOf(d, selection.id);
  if (!g) return null;
  const members = d.nodes.filter((n) => n.group === g.id).length;
  return (
    <DetailsPanel
      icon="layers"
      tone={g.color ? COLORS[g.color] : colors.muted}
      title={g.label}
      onClose={onClose}
      floating={floating}
      actions={
        <>
          {rename}
          {askButton({ type: 'group', id: g.id, label: g.label })}
          {remove({ op: 'remove_group', group: g.id }, t(tk('genui.details.ungroup')))}
        </>
      }
    >
      {renaming ? (
        <TextField
          testID="genui-rename-field"
          label={t(tk('genui.details.rename'))}
          value={g.label}
          autoFocus
          onCommit={(text) => {
            setRenaming(false);
            if (text && text !== g.label) edits.edit({ op: 'update_group', group: g.id, label: text });
          }}
        />
      ) : null}
      <Note>{`${members} ${t.n(pk('genui.details.nodes'), members)}`}</Note>
      {editable ? (
        <TextField
          key={`group:${g.id}:${g.description ?? ''}`}
          testID="genui-field-description"
          label={t(tk('genui.diagram.description_placeholder'))}
          placeholder={t(tk('genui.diagram.description_placeholder'))}
          value={g.description ?? ''}
          onCommit={(text) => {
            const description = text || undefined;
            if (description !== g.description) edits.edit({ op: 'update_group', group: g.id, description: description ?? null });
          }}
        />
      ) : g.description ? (
        <Note>{g.description}</Note>
      ) : null}
    </DetailsPanel>
  );
}

function patchNode(edits: Edits<Diagram, DiagramChange>, n: Node, p: { label?: string; kind?: Node['kind']; group?: string | null; status?: Node['status'] | null; tech?: string | null; description?: string | null }) {
  const changed =
    (p.label !== undefined && p.label !== n.label) ||
    (p.kind !== undefined && p.kind !== n.kind) ||
    (p.group !== undefined && (p.group ?? undefined) !== n.group) ||
    (p.status !== undefined && (p.status ?? undefined) !== n.status) ||
    (p.tech !== undefined && (p.tech ?? undefined) !== n.tech) ||
    (p.description !== undefined && (p.description ?? undefined) !== n.description);
  if (changed) edits.edit({ op: 'update_node', node: n.id, patch: p });
}

function Chip({ text, tone }: { text: string; tone: string }) {
  useTheme();
  return (
    <View style={[styles.chip, { borderColor: alpha(tone, 0.3), backgroundColor: mix(tone, colors.surface, 0.12) }]}>
      <Text style={[styles.chipText, { color: tone }]}>{text}</Text>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { gap: space.gap },
    tools: { flexDirection: 'row', alignItems: 'center', gap: space.gutter, flexWrap: 'wrap' },
    toolButton: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center', borderRadius: radius.row, borderWidth: 1, borderColor: colors.edge, backgroundColor: colors.surface },
    toolText: { color: colors.fg, fontSize: type.body },
    pressed: { backgroundColor: colors.hover },
    hint: { color: colors.accent, fontSize: type.tab },
    empty: { paddingVertical: space.section, textAlign: 'center' },
    tag: { position: 'absolute', height: 18, justifyContent: 'center', paddingHorizontal: 6, borderRadius: 5, borderWidth: 1 },
    tagText: { fontSize: 9.5, fontWeight: '600', letterSpacing: 0.4 },
    labelSpot: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
    pill: { alignItems: 'center', maxWidth: '100%', paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.well },
    pillPicked: { borderColor: alpha(colors.accent, 0.6) },
    pillText: { color: alpha(colors.fg, 0.82), fontSize: 10.5, lineHeight: 13, textAlign: 'center' },
    pillCaption: { color: colors.faint, fontSize: 9, lineHeight: 12, fontFamily: type.monoFamily },
    card: { position: 'absolute', paddingHorizontal: 12, paddingVertical: 8, gap: 4, borderRadius: 12, borderWidth: 1 },
    shadow: { shadowColor: '#000000', shadowOpacity: 0.28, shadowOffset: { width: 0, height: 3 }, shadowRadius: 5, elevation: 3 },
    lifted: { shadowOpacity: 0.4, shadowRadius: 10, elevation: 8 },
    cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    cardTitle: { flex: 1, color: colors.fg, fontSize: 13, lineHeight: 16, fontWeight: '600' },
    dot: { width: 7, height: 7, borderRadius: 4 },
    cardText: { color: colors.muted, fontSize: 11, lineHeight: 13 },
    italic: { fontStyle: 'italic' },
    cardMeta: { marginTop: 'auto', color: colors.faint, fontSize: 9.5, lineHeight: 12, fontFamily: type.monoFamily },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    chip: { paddingHorizontal: 8, paddingVertical: 1, borderRadius: radius.pill, borderWidth: 1 },
    chipText: { fontSize: type.meta },
    id: { color: colors.faint, fontSize: 10.5, fontFamily: type.monoFamily },
  }),
);
