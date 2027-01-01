import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../i18n';
import { takePendingAnswerFor } from '../../notifications/answers';
import { askKindOf, setOpenAsk } from '../../notifications/live/asks';
import type { TapAnswer } from '../../notifications/notifier';
import { tabKey } from '../../state/tabs';
import { colors, radius, touch, type, withAlpha } from '../../theme';
import { Glyph, type GlyphName } from '../../theme/Glyph';
import { PopIn } from '../../theme/live';
import { checkboxOption } from '../checkboxOption';
import type { AnswerPayload, Question, QuestionKind } from '../types';
import { Checkbox } from './Checkbox';
import { themed, useTheme } from '../../theme/store';
import { useBackFolds } from '../../ui/useBackClose';

const WORDS = {
  yes: 'session.dialogs.yes',
  no: 'session.dialogs.no',
  submit: 'session.dialogs.submit',
  cancel: 'session.dialogs.cancel',
  choose: 'session.dialogs.choose',
  current: 'session.dialogs.current',
  moreWaiting: 'session.dialogs.more_waiting',
} as const;

const ICON: Record<QuestionKind, GlyphName> = { select: 'list-todo', confirm: 'shield-check', input: 'square-terminal', editor: 'file-pen' };

const optionLabel = (option: Question['options'][number]): string => (typeof option === 'string' ? option : String(option?.label ?? option));

export function splitCurrent(title: string): [string, string | null] {
  const start = title.lastIndexOf('(current: ');
  if (start >= 0 && title.endsWith(')')) {
    const current = title.slice(start + '(current: '.length, -1).trim();
    return [title.slice(0, start).trimEnd(), current || null];
  }
  return [title, null];
}

export interface QuestionDialogProps {
  questions: readonly Question[];
  onAnswer(id: string, payload: AnswerPayload): void;
  pendingFor?: { machineId: string; sessionId: string };
  inFront?: boolean;
}

export function QuestionDialog({ questions, onAnswer, pendingFor, inFront = false }: QuestionDialogProps) {
  useTheme();
  const waiting = questions.filter((q) => q.state !== 'answered');
  const front = waiting[0];
  useReportAsk(front, pendingFor);
  const [foldedId, setFoldedId] = useState<string | null>(null);
  const folded = !!front && foldedId === front.id;
  useBackFolds(() => setFoldedId(front?.id ?? null), inFront && !!front && !folded);
  if (!front) return null;
  return (
    <PopIn key={front.id} style={styles.shrinks}>
      <Dialog question={front} more={waiting.length - 1} pendingFor={pendingFor} folded={folded} onUnfold={() => setFoldedId(null)} onAnswer={(payload) => onAnswer(front.id, payload)} />
    </PopIn>
  );
}

function useReportAsk(front: Question | undefined, pendingFor: QuestionDialogProps['pendingFor']): void {
  const key = pendingFor ? tabKey(pendingFor.machineId, pendingFor.sessionId) : null;
  const id = front?.id ?? null;
  const kind = front ? askKindOf(front.kind) : null;
  useEffect(() => {
    if (key) setOpenAsk(key, id && kind ? { questionId: id, kind } : null);
  }, [key, id, kind]);
  useEffect(() => (key ? () => setOpenAsk(key, null) : undefined), [key]);
}

function usePendingAnswer(q: Question, pendingFor: QuestionDialogProps['pendingFor']): TapAnswer | null {
  const [answer] = useState<TapAnswer | null>(() => {
    const fits = q.kind === 'confirm' || q.kind === 'input' || q.kind === 'editor';
    if (!fits || !pendingFor) return null;
    return takePendingAnswerFor(pendingFor.machineId, pendingFor.sessionId, q.id);
  });
  return answer;
}

interface DialogProps {
  question: Question;
  more: number;
  pendingFor: QuestionDialogProps['pendingFor'];
  folded: boolean;
  onUnfold(): void;
  onAnswer(payload: AnswerPayload): void;
}

function Dialog({ question: q, more, pendingFor, folded, onUnfold, onAnswer }: DialogProps) {
  useTheme();
  const t = useT();
  const pending = usePendingAnswer(q, pendingFor);
  const chosen = q.kind === 'confirm' && pending && 'confirmed' in pending ? pending.confirmed : null;
  const replied = q.kind !== 'confirm' && pending && 'text' in pending ? pending.text : null;
  const [draft, setDraft] = useState(replied ?? (q.kind === 'editor' ? q.prefill : ''));
  const disabled = q.state !== 'open';
  const [title, current] = splitCurrent(q.title);
  if (folded) {
    const line = title || t(WORDS.choose);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={line}
        accessibilityHint={t('native.question.unfold_hint')}
        accessibilityState={{ expanded: false }}
        onPress={onUnfold}
        style={({ pressed }) => [styles.folded, pressed && styles.pressed]}
      >
        <Glyph name={ICON[q.kind]} color={colors.accent} size={14} />
        <Text numberOfLines={1} style={styles.title}>
          {line}
        </Text>
        <Glyph name="chevron-up" color={colors.faint} size={12} />
      </Pressable>
    );
  }
  let body;
  let field = null;
  if (q.kind === 'confirm') {
    body = (
      <View style={styles.gap12}>
        {q.message ? <Text style={styles.message}>{q.message}</Text> : null}
        <View style={styles.buttons}>
          <Button primary glyph="check" label={t(WORDS.yes)} selected={chosen === null ? undefined : chosen} disabled={disabled} onPress={() => onAnswer({ confirmed: true })} />
          <Button label={t(WORDS.no)} selected={chosen === null ? undefined : !chosen} disabled={disabled} onPress={() => onAnswer({ confirmed: false })} />
        </View>
        {chosen === null ? null : <Text style={styles.prefilled}>{t('native.question.prefilled')}</Text>}
      </View>
    );
  } else if (q.kind === 'select') {
    const labels = q.options.map(optionLabel);
    const multi = labels.some((l) => checkboxOption(l));
    const actions = multi ? labels.filter((l) => !checkboxOption(l)) : [];
    body = (
      <View style={styles.gap8}>
        {q.message ? <Text style={styles.message}>{q.message}</Text> : null}
        <View style={styles.rows}>
          {labels.map((label, i) => {
            const box = checkboxOption(label);
            if (multi && !box) return null;
            const shown = box ? box[1] : label;
            const isCurrent = current != null && shown.trim().toLowerCase().startsWith(current.toLowerCase());
            return (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={shown}
                accessibilityState={{ disabled, checked: box ? box[0] : undefined, selected: isCurrent }}
                disabled={disabled}
                onPress={() => onAnswer({ value: label })}
                style={({ pressed }) => [styles.option, pressed && styles.pressed, disabled && styles.off]}
              >
                {box ? <Checkbox checked={box[0]} /> : null}
                <Text style={styles.optionText}>{shown}</Text>
                {isCurrent ? <Glyph name="check" color={colors.accent} size={12} /> : null}
              </Pressable>
            );
          })}
        </View>
        {actions.length ? (
          <View style={[styles.buttons, styles.end]}>
            {actions.map((label, i) => (
              <Button key={label} primary={i === 0} label={label} disabled={disabled} onPress={() => onAnswer({ value: label })} />
            ))}
          </View>
        ) : null}
      </View>
    );
  } else {
    body = q.message ? <Text style={styles.message}>{q.message}</Text> : null;
    field = (
      <View style={styles.gap8}>
        <TextInput
          accessibilityLabel={q.title || t('native.question.answer')}
          value={draft}
          onChangeText={setDraft}
          editable={!disabled}
          multiline={q.kind === 'editor'}
          placeholder={q.placeholder}
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
          onSubmitEditing={q.kind === 'input' ? () => onAnswer({ value: draft }) : undefined}
          style={[styles.field, q.kind === 'editor' && styles.editor]}
        />
        <View style={[styles.buttons, styles.end]}>
          <Button primary label={t(WORDS.submit)} accessibilityLabel={t('native.question.submit_answer')} disabled={disabled} onPress={() => onAnswer({ value: draft })} />
        </View>
        {replied === null ? null : <Text style={styles.prefilled}>{t('native.question.prefilled_text')}</Text>}
      </View>
    );
  }
  return (
    <View accessibilityLabel={t('native.question.from_agent')} style={styles.card}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.gap12} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View style={styles.tile}>
            <Glyph name={ICON[q.kind]} color={colors.accent} size={14} />
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            {title || t(WORDS.choose)}
          </Text>
          {current ? <Text style={styles.chip}>{`${t(WORDS.current)} ${current}`}</Text> : null}
        </View>
        {body}
        {q.error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {t('native.question.not_recorded', { error: q.error })}
          </Text>
        ) : null}
      </ScrollView>
      {field}
      <View style={styles.footer}>
        <View style={styles.flex} />
        {more > 0 ? <Text style={styles.more}>{`${more} ${t(WORDS.moreWaiting)}`}</Text> : null}
        <Pressable accessibilityRole="button" accessibilityLabel={t(WORDS.cancel)} disabled={disabled} onPress={() => onAnswer({ cancelled: true })} hitSlop={8} style={({ pressed }) => [styles.cancel, pressed && styles.pressed, disabled && styles.off]}>
          <Text style={styles.cancelText}>{t(WORDS.cancel)}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Button({
  label,
  accessibilityLabel,
  primary,
  glyph,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  primary?: boolean;
  glyph?: GlyphName;
  selected?: boolean;
  disabled?: boolean;
  onPress(): void;
}) {
  useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={selected === undefined ? { disabled: !!disabled } : { disabled: !!disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, primary ? styles.primary : styles.plain, selected && styles.chosen, pressed && { opacity: 0.85 }, disabled && styles.off]}
    >
      {glyph ? <Glyph name={glyph} color={primary ? colors.onAccent : colors.fg} size={12} /> : null}
      <Text style={[styles.buttonText, { color: primary ? colors.onAccent : colors.fg }]}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  card: {
    maxHeight: 420,
    flexShrink: 1,
    minHeight: 0,
    gap: 12,
    padding: 16,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: withAlpha(colors.accent, 0.45),
    backgroundColor: colors.surface,
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  folded: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: touch,
    paddingHorizontal: 16,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: withAlpha(colors.accent, 0.45),
    backgroundColor: colors.surface,
  },
  shrinks: { flexShrink: 1, minHeight: 0 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  gap12: { gap: 12 },
  gap8: { gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tile: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(colors.accent, 0.12) },
  title: { flex: 1, minWidth: 0, color: colors.fg, fontSize: 14, fontWeight: '600' },
  chip: { overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, borderWidth: 1, fontSize: 10.5, color: colors.accent, backgroundColor: withAlpha(colors.accent, 0.12), borderColor: withAlpha(colors.accent, 0.22) },
  message: { color: colors.muted, fontSize: 13, lineHeight: 13 * 1.5 },
  rows: { gap: 2 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  optionText: { flex: 1, minWidth: 0, color: colors.fg, fontSize: 13 },
  pressed: { backgroundColor: colors.surfaceHover },
  off: { opacity: 0.5 },
  buttons: { flexDirection: 'row', gap: 8 },
  end: { justifyContent: 'flex-end' },
  button: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: 8 },
  primary: { backgroundColor: colors.accent },
  plain: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
  buttonText: { fontSize: 13, fontWeight: '600' },
  chosen: { borderWidth: 2, borderColor: colors.fg },
  prefilled: { color: colors.muted, fontSize: 12 },
  field: { minHeight: 40, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.borderStrong, color: colors.fg, fontSize: 13 },
  editor: { minHeight: 120, maxHeight: 220, textAlignVertical: 'top', fontFamily: type.monoFamily },
  error: { color: colors.danger, fontSize: 12 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  flex: { flex: 1 },
  more: { overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, borderWidth: 1, fontSize: 10.5, color: colors.warning, backgroundColor: withAlpha(colors.warning, 0.12), borderColor: withAlpha(colors.warning, 0.22) },
  cancel: { height: 28, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  cancelText: { color: colors.fg, fontSize: 12 },
}));
