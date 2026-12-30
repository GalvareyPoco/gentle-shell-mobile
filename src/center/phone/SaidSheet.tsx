import { StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../../i18n';
import { ago } from '../../inbox/grouping';
import type { LetterKind } from '../../relay/protocol';
import { colors, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { BottomSheet } from '../../ui/BottomSheet';
import { messageColor, type Names } from '../live/names';
import { along, type Message, type Written } from '../live/traffic';

const KINDS = {
  task: 'native.center.letter.task',
  message: 'native.center.letter.message',
  reply: 'native.center.letter.reply',
  question: 'native.center.letter.question',
  result: 'native.center.letter.result',
  failure: 'native.center.letter.failure',
} as const satisfies Record<LetterKind, TextKey>;

export interface SaidSheetProps {
  written: readonly Written[];
  between: Message | null;
  names: Names;
  now: number;
  onClose(): void;
}

export function SaidSheet({ written, between, names, now, onClose }: SaidSheetProps) {
  useTheme();
  const t = useT();
  const shown = written.filter(({ message }) => !between || along(message, between)).reverse();
  return (
    <BottomSheet testID="center-said-sheet" title={t('native.center.they_said')} detail={<Text style={styles.quiet}>{t('native.center.they_said.since')}</Text>} onClose={onClose}>
      {shown.map(({ id, message }) => {
        const [from, to] = names(message);
        const color = messageColor(message);
        const kind = t(KINDS[message.kind]);
        const when = ago(message.when, now);
        return (
          <View key={id} testID="center-letter" accessible accessibilityLabel={`${t('command_center.told', { from, to, text: message.text })}, ${[kind, when].filter(Boolean).join(', ')}`} style={styles.letter}>
            <View style={[styles.bar, { backgroundColor: color }]} />
            <View style={styles.words}>
              <Text style={styles.quiet}>
                <Text style={styles.who}>{from}</Text>
                {' → '}
                <Text style={styles.who}>{to}</Text>
              </Text>
              <Text style={styles.text}>{message.text}</Text>
              <Text style={styles.quiet}>
                <Text style={{ color }}>{kind}</Text>
                {when ? ` · ${when}` : ''}
              </Text>
            </View>
          </View>
        );
      })}
    </BottomSheet>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    letter: { flexDirection: 'row', gap: space.inset, paddingVertical: space.gap },
    bar: { width: 3, borderRadius: 2 },
    words: { flex: 1, minWidth: 0, gap: 2 },
    quiet: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    who: { color: colors.fg, fontWeight: '500' },
    text: { color: colors.fg, fontSize: type.body, lineHeight: type.body * 1.45 },
  }),
);
