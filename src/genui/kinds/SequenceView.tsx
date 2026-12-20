import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { G, Line, Path, Polyline, Rect as SvgRect } from 'react-native-svg';

import { useT } from '../../i18n';
import { alpha, colors, mix, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { PAD } from '../layout/graph';
import {
  insertAt,
  laneAt,
  laneCenter,
  SELF_LOOP,
  SEQ_HEAD_H,
  sequenceGeometry,
  type Rect,
  type SequenceGeometry,
} from '../layout/sequence';
import {
  addMessageChange,
  laneOf,
  MESSAGE_KINDS,
  messageKindChange,
  messageTitle,
  moved,
  orderMessagesChange,
  orderParticipantsChange,
  type Participant,
  type ParticipantKind,
  type Sequence,
  type SequenceChange,
  sequenceKind,
  sequenceOf,
  indexOf,
  who,
} from '../model/sequence';
import { COLORS, color } from '../palette';
import { Ask } from '../ui/Ask';
import { Canvas, useTapDrag } from '../ui/Canvas';
import { Badge, chevron, Details, DetailsAction, Grab, type LineIconName, Pills, useText } from '../ui/Island';
import { ChangesBar, type Edits, useEdits } from '../ui/Details';
import { styles as parts } from '../ui/parts';
import type { KindProps } from './props';

const KIND_ICON: Record<ParticipantKind, LineIconName> = { actor: 'user', service: 'server', db: 'database', queue: 'layers', external: 'globe' };
const kindTone = (kind: ParticipantKind): string =>
  ({ actor: COLORS.pink, service: COLORS.blue, db: COLORS.green, queue: COLORS.yellow, external: COLORS.gray })[kind];
const toneOf = (p: Participant | undefined): string => (p ? color(p.color, kindTone(p.kind)) : colors.muted);

type Drag =
  | { kind: 'participant'; id: string; dx: number }
  | { kind: 'message'; id: string; dy: number }
  | { kind: 'connect'; lane: number; start: { x: number; y: number }; dx: number; dy: number };

function preview(seq: Sequence, g: SequenceGeometry, drag: Drag | null): Sequence {
  if (drag?.kind === 'participant') {
    const lane = laneOf(seq, drag.id);
    const order = moved(seq.participants.map((p) => p.id), drag.id, laneAt(g, laneCenter(lane) + drag.dx));
    return { ...seq, participants: order.map((id) => seq.participants.find((p) => p.id === id)!) };
  }
  if (drag?.kind === 'message') {
    const at = indexOf(seq, drag.id);
    const order = moved(seq.messages.map((m) => m.id), drag.id, insertAt(g, g.messages[at].from.y + drag.dy, at));
    return { ...seq, messages: order.map((id) => seq.messages.find((m) => m.id === id)!) };
  }
  return seq;
}

export function SequenceView({ surface, onEvent, onAsk, full }: KindProps<'sequence'>) {
  const { version } = useTheme();
  const t = useT();
  const tx = useText();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const agents = useMemo(() => sequenceOf(surface.spec), [surface.spec, version]);
  const edits = useEdits(sequenceKind, agents, surface, onEvent);
  const seq = edits.working;
  const base = useMemo(() => sequenceGeometry(seq), [seq]);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const editable = edits.editable;

  const shown = useMemo(() => preview(seq, base, drag), [seq, base, drag]);
  const g = useMemo(() => (shown === seq ? base : sequenceGeometry(shown)), [shown, seq, base]);

  const bar = <ChangesBar edits={edits as Edits<unknown, unknown>} unit="genui.panel.changes" send="genui.panel.send" discard="genui.panel.discard" />;
  if (!seq.participants.length)
    return (
      <View style={styles.wrap}>
        <Text style={parts.meta}>{t('native.genui.empty_sequence')}</Text>
        {bar}
      </View>
    );

  const out = (change: SequenceChange | null) => {
    if (change) edits.edit(change);
  };
  const drop = (d: Drag | null) => {
    setDrag(null);
    if (!d) return;
    if (d.kind === 'participant') {
      const order = moved(seq.participants.map((p) => p.id), d.id, laneAt(base, laneCenter(laneOf(seq, d.id)) + d.dx));
      out(orderParticipantsChange(seq, order));
    } else if (d.kind === 'message') {
      const at = indexOf(seq, d.id);
      const order = moved(seq.messages.map((m) => m.id), d.id, insertAt(base, base.messages[at].from.y + d.dy, at));
      out(orderMessagesChange(seq, order));
    } else {
      const target = laneAt(base, d.start.x + d.dx);
      const from = seq.participants[d.lane];
      const to = seq.participants[target];
      if (!from || !to) return;
      const change = addMessageChange(seq, from.id, to.id, insertAt(base, d.start.y, null));
      if (change?.op === 'add_message' && edits.edit(change)) setSelected(`m:${change.message.id}`);
    }
  };

  const b = g.bounds;
  const w = Math.ceil(b.w + 2 * PAD);
  const h = Math.ceil(b.h + 2 * PAD);
  const ox = PAD - b.x;
  const oy = PAD - b.y;
  const place = (r: Rect) => ({ left: r.x + ox, top: r.y + oy, width: r.w, height: r.h });
  const frame = colors.muted;
  const label = t('native.genui.kind.sequence');

  const details = selected ? (
    <SequenceDetails
      seq={shown}
      selected={selected}
      full={full}
      editable={editable}
      onAsk={onAsk}
      onChange={(change) => {
        if (!change) return;
        if (edits.edit(change) && change.op.startsWith('remove')) setSelected(null);
      }}
    />
  ) : null;

  return (
    <View style={[styles.wrap, full && styles.full]}>
      <Canvas width={w} height={h} full={full} fit locked={!!drag} label={label}>
        <View style={{ width: w, height: h }}>
          <Svg width={w} height={h} viewBox={`${b.x - PAD} ${b.y - PAD} ${w} ${h}`} accessibilityLabel={label}>
            {g.fragments.map((f, i) => (
              <G key={`f${i}`}>
                <SvgRect x={f.rect.x} y={f.rect.y} width={f.rect.w} height={f.rect.h} rx={16} fill={alpha(frame, 0.07)} stroke={alpha(frame, 0.42)} strokeWidth={1.5} />
                {f.branches.map((br, j) => (
                  <Line key={j} x1={f.rect.x} y1={br.y} x2={f.rect.x + f.rect.w} y2={br.y} stroke={alpha(frame, 0.42)} strokeWidth={1} strokeDasharray="5 4" />
                ))}
              </G>
            ))}
            {g.heads.map((head, lane) => {
              const x = head.x + head.w / 2;
              return <Line key={`l${lane}`} x1={x} y1={SEQ_HEAD_H} x2={x} y2={g.lifelineEnd} stroke={alpha(toneOf(shown.participants[lane]), 0.4)} strokeWidth={1.25} strokeDasharray="6 5" />;
            })}
            {g.bars.map(([lane, r], i) => {
              const tone = toneOf(shown.participants[lane]);
              return <SvgRect key={`b${i}`} x={r.x} y={r.y} width={r.w} height={r.h} rx={2} fill={mix(tone, colors.well, 0.18)} stroke={alpha(tone, 0.6)} strokeWidth={1} />;
            })}
            {shown.messages.map((m, i) => {
              const geo = g.messages[i];
              const picked = selected === `m:${m.id}`;
              const stroke = picked ? colors.accent : m.kind === 'return' ? colors.muted : alpha(colors.fg, 0.75);
              const dash = m.kind === 'return' ? '5 4' : m.kind === 'async' ? '2 3' : undefined;
              const c2 = { x: geo.to.x + SELF_LOOP * 1.3, y: geo.to.y + 6 };
              const d = geo.selfLoop
                ? `M${geo.from.x},${geo.from.y} C${geo.from.x + SELF_LOOP * 1.3},${geo.from.y - 6} ${c2.x},${c2.y} ${geo.to.x},${geo.to.y}`
                : `M${geo.from.x},${geo.from.y} L${geo.to.x},${geo.to.y}`;
              return (
                <G key={m.id}>
                  <Path d={d} fill="none" stroke={stroke} strokeWidth={picked ? 2 : 1.5} strokeDasharray={dash} />
                  <Polyline points={chevron(geo.to, geo.selfLoop ? c2 : geo.from)} fill="none" stroke={stroke} strokeWidth={picked ? 2 : 1.5} strokeLinecap="round" strokeLinejoin="round" />
                </G>
              );
            })}
            {drag?.kind === 'connect' ? (
              <Line x1={drag.start.x} y1={drag.start.y} x2={drag.start.x + drag.dx} y2={drag.start.y + drag.dy} stroke={colors.accent} strokeWidth={1.5} strokeDasharray="4 3" />
            ) : null}
          </Svg>

          {editable
            ? shown.participants.map((p, lane) => (
                <Lifeline
                  key={`grip-${p.id}`}
                  id={p.id}
                  label={tx('native.genui.sequence.lifeline', 'Lifeline of {label}: long-press and drag to another to add a message', { label: p.label })}
                  style={{ left: laneCenter(lane) - 12 + ox, top: SEQ_HEAD_H + oy, width: 24, height: g.lifelineEnd - SEQ_HEAD_H }}
                  onDrag={(start, dx, dy) => setDrag({ kind: 'connect', lane, start, dx, dy })}
                  onDrop={(start, dx, dy) => drop({ kind: 'connect', lane, start, dx, dy })}
                  onCancel={() => setDrag(null)}
                  x={laneCenter(lane)}
                />
              ))
            : null}

          {shown.fragments.map((f, i) => {
            const geo = g.fragments[i];
            return (
              <View key={`ft${f.id}`} pointerEvents="none">
                <View style={[styles.tag, { left: geo.rect.x + 8 + ox, top: geo.rect.y + 4 + oy, maxWidth: geo.rect.w - 16, backgroundColor: mix(frame, colors.well, 0.16), borderColor: alpha(frame, 0.4) }]}>
                  <Text style={styles.tagKind}>{f.kind}</Text>
                  {f.label ? <Text style={styles.tagLabel} numberOfLines={1}>{`[${f.label}]`}</Text> : null}
                </View>
                {geo.branches.map((br, j) =>
                  br.label ? (
                    <View key={j} style={[styles.branch, { left: geo.rect.x + 4 + ox, top: br.y + 2 + oy }]}>
                      <Text style={styles.branchText}>{`[${br.label}]`}</Text>
                    </View>
                  ) : null,
                )}
              </View>
            );
          })}

          {shown.messages.map((m, i) => {
            const geo = g.messages[i];
            const band = { x: geo.row.x, y: geo.from.y - 18, w: Math.max(geo.row.w, 32), h: 32 };
            const picked = selected === `m:${m.id}`;
            return (
              <View key={`m${m.id}`}>
                <Grab
                  testID={`genui-seq-message-${m.id}`}
                  label={tx('native.genui.sequence.message', 'Message {title}', { title: messageTitle(shown, m) })}
                  style={[place(band), styles.band, picked && styles.bandPicked, drag?.kind === 'message' && drag.id === m.id && styles.bandDragging]}
                  draggable={editable}
                  onTap={() => setSelected(`m:${m.id}`)}
                  onStart={() => {
                    setSelected(`m:${m.id}`);
                    setDrag({ kind: 'message', id: m.id, dy: 0 });
                  }}
                  onMove={(info) => setDrag({ kind: 'message', id: m.id, dy: info.dy })}
                  onEnd={(info) => drop({ kind: 'message', id: m.id, dy: info.dy })}
                  onCancel={() => setDrag(null)}
                />
                {m.label ? (
                  <View pointerEvents="none" style={[styles.labelBox, place({ x: geo.label.x - 80, y: geo.label.y - 12, w: 160, h: 24 }), geo.selfLoop && styles.labelStart]}>
                    <Text style={[styles.labelPill, picked && styles.labelPicked]} numberOfLines={1}>
                      {m.label}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          })}

          {shown.participants.map((p, lane) => {
            const head = g.heads[lane];
            const tone = toneOf(p);
            const picked = selected === `p:${p.id}`;
            return (
              <Grab
                key={`p${p.id}`}
                testID={`genui-seq-participant-${p.id}`}
                label={tx('native.genui.sequence.participant', 'Participant {label}', { label: p.label })}
                style={[
                  place(head),
                  styles.card,
                  { backgroundColor: mix(tone, colors.surface, 0.14), borderColor: picked ? colors.accent : alpha(tone, 0.55) },
                ]}
                draggable={editable}
                onTap={() => setSelected(`p:${p.id}`)}
                onStart={() => {
                  setSelected(`p:${p.id}`);
                  setDrag({ kind: 'participant', id: p.id, dx: 0 });
                }}
                onMove={(info) => setDrag({ kind: 'participant', id: p.id, dx: info.dx })}
                onEnd={(info) => drop({ kind: 'participant', id: p.id, dx: info.dx })}
                onCancel={() => setDrag(null)}
              >
                <Badge tone={tone} icon={KIND_ICON[p.kind]} custom={p.icon} />
                <View style={styles.cardText}>
                  <Text style={styles.cardLabel} numberOfLines={1}>
                    {p.label}
                  </Text>
                  <Text style={styles.cardKind}>{p.kind}</Text>
                </View>
              </Grab>
            );
          })}
        </View>
      </Canvas>
      {details}
      {editable && !full ? (
        <Text style={parts.meta}>
          {tx('native.genui.sequence.hint', 'Long-press a lifeline and drag to another to add a message · long-press messages and participants to reorder · tap for details')}
        </Text>
      ) : null}
      {bar}
    </View>
  );
}

function Lifeline({
  id,
  label,
  style,
  x,
  onDrag,
  onDrop,
  onCancel,
}: {
  id: string;
  label: string;
  style: object;
  x: number;
  onDrag: (start: { x: number; y: number }, dx: number, dy: number) => void;
  onDrop: (start: { x: number; y: number }, dx: number, dy: number) => void;
  onCancel: () => void;
}) {
  const start = useRef({ x, y: SEQ_HEAD_H });
  const { gesture } = useTapDrag({
    testID: `genui-seq-lifeline-${id}`,
    draggable: true,
    onGrant: (at) => {
      start.current = { x, y: SEQ_HEAD_H + at.y };
    },
    onStart: () => onDrag(start.current, 0, 0),
    onMove: (info) => onDrag(start.current, info.dx, info.dy),
    onEnd: (info) => onDrop(start.current, info.dx, info.dy),
    onCancel,
  });
  return (
    <GestureDetector gesture={gesture}>
      <View testID={`genui-seq-lifeline-${id}`} accessibilityLabel={label} style={[styles.lifeline, style]} />
    </GestureDetector>
  );
}

function SequenceDetails({
  seq,
  selected,
  full,
  editable,
  onAsk,
  onChange,
}: {
  seq: Sequence;
  selected: string;
  full?: boolean;
  editable: boolean;
  onAsk: KindProps<'sequence'>['onAsk'];
  onChange: (change: SequenceChange | null) => void;
}) {
  useTheme();
  const t = useT();
  const tx = useText();
  const [what, id] = [selected.slice(0, 1), selected.slice(2)];
  const ask = t('genui.sequence.ask');
  const del = tx('genui.sequence.delete', 'Delete');
  if (what === 'p') {
    const p = seq.participants.find((x) => x.id === id);
    if (!p) return null;
    return (
      <Details testID="genui-seq-details" tone={toneOf(p)} icon={KIND_ICON[p.kind]} title={p.label} full={full}>
        <Text style={styles.detailsLine}>{p.kind}</Text>
        <View style={styles.actions}>
          {onAsk ? <Ask variant="action" testID="genui-seq-ask" label={ask} text={ask} onPress={() => onAsk({ type: 'participant', label: p.label })} /> : null}
          {editable ? <DetailsAction testID="genui-seq-delete" icon="trash" label={del} onPress={() => onChange({ op: 'remove_participant', participant: p.id })} /> : null}
        </View>
      </Details>
    );
  }
  const at = indexOf(seq, id);
  const m = seq.messages[at];
  if (!m) return null;
  const title = messageTitle(seq, m);
  const step = tx('genui.sequence.step', 'step');
  return (
    <Details testID="genui-seq-details" tone={colors.info} icon="arrow-left-right" title={title} full={full}>
      <Text style={styles.detailsLine}>{`${who(seq, m.from)} → ${who(seq, m.to)} · ${step} ${at + 1}`}</Text>
      {m.from !== m.to ? (
        <Pills
          id="genui-seq-message-kind"
          choices={MESSAGE_KINDS}
          current={m.kind}
          disabled={!editable}
          onPick={editable ? (kind) => onChange(messageKindChange(seq, m.id, kind as (typeof MESSAGE_KINDS)[number])) : undefined}
        />
      ) : null}
      {m.note ? <Text style={styles.detailsLine}>{m.note}</Text> : null}
      <View style={styles.actions}>
        {onAsk ? <Ask variant="action" testID="genui-seq-ask" label={ask} text={ask} onPress={() => onAsk({ type: 'message', title })} /> : null}
        {editable ? <DetailsAction testID="genui-seq-delete" icon="trash" label={del} onPress={() => onChange({ op: 'remove_message', message: m.id })} /> : null}
      </View>
    </Details>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { gap: space.gap },
    full: { flex: 1 },
    card: {
      position: 'absolute',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      borderWidth: 1,
      borderRadius: 12,
      shadowColor: '#000000',
      shadowOpacity: 0.12,
      shadowOffset: { width: 0, height: 2 },
      shadowRadius: 4,
      elevation: 2,
    },
    cardText: { flex: 1, minWidth: 0 },
    cardLabel: { color: colors.fg, fontSize: 13, fontWeight: '600' },
    cardKind: { color: colors.faint, fontSize: 10.5 * type.codeScale, fontFamily: type.monoFamily },
    lifeline: { position: 'absolute' },
    band: { position: 'absolute', borderRadius: 6 },
    bandPicked: { backgroundColor: alpha(colors.accent, 0.06) },
    bandDragging: { backgroundColor: alpha(colors.accent, 0.1) },
    labelBox: { position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    labelStart: { justifyContent: 'flex-start' },
    labelPill: {
      maxWidth: '100%',
      paddingHorizontal: 6,
      paddingVertical: 1.5,
      borderRadius: 6,
      overflow: 'hidden',
      backgroundColor: colors.well,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.fg,
      fontSize: 10.5,
    },
    labelPicked: { borderColor: alpha(colors.accent, 0.6), color: colors.accent },
    tag: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 6, height: 18, paddingHorizontal: 6, borderRadius: 5, borderWidth: 1, overflow: 'hidden' },
    tagKind: { color: colors.accent, fontSize: 10 * type.codeScale, fontWeight: '600', fontFamily: type.monoFamily },
    tagLabel: { flexShrink: 1, color: colors.muted, fontSize: 10 },
    branch: { position: 'absolute', paddingHorizontal: 4, borderRadius: 4, backgroundColor: colors.well },
    branchText: { color: colors.muted, fontSize: 11 },
    detailsLine: { color: colors.muted, fontSize: 12 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  }),
);

