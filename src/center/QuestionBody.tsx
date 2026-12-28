import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { checkboxOption } from '../conversation/checkboxOption';
import { Checkbox } from '../conversation/ui/Checkbox';
import { useT, type TextKey } from '../i18n';
import type { QuestionContext, QuestionDetails, SessionQuestion } from '../relay/protocol';
import { colors, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { Enter, type Way } from './motion';
import { answeredBy, endsOf, isOwnWords, takesWords } from './question';
import { ASKED_LINES, isLong } from './Said';
import { clean, oneLine } from './text';

const HEARD_LETTERS = 300;

export type Standing = 'current' | 'going' | 'answered' | 'next' | 'passing' | 'away' | 'changed' | 'gone';

export interface QuestionActions {
  onOption(option: string): void;
  onConfirm(yes: boolean): void;
  onKeepWords(): void;
  onReadOn(): void;
  onInstead: (() => void) | null;
}

export const ABOUT = {
  happening: 'command_center.about.happening',
  done: 'command_center.about.done',
  risk: 'command_center.about.risk',
  recommendation: 'command_center.about.recommendation',
  ifUnanswered: 'command_center.about.if_unanswered',
} as const satisfies Record<QuestionContext, TextKey>;

export type FieldPlace = 'above' | 'below';

const BELOW: Partial<Record<TextKey, TextKey>> = {
  'command_center.write_above': 'native.center.below.write',
  'command_center.or_write': 'native.center.below.or_write',
  'command_center.takes_options': 'native.center.below.takes_options',
  'command_center.unopened': 'native.center.below.unopened',
  'command_center.subagent.goes': 'native.center.below.subagent_goes',
  'native.center.takes_several': 'native.center.below.takes_several',
  'native.center.takes_several_or_words': 'native.center.below.takes_several_or_words',
};

export const pointsTo = (place: FieldPlace, key: TextKey): TextKey => (place === 'below' && BELOW[key]) || key;

function hintOf(question: SessionQuestion): TextKey {
  switch (answeredBy(question)) {
    case 'words':
      return 'command_center.write_above';
    case 'session':
      return 'command_center.needs_tab';
    default:
      if (answeredBy(question) === 'several') return takesWords(question) ? 'native.center.takes_several_or_words' : 'native.center.takes_several';
      return takesWords(question) ? 'command_center.or_write' : 'command_center.takes_options';
  }
}

interface Offered {
  option: string;
  label: string;
  checked?: boolean;
}

function offeredBy(question: SessionQuestion): Offered[] {
  const by = answeredBy(question);
  if (by === 'options') return question.options.filter((option) => !isOwnWords(option)).map((option) => ({ option, label: option }));
  if (by !== 'several') return [];
  return question.options.flatMap((option) => {
    const box = checkboxOption(option);
    return box ? [{ option, label: box[1], checked: box[0] }] : [];
  });
}

export interface QuestionBodyProps extends QuestionActions {
  question: SessionQuestion;
  standing: Standing;
  details: QuestionDetails | null;
  loading: boolean;
  away: boolean;
  way: Way | null;
  field?: FieldPlace;
}

export function QuestionBody({ field = 'above', question, standing, details, loading, away, way, onOption, onConfirm, onKeepWords, onReadOn, onInstead }: QuestionBodyProps) {
  useTheme();
  const t = useT();
  const message = clean(question.message).trim();
  if (standing === 'changed' || standing === 'gone') {
    const changed = standing === 'changed';
    return (
      <Enter way={way} order={2} fixed style={styles.part}>
        <Text accessibilityLiveRegion="polite" style={styles.says}>
          {t(changed ? 'command_center.changed' : 'command_center.gone')}
        </Text>
        <View style={styles.actions}>
          <Button kind="primary" label={t(changed ? 'command_center.see_question' : 'command_center.go_on')} onPress={onReadOn} />
          {onInstead ? <Button label={t('command_center.send_instead')} onPress={onInstead} /> : null}
        </View>
      </Enter>
    );
  }
  const by = answeredBy(question);
  const live = standing === 'current';
  const ends = endsOf(question);
  return (
    <>
      {message || details?.context.length ? (
        <Enter way={way} order={2} style={styles.part}>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          {details?.context.length ? <About context={details.context} /> : null}
        </Enter>
      ) : null}
      <Enter way={way} order={3} fixed style={styles.part}>
        {offeredBy(question).map(({ option, label, checked }, i) => (
          <Option key={i} label={clean(label)} means={clean(details?.descriptions.get(label) ?? '')} checked={checked} live={live} onPress={() => onOption(option)} />
        ))}
        {ends.length ? (
          <View style={styles.actions}>
            {ends.map((option, i) => (
              <Button key={i} kind={i === 0 ? 'primary' : 'secondary'} label={clean(option)} disabled={!live} onPress={() => onOption(option)} />
            ))}
          </View>
        ) : null}
        {by === 'confirm' ? (
          <View style={styles.actions}>
            <Button kind="primary" label={t('session.dialogs.yes')} disabled={!live} onPress={() => onConfirm(true)} />
            <Button label={t('session.dialogs.no')} disabled={!live} onPress={() => onConfirm(false)} />
          </View>
        ) : null}
        {live || by === 'session' ? <Text style={styles.hint}>{t(loading ? 'files.tree.loading' : pointsTo(field, hintOf(question)))}</Text> : null}
        {standing === 'going' && !away ? (
          <Text accessibilityLiveRegion="polite" style={styles.hint}>
            {t('native.center.sending')}
          </Text>
        ) : null}
        {away ? <Text style={styles.says}>{t('command_center.away')}</Text> : null}
        {standing === 'next' ? (
          <Text accessibilityLiveRegion="polite" style={styles.hint}>
            {t('command_center.next_question')}
          </Text>
        ) : null}
        {standing === 'passing' ? (
          <View style={styles.actions}>
            <Text accessibilityLiveRegion="polite" style={[styles.says, styles.fills]}>
              {t('command_center.own_words_passing')}
            </Text>
            <Button label={t('command_center.own_words_cancel')} onPress={onKeepWords} />
          </View>
        ) : null}
      </Enter>
    </>
  );
}

function About({ context }: { context: QuestionDetails['context'] }) {
  const t = useT();
  const [all, setAll] = useState(false);
  return (
    <>
      {context.slice(0, all ? undefined : 1).map(([name, text]) => (
        <View key={name} style={styles.about}>
          <Text style={styles.hint}>{t(ABOUT[name])}</Text>
          <Text style={styles.message}>{clean(text)}</Text>
        </View>
      ))}
      {context.length > 1 && !all ? <Button small kind="ghost" label={t('command_center.about.more')} onPress={() => setAll(true)} style={styles.more} /> : null}
    </>
  );
}

function Option({ label, means, checked, live, onPress }: { label: string; means: string; checked?: boolean; live: boolean; onPress(): void }) {
  useTheme();
  const t = useT();
  const [all, setAll] = useState(false);
  const long = isLong(means);
  const row = (
    <Pressable
      testID="center-option"
      accessibilityRole={checked === undefined ? 'button' : 'checkbox'}
      accessibilityLabel={[label, all ? means : oneLine(means, HEARD_LETTERS)].filter(Boolean).join(', ')}
      accessibilityState={{ disabled: !live, checked }}
      disabled={!live}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && styles.pressed, !live && styles.off]}
    >
      {checked === undefined ? null : <Checkbox checked={checked} />}
      <View style={styles.words}>
        <Text style={styles.label}>{label}</Text>
        {means ? (
          <Text testID="center-means" style={styles.hint} numberOfLines={long && !all ? ASKED_LINES : undefined}>
            {means}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
  if (!long) return row;
  return (
    <View>
      {row}
      <Button small kind="ghost" label={t(all ? 'command_center.said.less' : 'command_center.said.more')} accessibilityLabel={`${t(all ? 'command_center.said.less' : 'command_center.said.more')}, ${label}`} onPress={() => setAll(!all)} style={styles.more} />
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    part: { gap: space.gap },
    about: { gap: 2 },
    more: { alignSelf: 'flex-start' },
    message: { color: colors.fg, fontSize: type.body, lineHeight: type.body * 1.5 },
    hint: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    says: { color: colors.warning, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    fills: { flexShrink: 1 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
    option: { minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: space.inset, paddingHorizontal: space.inset, paddingVertical: space.gap, borderRadius: radius.row, backgroundColor: colors.raised },
    words: { flex: 1, minWidth: 0, gap: 2 },
    label: { color: colors.fg, fontSize: type.body, fontWeight: '500' },
    pressed: { backgroundColor: colors.surfaceHover },
    off: { opacity: 0.5 },
  }),
);
