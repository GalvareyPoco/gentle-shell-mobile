import { useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  LayoutAnimation,
  Pressable,
  type ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { GestureDetector, ScrollView as GestureScrollView } from 'react-native-gesture-handler';

import { providerTone } from '../../conversation/display';
import { useT, type TextKey } from '../../i18n';
import { alpha, colors, field, radius, space, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { themed, useTheme } from '../../theme/store';
import { BottomSheet } from '../../ui/BottomSheet';
import { Ico } from '../../ui/Lucide';
import { SheetHost } from '../../ui/SheetHost';
import {
  addCardChange,
  type BoardChange,
  boardKind,
  cardAgent,
  cardFields,
  cardsOf,
  type CardFields,
  type Column,
  columnsOf,
  countText,
  dropIndex,
  dropped,
  idsOf,
  applyOrder,
  moveChange,
  normalBoard,
  overLimit,
  startsCards,
  updateCardChange,
} from '../model/kanban';
import type { KanbanCard } from '../types';
import { Ask } from '../ui/Ask';
import { useTapDrag } from '../ui/Canvas';
import { TOUCH_SLOP, type DragInfo } from '../ui/drag';
import { ChangesBar, type Edits, useEdits } from '../ui/Details';
import { Chip } from '../ui/parts';
import { arr, str } from '../util';
import { MiniIcon } from './ChecklistView';
import type { KindProps } from './props';

const k = (key: string) => key as TextKey;

const PAD = 12;
const COL_W = 236;
const COL_GAP = 12;
const HEAD_H = 34;
const CARD_GAP = 8;
const ADD_H = 30;
const CARD_PAD = 10;
const CARD_W = COL_W - 16;
const EDGE = 36;

const countLabel = (c: Column, n: number) =>
  c.limit ? `${c.label}: ${n} of ${c.limit}${overLimit(c, n) ? ', over the limit' : ''}` : `${c.label}: ${n} ${n === 1 ? 'card' : 'cards'}`;

function cardHeight(card: KanbanCard): number {
  let h = CARD_PAD * 2 + 18;
  if (card.description) h += 20;
  if (arr(card.tags).length || card.assignee || card.ref) h += 26;
  if (cardAgent(card)) h += 20;
  return h;
}

interface Layout {
  columns: { x: number; bottom: number }[];
  cards: Map<string, { x: number; y: number; h: number }>;
  width: number;
  height: number;
}

function layout(columns: Column[], cards: KanbanCard[], without: string | null = null): Layout {
  const out: Layout = { columns: [], cards: new Map(), width: 0, height: 0 };
  let bottom = 0;
  columns.forEach((column, ci) => {
    const x = PAD + ci * (COL_W + COL_GAP);
    let y = PAD + HEAD_H;
    for (const card of cards) {
      if (card.column !== column.id || card.id === without) continue;
      const h = cardHeight(card);
      out.cards.set(card.id, { x: x + 8, y, h });
      y += h + CARD_GAP;
    }
    bottom = Math.max(bottom, y + ADD_H);
    out.columns.push({ x, bottom: y });
  });
  const n = Math.max(columns.length, 1);
  out.width = PAD * 2 + n * COL_W + (n - 1) * COL_GAP;
  out.height = bottom + PAD;
  return out;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0])
    .join('')
    .toUpperCase();

const tagTone = (tag: string): string => [colors.accent, colors.info, colors.success, colors.champagne, colors.warning][providerTone(tag)];

interface Drag {
  card: string;
  start: { x: number; y: number };
  dx: number;
  dy: number;
  scroll0: number;
  scroll: number;
  target: { column: string; index: number } | null;
}

function glide() {
  try {
    LayoutAnimation.configureNext(LayoutAnimation.create(140, 'easeInEaseOut', 'opacity'));
  } catch {
  }
}

export function KanbanView({ surface, onEvent, onAsk, full }: KindProps<'kanban'>) {
  useTheme();
  const t = useT();
  const base = useMemo(() => normalBoard(surface.spec), [surface.spec]);
  const edits = useEdits(boardKind, base, surface, onEvent);
  const working = edits.working;
  const columns = useMemo(() => columnsOf(working), [working]);
  const cards = useMemo(() => cardsOf(working), [working]);
  const editable = edits.editable;
  const [drag, setDragState] = useState<Drag | null>(null);
  const held = useRef<Drag | null>(null);
  const setDrag = (next: Drag | null) => {
    held.current = next;
    setDragState(next);
  };
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollX = useRef(0);
  const viewport = useRef(0);
  const auto = useRef<{ timer: ReturnType<typeof setInterval> | null; step: number }>({ timer: null, step: 0 });
  /** One edit into the working board; one that starts a card goes to the agent at once. */
  const commit = (change: BoardChange | null) => {
    if (!change) return;
    glide();
    edits.editAndSend([change], startsCards);
  };

  const shown = useMemo(() => {
    if (!drag?.target) return cards;
    return cardsOf(applyOrder(working, drag.target.column, dropped(working, drag.card, drag.target.column, drag.target.index)));
  }, [cards, working, drag]);
  const geometry = layout(columns, shown);

  const targetOf = (d: Drag): Drag['target'] => {
    const card = cards.find((c) => c.id === d.card);
    if (!card || !columns.length) return null;
    const base = layout(columns, cards, d.card);
    const cx = d.start.x + d.dx + (d.scroll - d.scroll0) + CARD_W / 2;
    const cy = d.start.y + d.dy + cardHeight(card) / 2;
    let best = 0;
    base.columns.forEach((c, i) => {
      if (Math.abs(cx - (c.x + COL_W / 2)) < Math.abs(cx - (base.columns[best].x + COL_W / 2))) best = i;
    });
    const column = columns[best].id;
    const slots = idsOf(working, column)
      .filter((id) => id !== d.card)
      .flatMap((id) => {
        const p = base.cards.get(id);
        return p ? [[p.y, p.h] as const] : [];
      });
    return { column, index: dropIndex(cy, slots) };
  };

  const stopAuto = () => {
    if (auto.current.timer) clearInterval(auto.current.timer);
    auto.current = { timer: null, step: 0 };
  };

  /** Near the board's edge the held card scrolls it, so a far column is reachable on a phone. */
  const autoScroll = (d: Drag) => {
    const width = viewport.current;
    if (width <= 0) return;
    const left = d.start.x + d.dx - d.scroll0;
    const step = left + CARD_W > width - EDGE ? 8 : left < EDGE ? -8 : 0;
    if (step === auto.current.step) return;
    stopAuto();
    if (!step) return;
    auto.current = {
      step,
      timer: setInterval(() => {
        const max = Math.max(0, geometry.width - width);
        const x = Math.max(0, Math.min(max, scrollX.current + step));
        if (x === scrollX.current) return;
        scrollX.current = x;
        scroller.current?.scrollTo({ x, animated: false });
        const now = held.current;
        if (!now) return;
        const moved = { ...now, scroll: x };
        setDrag({ ...moved, target: targetOf(moved) });
      }, 16),
    };
  };

  const startDrag = (card: KanbanCard) => {
    const at = layout(columns, cards).cards.get(card.id);
    if (!at) return;
    setSelected(null);
    setAdding(null);
    setDrag({ card: card.id, start: { x: at.x, y: at.y }, dx: 0, dy: 0, scroll0: scrollX.current, scroll: scrollX.current, target: null });
  };

  const moveDrag = (info: DragInfo) => {
    const now = held.current;
    if (!now) return;
    const moved = { ...now, dx: info.dx, dy: info.dy };
    const target = Math.hypot(info.dx, info.dy) >= TOUCH_SLOP / 2 || now.target ? targetOf(moved) : null;
    if (target?.column !== now.target?.column || target?.index !== now.target?.index) glide();
    const next = { ...moved, target };
    setDrag(next);
    autoScroll(next);
  };

  const endDrag = (info: DragInfo) => {
    stopAuto();
    const now = held.current ? { ...held.current, dx: info.dx, dy: info.dy } : null;
    setDrag(null);
    if (!now) return;
    const still = Math.hypot(info.dx, info.dy) < TOUCH_SLOP && now.scroll === now.scroll0;
    const target = targetOf(now);
    if (!target) return;
    const order = dropped(working, now.card, target.column, target.index);
    const same = idsOf(working, target.column).join('\u0000') === order.join('\u0000');
    if (same) {
      if (still) setSelected(now.card);
      return;
    }
    commit({ op: 'order', column: target.column, cards: order });
  };

  const cancelDrag = () => {
    stopAuto();
    setDrag(null);
  };

  const addCard = () => {
    if (!adding) return;
    const change = addCardChange(working, adding, draft);
    if (!change) return;
    setDraft('');
    setAdding(null);
    commit(change);
  };

  const card = selected ? cards.find((c) => c.id === selected) : undefined;
  const ordered = drag ? [...shown.filter((c) => c.id !== drag.card), ...shown.filter((c) => c.id === drag.card)] : shown;

  const content = (
    <View style={[styles.wrap, full && styles.full]}>
      <GestureScrollView
        ref={scroller}
        testID="kanban-scroll"
        horizontal
        scrollEnabled={!drag}
        scrollEventThrottle={16}
        onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => (scrollX.current = e.nativeEvent.contentOffset.x)}
        onLayout={(e: LayoutChangeEvent) => (viewport.current = e.nativeEvent.layout.width)}
        accessibilityLabel={t('genui.panel.title.kanban')}
      >
        <View testID="kanban-board" style={{ width: geometry.width, height: geometry.height }}>
          {columns.map((column, ci) => {
            const count = shown.filter((c) => c.column === column.id).length;
            const over = overLimit(column, count);
            const x = geometry.columns[ci]?.x ?? 0;
            return (
              <View key={column.id} style={[styles.column, { left: x, top: PAD, height: geometry.height - PAD * 2 }, over && styles.columnOver]}>
                <View style={styles.head} accessible accessibilityLabel={countLabel(column, count)}>
                  <Text style={styles.columnTitle} numberOfLines={1}>
                    {column.label}
                  </Text>
                  {column.starts ? (
                    <View testID={`kanban-starts-${column.id}`} accessible accessibilityLabel={t(k('genui.kanban.starts_tip'))}>
                      <Ico name="bot" color={colors.accent} size={13} />
                    </View>
                  ) : null}
                  <Chip text={countText(column, count)} tint={over ? colors.warning : colors.muted} />
                </View>
                <View style={styles.spacer} />
                {editable && adding === column.id ? (
                  <View style={styles.addField}>
                    <TextInput
                      testID="kanban-add-input"
                      autoFocus
                      value={draft}
                      onChangeText={setDraft}
                      onSubmitEditing={addCard}
                      onBlur={() => setAdding(null)}
                      blurOnSubmit={false}
                      returnKeyType="done"
                      placeholder={t(k('genui.kanban.card_title_placeholder'))}
                      placeholderTextColor={colors.faint}
                      style={styles.addInput}
                    />
                  </View>
                ) : editable ? (
                  <Pressable
                    testID={`kanban-add-${column.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={t(k('genui.kanban.add_card_to'), column.label)}
                    onPress={() => {
                      setDraft('');
                      setAdding(column.id);
                    }}
                    style={styles.add}
                  >
                    {({ pressed }) => (
                      <>
                        <Ico name="plus" color={pressed ? colors.muted : colors.faint} size={12} />
                        <Text style={[styles.addText, pressed && { color: colors.muted }]}>{t(k('genui.kanban.add_card'))}</Text>
                      </>
                    )}
                  </Pressable>
                ) : null}
              </View>
            );
          })}
          {ordered.map((c) => {
            const lifted = drag?.card === c.id ? drag : null;
            const at = geometry.cards.get(c.id);
            const left = lifted ? lifted.start.x + lifted.dx + (lifted.scroll - lifted.scroll0) : (at?.x ?? 0);
            const top = lifted ? lifted.start.y + lifted.dy : (at?.y ?? 0);
            return (
              <BoardCard
                key={c.id}
                card={c}
                left={left}
                top={top}
                lifted={!!lifted}
                selected={selected === c.id}
                editable={editable}
                moves={editable ? columns.filter((col) => col.id !== c.column) : []}
                onOpen={() => setSelected(c.id)}
                onMove={(column) => commit(moveChange(working, c.id, column))}
                onDragStart={() => startDrag(c)}
                onDragMove={moveDrag}
                onDragEnd={endDrag}
                onDragCancel={cancelDrag}
              />
            );
          })}
        </View>
      </GestureScrollView>
      <ChangesBar edits={edits as Edits<unknown, unknown>} unit="genui.panel.changes" send="genui.panel.send" discard="genui.panel.discard" />
      {card ? (
        <CardDetails
          card={card}
          columns={columns}
          cards={cards}
          editable={editable}
          onClose={() => setSelected(null)}
          onAsk={onAsk ? () => onAsk({ type: 'card', id: card.id, title: str(card.title) }) : undefined}
          onSave={(fields) => commit(updateCardChange(working, card.id, fields))}
          onDelete={() => {
            setSelected(null);
            commit({ op: 'remove_card', card: card.id });
          }}
          onMove={(column) => {
            setSelected(null);
            commit(moveChange(working, card.id, column));
          }}
        />
      ) : null}
    </View>
  );
  // Full screen is its own window: its sheets are drawn in it.
  return full ? <SheetHost>{content}</SheetHost> : content;
}

interface BoardCardProps {
  card: KanbanCard;
  left: number;
  top: number;
  lifted: boolean;
  selected: boolean;
  editable: boolean;
  moves: Column[];
  onOpen(): void;
  onMove(column: string): void;
  onDragStart(): void;
  onDragMove(info: DragInfo): void;
  onDragEnd(info: DragInfo): void;
  onDragCancel(): void;
}

function BoardCard({ card, left, top, lifted, selected, editable, moves, onOpen, onMove, onDragStart, onDragMove, onDragEnd, onDragCancel }: BoardCardProps) {
  useTheme();
  const t = useT();
  // A tap opens it; a long press lifts it (they race: a drag is never a tap).
  const { gesture } = useTapDrag({
    testID: `kanban-card-${card.id}`,
    draggable: editable,
    onTap: onOpen,
    onStart: onDragStart,
    onMove: onDragMove,
    onEnd: onDragEnd,
    onCancel: onDragCancel,
  });
  const tags = arr(card.tags).map(str);
  const agent = cardAgent(card);
  const actions = [{ name: 'activate' }, ...moves.map((c) => ({ name: `move:${c.id}`, label: t('native.genui.move_to', { column: c.label }) }))];
  const onAction = (e: AccessibilityActionEvent) => {
    const name = e.nativeEvent.actionName;
    if (name === 'activate') onOpen();
    else if (name.startsWith('move:')) onMove(name.slice(5));
  };
  return (
    <GestureDetector gesture={gesture}>
    <View
      testID={`kanban-card-${card.id}`}
      accessible
      accessibilityRole="button"
      accessibilityLabel={str(card.title)}
      accessibilityHint={editable ? t(k('genui.kanban.card_hint')) : undefined}
      accessibilityActions={actions}
      onAccessibilityAction={onAction}
      style={[
        styles.card,
        { left, top, height: cardHeight(card) },
        (selected || lifted) && styles.cardOn,
        lifted && styles.cardLifted,
      ]}
    >
      {lifted ? <View testID="kanban-lifted" pointerEvents="none" style={StyleSheet.absoluteFill} /> : null}
      <Text style={styles.cardTitle} numberOfLines={1}>
        {str(card.title)}
      </Text>
      {card.description ? (
        <Text style={styles.cardDesc} numberOfLines={1}>
          {str(card.description)}
        </Text>
      ) : null}
      {tags.length || card.assignee || card.ref ? (
        <View style={styles.meta}>
          {tags.slice(0, 3).map((tag) => (
            <Chip key={tag} text={tag} tint={tagTone(tag)} />
          ))}
          {tags.length > 3 ? <Text style={styles.more}>{`+${tags.length - 3}`}</Text> : null}
          <View style={styles.spacer} />
          {card.assignee ? (
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials(str(card.assignee))}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {agent ? <AgentRow id={card.id} agent={agent} /> : null}
    </View>
    </GestureDetector>
  );
}

function AgentRow({ id, agent }: { id: string; agent: NonNullable<ReturnType<typeof cardAgent>> }) {
  useTheme();
  const t = useT();
  const tint = agent.dispatched ? colors.info : colors.faint;
  return (
    <View testID={`kanban-agent-${id}`} style={styles.agent}>
      <Ico name="bot" color={tint} size={12} />
      <Text style={styles.agentName} numberOfLines={1}>
        {agent.name ?? t(k('genui.kanban.subagent'))}
      </Text>
      <Text style={[styles.agentText, { color: tint }]} numberOfLines={1}>
        {t(k(agent.dispatched ? 'genui.kanban.dispatched' : 'genui.kanban.not_started'))}
      </Text>
    </View>
  );
}

interface DetailsProps {
  card: KanbanCard;
  columns: Column[];
  cards: KanbanCard[];
  editable: boolean;
  onClose(): void;
  onAsk?: () => void;
  onSave(fields: CardFields): void;
  onDelete(): void;
  onMove(column: string): void;
}

function CardDetails({ card, columns, cards, editable, onClose, onAsk, onSave, onDelete, onMove }: DetailsProps) {
  useTheme();
  const t = useT();
  const [mode, setMode] = useState<'details' | 'edit' | 'move'>('details');
  const [fields, setFields] = useState<CardFields>(() => cardFields(card));
  const column = columns.find((c) => c.id === card.column);
  const tags = arr(card.tags).map(str);
  const agent = cardAgent(card);
  const count = (id: string) => cards.filter((c) => c.column === id).length;
  const set = (key: keyof CardFields) => (text: string) => setFields((f) => ({ ...f, [key]: text }));

  let body;
  if (mode === 'edit') {
    const input = (key: keyof CardFields, placeholder: string) => (
      <TextInput
        testID={`kanban-field-${key}`}
        value={fields[key]}
        onChangeText={set(key)}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        accessibilityLabel={placeholder}
        style={styles.input}
      />
    );
    body = (
      <>
        <Text style={styles.section}>{t(k('genui.kanban.edit_card'))}</Text>
        {input('title', t(k('genui.kanban.field.title')))}
        {input('description', t(k('genui.kanban.field.description')))}
        {input('tags', t(k('genui.kanban.field.tags')))}
        {input('assignee', t(k('genui.kanban.field.assignee')))}
        <View style={styles.actions}>
          <View style={styles.spacer} />
          <Action testID="kanban-card-cancel" icon={<Glyph name="x" color={colors.fg} size={13} />} label={t('genui.kanban.cancel')} onPress={() => setMode('details')} />
          <Action
            testID="kanban-card-save"
            primary
            label={t(k('genui.kanban.save'))}
            onPress={() => {
              onSave(fields);
              setMode('details');
            }}
          />
        </View>
      </>
    );
  } else if (mode === 'move') {
    body = (
      <>
        <Text style={styles.section}>{t('native.genui.move_title', { title: str(card.title) })}</Text>
        {columns
          .filter((c) => c.id !== card.column)
          .map((c) => {
            const atLimit = c.limit != null && count(c.id) >= c.limit;
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={t('native.genui.move_to', { column: c.label })}
                onPress={() => onMove(c.id)}
                style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
              >
                <Text style={styles.choiceText}>{c.label}</Text>
                <Text style={[styles.count, atLimit && styles.countOver]}>
                  {atLimit ? `${countText(c, count(c.id))} · ${t('native.genui.at_limit')}` : countText(c, count(c.id))}
                </Text>
              </Pressable>
            );
          })}
      </>
    );
  } else {
    body = (
      <>
        <View style={styles.chips}>
          <Chip text={column?.label ?? card.column} tint={colors.info} />
          {tags.map((tag) => (
            <Chip key={tag} text={tag} tint={tagTone(tag)} />
          ))}
          {card.assignee ? <Chip text={`@${str(card.assignee)}`} tint={colors.champagne} /> : null}
        </View>
        {card.description ? <Text style={styles.description}>{str(card.description)}</Text> : null}
        {agent ? <AgentRow id={`details-${card.id}`} agent={agent} /> : null}
        <Text style={styles.id}>{card.id}</Text>
        <View style={styles.actions}>
          {editable ? (
            <Action
              testID="kanban-card-edit"
              icon={<Glyph name="pencil" color={colors.fg} size={13} />}
              label={t(k('genui.kanban.edit'))}
              onPress={() => {
                setFields(cardFields(card));
                setMode('edit');
              }}
            />
          ) : null}
          {onAsk ? <Ask testID="kanban-card-ask" variant="action" label={t('genui.kanban.ask_card')} text={t('genui.kanban.ask_card')} onPress={onAsk} /> : null}
          {editable ? <Action testID="kanban-card-delete" icon={<MiniIcon name="trash" color={colors.fg} size={13} />} label={t(k('genui.kanban.delete'))} onPress={onDelete} /> : null}
          {editable && columns.length > 1 ? (
            <Action
              testID="kanban-card-move"
              label={t('native.genui.move_to_ellipsis')}
              accessibilityLabel={t('native.genui.move_card', { title: str(card.title) })}
              onPress={() => setMode('move')}
            />
          ) : null}
        </View>
      </>
    );
  }
  return (
    <BottomSheet title={str(card.title)} onClose={onClose}>
      <View testID="kanban-details" style={styles.details}>
        {body}
      </View>
    </BottomSheet>
  );
}

function Action({
  testID,
  icon,
  label,
  accessibilityLabel,
  primary,
  onPress,
}: {
  testID: string;
  icon?: ReactNode;
  label: string;
  accessibilityLabel?: string;
  primary?: boolean;
  onPress(): void;
}) {
  useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.action, primary && styles.primary, pressed && (primary ? styles.primaryPressed : styles.pressed)]}
    >
      {icon}
      <Text style={[styles.actionText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { gap: space.gap },
    full: { flex: 1, padding: space.gap },
    spacer: { flex: 1 },
    column: {
      position: 'absolute',
      width: COL_W,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.well,
    },
    columnOver: { borderColor: alpha(colors.warning, 0.5) },
    head: { height: HEAD_H, flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingHorizontal: space.inset },
    columnTitle: { flex: 1, color: colors.fg, fontSize: type.tab, fontWeight: '600' },
    add: { height: ADD_H, flexDirection: 'row', alignItems: 'center', gap: space.gutter, paddingHorizontal: space.inset },
    addText: { color: colors.faint, fontSize: 12 },
    addField: { ...field(), minHeight: 28, height: 28, marginHorizontal: 8, marginBottom: 2, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: colors.surface },
    addInput: { color: colors.fg, fontSize: 12, padding: 0 },
    card: {
      position: 'absolute',
      width: CARD_W,
      padding: CARD_PAD,
      gap: 4,
      borderRadius: radius.row,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      overflow: 'hidden',
    },
    cardOn: { borderColor: alpha(colors.accent, 0.7) },
    cardLifted: {
      zIndex: 10,
      backgroundColor: colors.raised,
      shadowColor: '#000000',
      shadowOpacity: 0.3,
      shadowOffset: { width: 0, height: 8 },
      shadowRadius: 12,
      elevation: 10,
    },
    cardTitle: { color: colors.fg, fontSize: type.tab, fontWeight: '500', lineHeight: 18 },
    cardDesc: { color: colors.muted, fontSize: 11.5, lineHeight: 16 },
    meta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2, minWidth: 0 },
    more: { color: colors.faint, fontSize: 10.5 },
    avatar: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(colors.champagne, 0.18) },
    avatarText: { color: colors.champagne, fontSize: 9.5, fontWeight: '600' },
    agent: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 },
    agentName: { flexShrink: 0, color: colors.muted, fontSize: 11 },
    agentText: { flexShrink: 1, fontSize: 11 },
    details: { gap: space.gap },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    description: { color: colors.muted, fontSize: 12, lineHeight: 18 },
    id: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 10.5 },
    section: { color: colors.muted, fontSize: type.meta, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
    input: { ...field(), color: colors.fg, fontSize: type.tab, paddingVertical: 6 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gutter, marginTop: 2 },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.gutter,
      minHeight: 32,
      paddingHorizontal: 10,
      borderRadius: radius.row,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    actionText: { color: colors.fg, fontSize: type.tab, fontWeight: '500' },
    primary: { backgroundColor: colors.accent, borderColor: colors.accent },
    primaryPressed: { opacity: 0.85 },
    primaryText: { color: colors.onAccent },
    pressed: { backgroundColor: colors.hover },
    choice: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 48, paddingHorizontal: space.inset, borderRadius: radius.row },
    choiceText: { color: colors.fg, fontSize: type.body },
    count: { color: colors.muted, fontSize: type.tab },
    countOver: { color: colors.warning, fontWeight: '700' },
  }),
);
