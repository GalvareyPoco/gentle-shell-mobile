import { useEffect, useRef, useSyncExternalStore, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { useT } from '../i18n';
import { colors, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { Appear } from '../ui/motion';
import { useExtras, type Showing } from './extras';
import type { CenterSession, CenterSessionState } from './rules';
import type { Note, SessionRef, Talk } from './talk';
import { countWords } from './words';

const SENT_MS = 8000;
const NOTE_LINES = 2;
const noteLine = () => type.tab * 1.45;

const sentence = (text: string): string => (/[.!?…]”?$/.test(text) ? text : `${text}.`);

export interface FieldProps extends Showing {
  talk: Talk;
  draft: string;
  title: string | null;
  target: string;
  answers: boolean;
  aboutSubagent: boolean;
  sending: boolean;
  unseenBy: string | null;
  onTarget(): void;
  onSend(): void;
}

export function Field({ talk, draft, title, target, answers, aboutSubagent, sending, unseenBy, onTarget, onSend, ...showing }: FieldProps) {
  useTheme();
  const t = useT();
  const text = useSyncExternalStore(talk.subscribe, () => talk.text(draft));
  useEffect(() => talk.receives(draft), [talk, draft]);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const { above, attach, mic, holds, waits, onSelect } = useExtras({ talk, draft, sending, unseenBy, input, ...showing });
  const hint = title === null ? t('command_center.placeholder') : t(aboutSubagent ? 'command_center.hint.subagent' : answers ? 'command_center.hint.answer' : 'command_center.hint.write', title);
  return (
    <View style={styles.box}>
      {above}
      <TextInput
        ref={input}
        testID="center-field"
        value={text}
        onChangeText={(next) => talk.write(draft, next)}
        onSelectionChange={(event) => onSelect(event.nativeEvent.selection)}
        editable={!sending}
        multiline
        placeholder={hint}
        accessibilityLabel={title === null ? t('command_center.question') : hint}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
        style={[styles.input, sending && styles.going]}
      />
      <View style={styles.foot}>
        <Pressable
          testID="center-target"
          accessibilityRole="button"
          accessibilityLabel={target}
          accessibilityHint={t('command_center.target')}
          onPress={onTarget}
          style={({ pressed }) => [styles.target, pressed && styles.pressed]}
        >
          <Text style={styles.targetText} numberOfLines={1}>
            {target}
          </Text>
          <Ico name="chevron-down" color={colors.muted} size={12} />
        </Pressable>
        <View style={styles.tools}>
          {attach}
          {mic}
          <Button kind="primary" label={t(answers ? 'command_center.answer' : 'command_center.send')} disabled={sending || waits || !(text.trim() || holds)} onPress={onSend} />
        </View>
      </View>
    </View>
  );
}

export interface TalkLineProps {
  note: Note | null;
  sending: boolean;
  counts?: readonly [CenterSessionState, number][];
  asking: readonly CenterSession[];
  here?: CenterSession;
  onOpen(session: SessionRef): void;
  onUndo(sessionKey: string): void;
  onOver(): void;
}

export function TalkPlace(props: TalkLineProps) {
  const { fontScale } = useWindowDimensions();
  return (
    <ScrollView testID="center-note-place" keyboardShouldPersistTaps="handled" style={[styles.place, { height: Math.max(32, Math.ceil(NOTE_LINES * noteLine() * fontScale)) }]}>
      <TalkLine {...props} inPlace />
    </ScrollView>
  );
}

export function TalkLine({ note, sending, counts = [], asking, here, inPlace = false, onOpen, onUndo, onOver }: TalkLineProps & { inPlace?: boolean }) {
  useTheme();
  const t = useT();
  const sent = note?.kind === 'sent';
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(onOver, SENT_MS);
    return () => clearTimeout(timer);
  }, [sent, note, onOver]);
  if (note || sending) {
    const open = note?.open;
    const undo = note?.undo;
    const waits = sent && !!open && asking.some((s) => s.machineId === open.machineId && s.sessionId === open.sessionId);
    const elsewhere = !!open && !(here?.machineId === open.machineId && here.sessionId === open.sessionId);
    const said = note?.text ?? t('native.center.sending');
    const says = waits ? `${sentence(said)} ${t('command_center.still_waits')}` : said;
    return (
      <Appear key={note?.text ?? 'sending'}>
        <View testID="center-note" style={[styles.note, inPlace && styles.inPlace]}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.noteText, sent && { color: colors.success }, note?.kind === 'refused' && { color: colors.warning }]}>
            {says}
          </Text>
          {undo ? <Button small kind="ghost" label={t('command_center.undo')} onPress={() => onUndo(undo)} /> : null}
          {open && elsewhere ? <Button small kind="ghost" label={t('command_center.open')} onPress={() => onOpen(open)} /> : null}
        </View>
      </Appear>
    );
  }
  if (!counts.length) return null;
  return (
    <Text testID="center-totals" style={styles.counts}>
      {counts.map(([state, count], i) => (
        <Text key={state}>
          {i > 0 ? ' · ' : ''}
          <Text style={styles.count}>{count}</Text>
          {countWords(t, state, count).slice(String(count).length)}
        </Text>
      ))}
    </Text>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    box: { padding: space.gap, gap: space.gap, borderRadius: radius.card, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
    input: { minHeight: touch, maxHeight: 160, paddingHorizontal: space.gap, paddingVertical: space.gutter, color: colors.fg, fontSize: type.body, textAlignVertical: 'top' },
    going: { color: colors.muted },
    foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.gap },
    tools: { flexShrink: 0, flexDirection: 'row', alignItems: 'center' },
    target: { flexShrink: 1, minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.inset, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border },
    targetText: { flexShrink: 1, color: colors.fg, fontSize: type.tab, fontWeight: '500' },
    pressed: { backgroundColor: colors.surfaceHover },
    note: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gutter, minHeight: 32 },
    place: { flexGrow: 0, flexShrink: 0 },
    inPlace: { flexWrap: 'nowrap' },
    noteText: { flexShrink: 1, color: colors.muted, fontSize: type.tab, lineHeight: noteLine() },
    counts: { color: colors.muted, fontSize: type.body, lineHeight: type.body * 1.55, minHeight: 32, paddingVertical: 5 },
    count: { color: colors.fg, fontWeight: '600' },
  }),
);
