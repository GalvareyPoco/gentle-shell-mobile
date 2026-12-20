import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, G, Path, Polygon, Polyline, Rect } from 'react-native-svg';

import { useT } from '../../i18n';
import { alpha, colors, mix, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import type { AskSubject } from '../ask';
import { GROUP_PAD } from '../layout/diagram';
import { type Area, labelSize, pointAlong } from '../layout/graph';
import { STATE_H, STATE_W, stateCanvas, stateRadius } from '../layout/state';
import {
  freshStateId,
  freshTransitionId,
  type Machine,
  machineKind,
  type MachineState,
  parseMachine,
  STATE_KINDS,
  type StateChange,
  type StateKind,
  stateOf,
  transitionOf,
  transitionText,
} from '../model/state';
import { COLORS } from '../palette';
import { Canvas, useTapDrag } from '../ui/Canvas';
import { Action, AddButton, Badge, ChangesBar, DetailsPanel, type Edits, Note, Pills, TextField, tk, useEdits } from '../ui/Details';
import { dragTo, snap } from '../ui/drag';
import { styles as parts } from '../ui/parts';
import type { KindProps } from './props';

type Selection = { type: 'state' | 'transition'; id: string };

const stateTone = (s: MachineState, current: boolean) => (current ? colors.accent : s.color ? COLORS[s.color] : colors.muted);

export function StateView({ surface, onEvent, onAsk, full }: KindProps<'state'>) {
  const { version } = useTheme();
  const t = useT();
  const base = useMemo(() => parseMachine(surface.spec), [surface.spec]);
  const edits = useEdits(machineKind, base, surface, onEvent);
  const m = edits.working;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const laid = useMemo(() => stateCanvas(m), [m, version]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const editable = edits.editable;

  const select = (next: Selection | null) => {
    setRenaming(false);
    setSelection(next);
  };

  const tapState = (id: string) => {
    if (connecting) {
      const transition = { id: freshTransitionId(m, connecting, id), from: connecting, to: id };
      setConnecting(null);
      if (edits.edit({ op: 'add_transition', transition })) {
        setSelection({ type: 'transition', id: transition.id });
        setRenaming(true);
      }
      return;
    }
    select({ type: 'state', id });
  };

  const drop = (s: MachineState, dx: number, dy: number) => {
    setDrag(null);
    const slot = laid.slots.get(s.id);
    if (!slot || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) return;
    const to = dragTo({ x: slot.x, y: slot.y }, { dx, dy });
    edits.edit({ op: 'move', state: s.id, x: to.x, y: to.y });
  };

  const addState = () => {
    const label = `State ${m.states.length + 1}`;
    const right = m.states.length ? Math.max(...[...laid.slots.values()].map((a) => a.x + a.w)) + 40 : 0;
    const top = m.states.length ? Math.min(...[...laid.slots.values()].map((a) => a.y)) : 0;
    const state: MachineState = { id: freshStateId(m, label), label, kind: 'normal', x: snap(right), y: snap(top) };
    if (edits.edit({ op: 'add_state', state })) {
      setSelection({ type: 'state', id: state.id });
      setRenaming(true);
    }
  };

  const b = laid.bounds;
  const drawing = (
    <View style={{ width: b.w, height: b.h }}>
      <Svg width={b.w} height={b.h} viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`} style={StyleSheet.absoluteFill}>
        {m.groups.map((g) => {
          const box = laid.groups.get(g.id);
          if (!box) return null;
          const tone = g.color ? COLORS[g.color] : colors.muted;
          return <Rect key={g.id} x={box.x} y={box.y} width={box.w} height={box.h} rx={16} fill={alpha(tone, 0.07)} stroke={alpha(tone, 0.42)} strokeWidth={1.5} />;
        })}
        {m.transitions.map((tr, i) => {
          const r = laid.edges[i];
          if (!r?.d) return null;
          const picked = selection?.type === 'transition' && selection.id === tr.id;
          const stroke = picked ? colors.accent : alpha(colors.muted, 0.85);
          return (
            <G key={tr.id}>
              <Path d={r.d} fill="none" stroke={stroke} strokeWidth={picked ? 2.25 : 1.5} />
              <Polyline points={r.chevron} fill="none" stroke={stroke} strokeWidth={picked ? 2.25 : 1.5} strokeLinecap="round" strokeLinejoin="round" />
            </G>
          );
        })}
        {m.states.map((s) => {
          const shape = laid.shapes.get(s.id);
          if (!shape || s.kind === 'normal') return null;
          const picked = selection?.type === 'state' && selection.id === s.id;
          const moving = drag?.id === s.id ? drag : null;
          const cx = shape.x + shape.w / 2 + (moving?.dx ?? 0);
          const cy = shape.y + shape.h / 2 + (moving?.dy ?? 0);
          const r = stateRadius(s.kind);
          const tone = picked ? colors.accent : s.color ? COLORS[s.color] : s.kind === 'choice' ? colors.muted : colors.fg;
          if (s.kind === 'initial')
            return (
              <G key={s.id}>
                <Circle cx={cx} cy={cy} r={r + 3} fill={alpha(tone, 0.14)} />
                <Circle cx={cx} cy={cy} r={r} fill={tone} />
              </G>
            );
          if (s.kind === 'final')
            return (
              <G key={s.id}>
                <Circle cx={cx} cy={cy} r={r} fill={mix(tone, colors.surface, 0.14)} stroke={tone} strokeWidth={1.5} />
                <Circle cx={cx} cy={cy} r={r - 4.5} fill={tone} />
              </G>
            );
          return (
            <G key={s.id}>
              <Polygon points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`} fill={picked ? colors.accent : alpha(tone, 0.55)} />
              <Polygon points={`${cx},${cy - r * 0.9} ${cx + r * 0.9},${cy} ${cx},${cy + r * 0.9} ${cx - r * 0.9},${cy}`} fill={mix(tone, colors.surface, 0.14)} />
            </G>
          );
        })}
      </Svg>
      {m.groups.map((g) => {
        const box = laid.groups.get(g.id);
        if (!box) return null;
        const tone = g.color ? COLORS[g.color] : colors.muted;
        return (
          <View key={g.id} style={[styles.tag, { left: box.x - b.x + 10, top: box.y - b.y + 4, maxWidth: box.w - GROUP_PAD, borderColor: alpha(tone, 0.4), backgroundColor: alpha(tone, 0.16) }]}>
            <Text style={[styles.tagText, { color: tone }]} numberOfLines={1}>
              {g.label.toUpperCase()}
            </Text>
          </View>
        );
      })}
      {m.transitions.map((tr, i) => {
        const r = laid.edges[i];
        if (!r?.points.length) return null;
        const label = transitionText(tr);
        const picked = selection?.type === 'transition' && selection.id === tr.id;
        const at = laid.labels[i] ?? pointAlong(r.points, 0.5);
        const size = label ? labelSize(label) : { w: 28, h: 28 };
        return (
          <Pressable
            key={tr.id}
            testID={`genui-transition-${tr.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${stateOf(m, tr.from)?.label ?? tr.from} → ${stateOf(m, tr.to)?.label ?? tr.to}${label ? `: ${label}` : ''}`}
            onPress={() => select({ type: 'transition', id: tr.id })}
            hitSlop={6}
            style={[styles.labelSpot, { left: at.x - b.x - size.w / 2, top: at.y - b.y - size.h / 2, width: size.w, height: size.h }]}
          >
            {label ? (
              <View style={[styles.pill, picked && styles.pillPicked]}>
                <Text style={[styles.pillText, picked && { color: colors.accent }]} numberOfLines={1}>
                  {label}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
      {m.states.map((s) => {
        const slot = laid.slots.get(s.id);
        const shape = laid.shapes.get(s.id);
        if (!slot || !shape) return null;
        const moving = drag?.id === s.id ? drag : null;
        const at = s.kind === 'normal' ? slot : shape;
        return (
          <StateCard
            key={s.id}
            state={s}
            area={{ ...at, x: at.x - b.x + (moving?.dx ?? 0), y: at.y - b.y + (moving?.dy ?? 0) }}
            current={m.current === s.id}
            selected={selection?.type === 'state' && selection.id === s.id}
            target={!!connecting}
            lifted={!!moving}
            draggable={editable}
            currentText={t(tk('genui.states.current'))}
            onTap={() => tapState(s.id)}
            onStart={() => {
              setConnecting(null);
              select({ type: 'state', id: s.id });
              setDrag({ id: s.id, dx: 0, dy: 0 });
            }}
            onMove={(dx, dy) => setDrag({ id: s.id, dx, dy })}
            onEnd={(dx, dy) => drop(s, dx, dy)}
            onCancel={() => setDrag(null)}
          />
        );
      })}
    </View>
  );

  if (!m.states.length && !editable) return <Text style={parts.meta}>{t('native.genui.empty_state')}</Text>;

  const details = selection ? (
    <StateDetails
      m={m}
      selection={selection}
      edits={edits}
      renaming={renaming}
      setRenaming={setRenaming}
      onClose={() => select(null)}
      onConnect={(id) => {
        setConnecting(id);
        setRenaming(false);
      }}
      onAsk={onAsk}
      onGone={() => select(null)}
      floating={full}
    />
  ) : null;
  const tools = editable ? (
    <View style={styles.tools}>
      <AddButton testID="genui-add-state" label={t(tk('genui.panel.add_state'))} onPress={addState} />
    </View>
  ) : null;
  const hint = connecting ? (
    <Text testID="genui-connect-hint" style={styles.hint}>
      {t(tk('genui.states.connect_hint'), { state: stateOf(m, connecting)?.label ?? connecting })}
    </Text>
  ) : null;
  const empty = !m.states.length ? <Text style={[parts.meta, styles.empty]}>{t(tk('genui.states.empty'))}</Text> : null;
  const bar = <ChangesBar edits={edits as Edits<unknown, unknown>} unit="genui.panel.changes" send="genui.panel.send" discard="genui.panel.discard" />;

  if (full)
    return (
      <Canvas
        width={b.w}
        height={b.h}
        full
        locked={!!drag}
        label={t('genui.panel.title.state')}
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
      {m.states.length ? (
        <Canvas width={b.w} height={b.h} fit locked={!!drag} label={t('genui.panel.title.state')}>
          {drawing}
        </Canvas>
      ) : null}
      {hint}
      {details}
      {bar}
    </View>
  );
}

interface StateCardProps {
  state: MachineState;
  area: Area;
  current: boolean;
  selected: boolean;
  target: boolean;
  lifted: boolean;
  draggable: boolean;
  currentText: string;
  onTap: () => void;
  onStart: () => void;
  onMove: (dx: number, dy: number) => void;
  onEnd: (dx: number, dy: number) => void;
  onCancel: () => void;
}

function StateCard({ state: s, area, current, selected, target, lifted, draggable, currentText, onTap, onStart, onMove, onEnd, onCancel }: StateCardProps) {
  useTheme();
  const tone = stateTone(s, current);
  const { gesture } = useTapDrag({
    testID: `genui-state-${s.id}`,
    draggable,
    onTap,
    onStart: () => onStart(),
    onMove: (i) => onMove(i.dx, i.dy),
    onEnd: (i) => onEnd(i.dx, i.dy),
    onCancel,
  });
  const common = {
    testID: `genui-state-${s.id}`,
    accessible: true,
    accessibilityRole: 'button' as const,
    accessibilityLabel: current ? `${s.label}, ${currentText}` : s.label,
    accessibilityState: { selected },
    onAccessibilityTap: onTap,
  };
  if (s.kind !== 'normal')
    return (
      <GestureDetector gesture={gesture}>
        <View {...common} style={[styles.pseudo, { left: area.x, top: area.y, width: area.w, height: area.h, borderRadius: area.w / 2 }, (selected || target) && styles.pseudoPicked]}>
          {s.kind === 'choice' ? (
            <Text style={[styles.choiceLabel, { top: area.h + 4, width: area.w + 80, left: -40 }]} numberOfLines={1}>
              {s.label}
            </Text>
          ) : null}
        </View>
      </GestureDetector>
    );
  return (
    <GestureDetector gesture={gesture}>
    <View
      {...common}
      style={[
        styles.card,
        { left: area.x, top: area.y, width: area.w || STATE_W, height: area.h || STATE_H, backgroundColor: mix(tone, colors.surface, 0.14), borderColor: alpha(tone, 0.55) },
        current && { borderWidth: 2, borderColor: colors.accent },
        (selected || target) && { borderColor: colors.accent },
        selected && styles.ring,
        lifted && styles.lifted,
      ]}
    >
      {s.icon ? <Badge tone={tone} icon={s.icon} /> : null}
      <View style={styles.cardBody}>
        <View style={styles.cardHead}>
          {current ? <View style={[styles.dot, { backgroundColor: colors.accent }]} /> : null}
          <Text style={styles.cardTitle} numberOfLines={1}>
            {s.label}
          </Text>
        </View>
        {s.description ? (
          <Text style={styles.cardText} numberOfLines={1}>
            {s.description}
          </Text>
        ) : current ? (
          <Text style={styles.currentText}>{currentText}</Text>
        ) : null}
      </View>
    </View>
    </GestureDetector>
  );
}

interface DetailsProps {
  m: Machine;
  selection: Selection;
  edits: Edits<Machine, StateChange>;
  renaming: boolean;
  setRenaming: (on: boolean) => void;
  onClose: () => void;
  onConnect: (state: string) => void;
  onAsk?: (subject: AskSubject) => void;
  onGone: () => void;
  floating?: boolean;
}

function StateDetails({ m, selection, edits, renaming, setRenaming, onClose, onConnect, onAsk, onGone, floating }: DetailsProps) {
  useTheme();
  const t = useT();
  const editable = edits.editable;
  const rename = editable ? <Action testID="genui-state-rename" icon="pencil" label={t(tk('genui.states.rename'))} onPress={() => setRenaming(true)} /> : null;
  const remove = (change: StateChange) =>
    editable ? (
      <Action
        testID="genui-state-delete"
        icon="x"
        label={t(tk('genui.states.delete'))}
        onPress={() => {
          if (edits.edit(change)) onGone();
        }}
      />
    ) : null;
  const ask = (subject: AskSubject) => (onAsk ? <Action testID="genui-state-ask" icon="message-square" label={t('genui.states.ask')} onPress={() => onAsk(subject)} /> : null);

  if (selection.type === 'state') {
    const s = stateOf(m, selection.id);
    if (!s) return null;
    const current = m.current === s.id;
    return (
      <DetailsPanel
        icon={s.icon ?? 'circle-dot'}
        tone={stateTone(s, current)}
        title={s.label}
        onClose={onClose}
        floating={floating}
        actions={
          <>
            {rename}
            {editable && !current ? <Action testID="genui-state-current" icon="check" label={t(tk('genui.states.make_current'))} onPress={() => edits.edit({ op: 'set_current', state: s.id })} /> : null}
            {editable ? <Action testID="genui-state-connect" icon="chevron-right" label={t(tk('genui.states.add_transition'))} onPress={() => onConnect(s.id)} /> : null}
            {ask({ type: 'state', label: s.label })}
            {remove({ op: 'remove_state', state: s.id })}
          </>
        }
      >
        {renaming ? (
          <TextField
            testID="genui-rename-field"
            label={t(tk('genui.states.rename'))}
            value={s.label}
            autoFocus
            onCommit={(text) => {
              setRenaming(false);
              if (text && text !== s.label) edits.edit({ op: 'update_state', state: s.id, label: text });
            }}
          />
        ) : null}
        {editable ? (
          <Pills
            testID="genui-state-kind"
            options={STATE_KINDS.map((k) => ({ value: k, label: k }))}
            value={s.kind}
            onPick={(k) => {
              if (k !== s.kind) edits.edit({ op: 'update_state', state: s.id, kind: k as StateKind });
            }}
          />
        ) : (
          <Note mono>{s.kind}</Note>
        )}
        {current ? <Note tone={colors.accent}>{t(tk('genui.states.current_state'))}</Note> : null}
        {s.description ? <Note>{s.description}</Note> : null}
      </DetailsPanel>
    );
  }
  const tr = transitionOf(m, selection.id);
  if (!tr) return null;
  const who = (id: string) => stateOf(m, id)?.label ?? id;
  const label = transitionText(tr);
  return (
    <DetailsPanel
      icon="arrow-right"
      tone={colors.info}
      title={`${who(tr.from)} → ${who(tr.to)}`}
      onClose={onClose}
      floating={floating}
      actions={
        <>
          {rename}
          {ask({ type: 'transition', label, from: who(tr.from), to: who(tr.to) })}
          {remove({ op: 'remove_transition', transition: tr.id })}
        </>
      }
    >
      {renaming ? (
        <TextField
          testID="genui-rename-field"
          label={t(tk('genui.states.rename'))}
          value={tr.event ?? ''}
          autoFocus
          onCommit={(text) => {
            setRenaming(false);
            const event = text || undefined;
            if (event !== tr.event) edits.edit({ op: 'update_transition', transition: tr.id, event: event ?? null });
          }}
        />
      ) : null}
      <Note>{label || t(tk('genui.states.no_event'))}</Note>
    </DetailsPanel>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { gap: space.gap },
    tools: { flexDirection: 'row', alignItems: 'center', gap: space.gutter, flexWrap: 'wrap' },
    hint: { color: colors.accent, fontSize: type.tab },
    empty: { paddingVertical: space.section, textAlign: 'center' },
    tag: { position: 'absolute', height: 18, justifyContent: 'center', paddingHorizontal: 6, borderRadius: 5, borderWidth: 1 },
    tagText: { fontSize: 9.5, fontWeight: '600', letterSpacing: 0.4 },
    labelSpot: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
    pill: { maxWidth: '100%', paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.well },
    pillPicked: { borderColor: alpha(colors.accent, 0.6) },
    pillText: { color: alpha(colors.fg, 0.82), fontSize: 10.5, lineHeight: 13 },
    pseudo: { position: 'absolute' },
    pseudoPicked: { borderWidth: 2, borderColor: alpha(colors.accent, 0.5) },
    choiceLabel: { position: 'absolute', textAlign: 'center', color: colors.muted, fontSize: 10.5 },
    card: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, shadowColor: '#000000', shadowOpacity: 0.28, shadowOffset: { width: 0, height: 3 }, shadowRadius: 5, elevation: 3 },
    ring: { shadowColor: colors.accent, shadowOpacity: 0.5, shadowRadius: 4 },
    lifted: { shadowOpacity: 0.4, shadowRadius: 10, elevation: 8 },
    cardBody: { flex: 1, justifyContent: 'center' },
    cardHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    dot: { width: 7, height: 7, borderRadius: 4 },
    cardTitle: { flex: 1, color: colors.fg, fontSize: 13, fontWeight: '600' },
    cardText: { color: colors.muted, fontSize: 11 },
    currentText: { color: colors.accent, fontSize: 10.5 },
    toolButton: { borderRadius: radius.row },
  }),
);
