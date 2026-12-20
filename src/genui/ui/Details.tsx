import { createContext, type ReactNode, useCallback, useContext, useMemo, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { type PluralKey, type TextKey, useT } from '../../i18n';
import { alpha, colors, island, mix, radius, space, type } from '../../theme';
import { Glyph, type GlyphName } from '../../theme/Glyph';
import { themed, useTheme } from '../../theme/store';
import { type OnEvent, withNote } from '../events';
import { editEvent, type Editable } from '../model/diagram';
import type { GenUiSurface } from '../types';
import { ErrorText, GenIcon, ManagedSend, useSend } from './parts';

export const tk = (key: string) => key as TextKey;
export const pk = (key: string) => key as PluralKey;

export function Badge({ tone, icon, size = 26 }: { tone: string; icon: string; size?: number }) {
  useTheme();
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: tone }]}>
      <GenIcon name={icon} tint={colors.popover} size={Math.round(size * 0.58)} />
    </View>
  );
}

export function Action({ icon, label, onPress, testID, disabled }: { icon: GlyphName | 'plus'; label: string; onPress: () => void; testID?: string; disabled?: boolean }) {
  useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.disabled]}
    >
      {icon === 'plus' ? <Text style={styles.actionPlus}>+</Text> : <Glyph name={icon} color={colors.muted} size={13} />}
      <Text style={styles.actionText} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Pills({ options, value, onPick, testID, disabled }: { options: readonly { value: string; label: string }[]; value: string; onPick: (value: string) => void; testID?: string; disabled?: boolean }) {
  useTheme();
  return (
    <View style={styles.pills} testID={testID}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={testID ? `${testID}-${o.value}` : undefined}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on, disabled: !!disabled }}
            disabled={disabled}
            onPress={() => onPick(o.value)}
            hitSlop={4}
            style={({ pressed }) => [styles.pill, on && styles.pillOn, pressed && styles.pressed]}
          >
            <Text style={[styles.pillText, on && styles.pillTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ name, children }: { name: string; children: ReactNode }) {
  useTheme();
  return (
    <View style={styles.field}>
      <Text style={styles.fieldName}>{name}</Text>
      <View style={styles.fieldBody}>{children}</View>
    </View>
  );
}

export function TextField({
  value,
  onCommit,
  placeholder,
  testID,
  label,
  autoFocus,
}: {
  value: string;
  onCommit: (text: string) => void;
  placeholder?: string;
  testID?: string;
  label: string;
  autoFocus?: boolean;
}) {
  useTheme();
  const [text, setText] = useState(value);
  const [committed, setCommitted] = useState(false);
  const commit = () => {
    if (committed) return;
    setCommitted(true);
    onCommit(text.trim());
  };
  return (
    <TextInput
      testID={testID}
      accessibilityLabel={label}
      value={text}
      onChangeText={(t) => {
        setText(t);
        setCommitted(false);
      }}
      onSubmitEditing={commit}
      onBlur={commit}
      placeholder={placeholder}
      placeholderTextColor={colors.faint}
      autoFocus={autoFocus}
      returnKeyType="done"
      selectTextOnFocus={autoFocus}
      style={styles.input}
    />
  );
}

export function DetailsPanel({
  icon,
  tone,
  title,
  children,
  actions,
  onClose,
  floating,
  testID = 'genui-details',
}: {
  icon: string;
  tone: string;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  floating?: boolean;
  testID?: string;
}) {
  useTheme();
  const t = useT();
  const { width } = useWindowDimensions();
  const wide = width >= 700;
  return (
    <View testID={testID} style={[styles.panel, floating && (wide ? styles.floatWide : styles.floatNarrow)]}>
      <View style={styles.head}>
        <Badge tone={tone} icon={icon} size={22} />
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        <Pressable testID={`${testID}-close`} accessibilityRole="button" accessibilityLabel={t(tk('genui.details.close'))} onPress={onClose} hitSlop={10} style={styles.close}>
          <Glyph name="x" color={colors.muted} size={14} />
        </Pressable>
      </View>
      {children}
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

export function Note({ children, tone, mono }: { children: ReactNode; tone?: string; mono?: boolean }) {
  useTheme();
  return <Text style={[styles.note, tone ? { color: tone } : null, mono && styles.mono]}>{children}</Text>;
}

/** A surface's unsent edits, shared by its card and its full-screen view (both draw the same surface). */
interface DraftState {
  working?: unknown;
  refused: string;
  sent: boolean;
  note: string | null;
}

export interface DraftStore {
  get(): DraftState;
  set(next: Partial<DraftState>): void;
  subscribe(listener: () => void): () => void;
}

export function createDraft(): DraftStore {
  let state: DraftState = { refused: '', sent: false, note: null };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      state = { ...state, ...next };
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const DraftContext = createContext<DraftStore | null>(null);

export interface Edits<S, C> {
  working: S;
  pending: number;
  edit: (...changes: C[]) => boolean;
  editAndSend: (changes: C[], when?: (base: S, next: S) => boolean) => boolean;
  discard: () => void;
  send: () => void;
  editable: boolean;
  refused: string;
  note: string | null;
  setNote: (text: string) => void;
  waiting: boolean;
  sent: boolean;
  error: string;
}

export function useEdits<S, C>(
  kind: Editable<S, C>,
  base: S,
  surface: Pick<GenUiSurface, 'id' | 'version' | 'kind' | 'closed'>,
  onEvent: OnEvent | undefined,
): Edits<S, C> {
  const shared = useContext(DraftContext);
  const managed = useContext(ManagedSend);
  const [own] = useState(createDraft);
  const draft = shared ?? own;
  const state = useSyncExternalStore(draft.subscribe, draft.get, draft.get);
  const working = (state.working as S | undefined) ?? base;
  const refused = state.refused;
  const note = state.note;
  const setNote = useCallback((text: string) => draft.set({ note: text }), [draft]);
  const setRefused = useCallback((text: string) => draft.set({ refused: text }), [draft]);
  const { send: deliver, waiting: sending, sent: delivered, error, live } = useSend(onEvent);
  const waiting = sending || state.sent;
  const sent = delivered || state.sent;
  const pending = useMemo(() => kind.diff(base, working).length, [kind, base, working]);
  const editable = live && !surface.closed && !waiting;
  const applied = useCallback(
    (changes: C[]): S | null => {
      if (!editable) return null;
      let next = working;
      for (const change of changes) {
        const r = kind.apply(next, change);
        if (typeof r === 'string') {
          setRefused(r);
          return null;
        }
        next = r;
      }
      draft.set({ refused: '', working: next });
      return next;
    },
    [editable, kind, working, draft, setRefused],
  );
  const edit = useCallback((...changes: C[]) => applied(changes) !== null, [applied]);
  const discard = useCallback(() => {
    draft.set({ refused: '', working: undefined });
  }, [draft]);
  const deliverEdits = useCallback(
    (next: S) => {
      void deliver(withNote(editEvent(kind, surface, base, next), draft.get().note)).then((ok) => {
        if (ok) draft.set(managed ? { note: null } : { sent: true, note: null });
      });
    },
    [deliver, kind, surface, base, draft, managed],
  );
  const send = useCallback(() => {
    if (!pending || waiting) return;
    deliverEdits(working);
  }, [pending, waiting, deliverEdits, working]);
  const editAndSend = useCallback(
    (changes: C[], when?: (base: S, next: S) => boolean) => {
      const next = applied(changes);
      if (next === null) return false;
      if (kind.diff(base, next).length && (!when || when(base, next))) deliverEdits(next);
      return true;
    },
    [applied, kind, base, deliverEdits],
  );
  return { working, pending, edit, editAndSend, discard, send, editable, refused, note, setNote, waiting, sent, error };
}

export function ChangesBar({ edits, unit = 'genui.diagram.changes', send = 'genui.diagram.send', discard = 'genui.diagram.discard' }: { edits: Edits<unknown, unknown>; unit?: string; send?: string; discard?: string }) {
  useTheme();
  const t = useT();
  const { width } = useWindowDimensions();
  const wide = width >= 700;
  if (edits.refused)
    return (
      <View style={styles.bar} testID="genui-refused">
        <ErrorText text={edits.refused} />
      </View>
    );
  if (edits.pending > 0) {
    const retry = !!edits.error;
    const noteField =
      edits.note === null ? null : (
        <View testID="genui-note-row" style={[styles.noteRow, !wide && styles.noteRowAlone]}>
          <TextInput
            testID="genui-note"
            accessibilityLabel={t('genui.panel.add_note')}
            value={edits.note}
            onChangeText={edits.setNote}
            placeholder={t('genui.panel.note_placeholder')}
            placeholderTextColor={colors.faint}
            editable={!edits.waiting}
            autoFocus
            returnKeyType="done"
            style={styles.noteInput}
          />
        </View>
      );
    const addNote = (
      <Pressable
        testID="genui-add-note"
        accessibilityRole="button"
        accessibilityLabel={t('genui.panel.add_note')}
        disabled={edits.waiting}
        onPress={() => edits.setNote('')}
        hitSlop={6}
        style={styles.barMiddle}
      >
        <Text style={styles.addNote} numberOfLines={1}>
          {t('genui.panel.add_note')}
        </Text>
      </Pressable>
    );
    return (
      <View style={styles.bar} testID="genui-changes">
        <View style={[styles.count, { borderColor: alpha(colors.accent, 0.3), backgroundColor: mix(colors.accent, colors.surface, 0.12) }]}>
          <Text style={styles.countText}>{`${edits.pending} ${t.n(pk(unit), edits.pending)}`}</Text>
        </View>
        {retry ? (
          <View style={styles.barMiddle}>
            <ErrorText text={edits.error} />
          </View>
        ) : noteField === null ? (
          addNote
        ) : wide ? (
          noteField
        ) : (
          <View style={styles.barMiddle} />
        )}
        <Pressable
          testID="genui-discard"
          accessibilityRole="button"
          accessibilityLabel={t(tk(discard))}
          disabled={edits.waiting}
          onPress={edits.discard}
          style={({ pressed }) => [styles.secondary, pressed && styles.pressed, edits.waiting && styles.disabled]}
        >
          <Text style={styles.secondaryText}>{t(tk(discard))}</Text>
        </Pressable>
        <Pressable
          testID="genui-send"
          accessibilityRole="button"
          accessibilityLabel={retry ? t('genui.panel.retry') : t(tk(send))}
          disabled={edits.waiting}
          onPress={edits.send}
          style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed, edits.waiting && styles.disabled]}
        >
          <Text style={styles.primaryText}>{edits.waiting ? t(edits.sent ? 'native.genui.waiting' : 'native.genui.sending') : retry ? t('genui.panel.retry') : t(tk(send))}</Text>
        </Pressable>
        {!retry && !wide ? noteField : null}
      </View>
    );
  }
  if (edits.sent)
    return (
      <View style={styles.bar} testID="genui-sent">
        <Glyph name="check" color={colors.success} size={13} />
        <Text style={[styles.barText, { color: colors.success }]}>{t('genui.panel.sent')}</Text>
      </View>
    );
  return null;
}

export function AddButton({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
      <Text style={styles.addPlus}>+</Text>
      <Text style={styles.addText} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    badge: { alignItems: 'center', justifyContent: 'center' },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.gutter,
      minHeight: 32,
      paddingHorizontal: 10,
      borderRadius: radius.row,
      borderWidth: 1,
      borderColor: colors.edge,
      backgroundColor: colors.hover,
    },
    actionText: { color: colors.fg, fontSize: type.tab },
    actionPlus: { color: colors.muted, fontSize: type.body, fontWeight: '700' },
    pressed: { backgroundColor: colors.raised },
    disabled: { opacity: 0.5 },
    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    pill: { minHeight: 28, justifyContent: 'center', paddingHorizontal: 9, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.edge },
    pillOn: { borderColor: alpha(colors.accent, 0.6), backgroundColor: alpha(colors.accent, 0.14) },
    pillText: { color: colors.muted, fontSize: type.meta, fontFamily: type.monoFamily },
    pillTextOn: { color: colors.accent },
    field: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    fieldName: { width: 64, color: colors.faint, fontSize: type.meta },
    fieldBody: { flex: 1 },
    input: {
      minHeight: 36,
      paddingHorizontal: 10,
      borderRadius: radius.row,
      borderWidth: 1,
      borderColor: alpha(colors.accent, 0.6),
      backgroundColor: colors.input,
      color: colors.fg,
      fontSize: type.tab,
    },
    panel: { ...island(), gap: space.gap, padding: space.inset },
    floatWide: { position: 'absolute', top: space.gap, right: space.gap, width: 300, maxHeight: '80%' },
    floatNarrow: { position: 'absolute', left: space.gap, right: space.gap, bottom: 64, maxHeight: '55%' },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    title: { flex: 1, color: colors.fg, fontSize: type.body, fontWeight: '600' },
    close: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    note: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.4 },
    mono: { fontFamily: type.monoFamily },
    bar: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: 38, flexWrap: 'wrap' },
    barMiddle: { flex: 1, minWidth: 0 },
    addNote: { color: colors.faint, fontSize: type.tab },
    noteRow: { flex: 1, minWidth: 0, minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, borderRadius: radius.row, borderWidth: 1, borderColor: colors.edge, backgroundColor: colors.input },
    noteRowAlone: { flexBasis: '100%' },
    noteInput: { color: colors.fg, fontSize: type.tab, paddingVertical: 4 },
    barText: { fontSize: type.tab },
    count: { paddingHorizontal: 8, paddingVertical: 1, borderRadius: radius.pill, borderWidth: 1 },
    countText: { color: colors.accent, fontSize: type.meta },
    secondary: { minHeight: 32, justifyContent: 'center', paddingHorizontal: space.inset, borderRadius: radius.row, borderWidth: 1, borderColor: colors.edge, backgroundColor: colors.hover },
    secondaryText: { color: colors.fg, fontSize: type.tab, fontWeight: '600' },
    primary: { minHeight: 32, justifyContent: 'center', paddingHorizontal: space.inset, borderRadius: radius.row, backgroundColor: colors.accent },
    primaryPressed: { backgroundColor: colors.accentActive },
    primaryText: { color: colors.onAccent, fontSize: type.tab, fontWeight: '700' },
    add: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: 10, borderRadius: radius.row, borderWidth: 1, borderColor: colors.edge, backgroundColor: colors.surface },
    addPlus: { color: colors.accent, fontSize: type.title, fontWeight: '700' },
    addText: { color: colors.fg, fontSize: type.tab },
  }),
);
