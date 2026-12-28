import { useEffect, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../i18n';
import { colors, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { Appear } from '../ui/motion';
import type { CenterSession, CenterSessionState } from './rules';
import type { Note, SessionRef, Talk, Told } from './talk';
import { oneLine } from './text';
import { countWords } from './words';

const SENT_MS = 8000;
const LAST_LETTERS = 160;

const sentence = (text: string): string => (/[.!?…]”?$/.test(text) ? text : `${text}.`);

export interface FieldProps {
  talk: Talk;
  draft: string;
  title: string | null;
  target: string;
  answers: boolean;
  aboutSubagent: boolean;
  sending: boolean;
  onTarget(): void;
  onSend(): void;
}

export function Field({ talk, draft, title, target, answers, aboutSubagent, sending, onTarget, onSend }: FieldProps) {
  useTheme();
  const t = useT();
  const text = useSyncExternalStore(talk.subscribe, () => talk.text(draft));
  useEffect(() => talk.receives(draft), [talk, draft]);
  const hint = title === null ? t('command_center.placeholder') : t(aboutSubagent ? 'command_center.hint.subagent' : answers ? 'command_center.hint.answer' : 'command_center.hint.write', title);
  return (
    <View style={styles.box}>
      <TextInput
        testID="center-field"
        value={text}
        onChangeText={(next) => talk.write(draft, next)}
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
        <Button kind="primary" label={t(answers ? 'command_center.answer' : 'command_center.send')} disabled={sending || !text.trim()} onPress={onSend} />
      </View>
    </View>
  );
}

export interface TalkLineProps {
  note: Note | null;
  sending: boolean;
  counts?: readonly [CenterSessionState, number][];
  asking: readonly CenterSession[];
  onOpen(session: SessionRef): void;
  onUndo(sessionKey: string): void;
  onOver(): void;
}

export function TalkLine({ note, sending, counts = [], asking, onOpen, onUndo, onOver }: TalkLineProps) {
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
    const said = note?.text ?? t('native.center.sending');
    const says = waits ? `${sentence(said)} ${t('command_center.still_waits')}` : said;
    return (
      <Appear key={note?.text ?? 'sending'}>
        <View testID="center-note" style={styles.note}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.noteText, sent && { color: colors.success }, note?.kind === 'refused' && { color: colors.warning }]}>
            {says}
          </Text>
          {undo ? <Button small kind="ghost" label={t('command_center.undo')} onPress={() => onUndo(undo)} /> : null}
          {open ? <Button small kind="ghost" label={t('command_center.open')} onPress={() => onOpen(open)} /> : null}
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

export function LastLine({ last }: { last: Told }) {
  useTheme();
  const t = useT();
  return (
    <Text testID="center-last" style={styles.last} numberOfLines={1}>
      <Text style={styles.count}>{`${t('native.center.you')} → ${last.to}`}</Text>
      {`  ${oneLine(last.text, LAST_LETTERS)}`}
    </Text>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    box: { padding: space.gap, gap: space.gap, borderRadius: radius.card, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
    input: { minHeight: touch, maxHeight: 160, paddingHorizontal: space.gap, paddingVertical: space.gutter, color: colors.fg, fontSize: type.body, textAlignVertical: 'top' },
    going: { color: colors.muted },
    foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.gap },
    target: { flexShrink: 1, minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.inset, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border },
    targetText: { flexShrink: 1, color: colors.fg, fontSize: type.tab, fontWeight: '500' },
    pressed: { backgroundColor: colors.surfaceHover },
    note: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gutter, minHeight: 32 },
    noteText: { flexShrink: 1, color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.45 },
    counts: { color: colors.muted, fontSize: type.body, lineHeight: type.body * 1.55, minHeight: 32, paddingVertical: 5 },
    last: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.9 },
    count: { color: colors.fg, fontWeight: '600' },
  }),
);
