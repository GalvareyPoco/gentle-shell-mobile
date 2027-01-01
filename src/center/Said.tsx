import { useMemo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useT } from '../i18n';
import { Markdown } from '../markdown/Markdown';
import { colors, radius, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { AnswerText, Copyable } from '../ui/Copyable';
import { GradientFill } from '../ui/GradientFill';
import { clean, cut, oneLine } from './text';

const LINES = 12;
export const ASKED_LINES = 6;
const ASKED_LETTERS = 300;
const FIRST_LETTERS = 2000;
const HEARD_LETTERS = 600;

const withoutDiagrams = (text: string): string => text.replace(/^(\s*(?:```|~~~)\s*)mermaid\b/gm, '$1');

export function Said({ text, onOpen, on }: { text: string; onOpen?(): void; on?: string }) {
  useTheme();
  const ground = on ?? colors.panel;
  const t = useT();
  const { fontScale } = useWindowDimensions();
  const [all, setAll] = useState(false);
  const [tall, setTall] = useState<number | null>(null);
  const most = Math.round(LINES * type.body * 1.55 * fontScale);
  const long = text.length > FIRST_LETTERS || (tall === null ? text.split('\n').length > LINES : tall > most + 1);
  const drawn = useMemo(() => withoutDiagrams(all ? text : cut(text, FIRST_LETTERS)), [all, text]);
  return (
    <View style={styles.part}>
      <AnswerText value={text}>
        <Copyable
          testID="center-said"
          text={text}
          markdown
          accessible={!all}
          accessibilityRole={onOpen && !all ? 'button' : undefined}
          accessibilityLabel={all ? undefined : oneLine(text, HEARD_LETTERS)}
          accessibilityHint={onOpen && !all ? t('command_center.open') : undefined}
          onPress={all ? undefined : onOpen}
          style={({ pressed }) => [styles.said, pressed && !!onOpen && styles.pressed]}
        >
          <View testID="center-said-window" pointerEvents={all ? 'auto' : 'none'} style={[styles.window, !all && { maxHeight: most }]}>
            <View
              style={styles.whole}
              onLayout={(event) => {
                if (!all) setTall(event.nativeEvent.layout.height);
              }}
            >
              <Markdown text={drawn} />
            </View>
            {long && !all ? (
              <View style={styles.fade}>
                <GradientFill from={{ color: ground, opacity: 0 }} to={{ color: ground }} />
              </View>
            ) : null}
          </View>
        </Copyable>
      </AnswerText>
      {all || long ? <Button small kind="ghost" label={t(all ? 'command_center.said.less' : 'command_center.said.more')} onPress={() => setAll(!all)} style={styles.more} /> : null}
    </View>
  );
}

export const isLong = (text: string): boolean => text.length > ASKED_LETTERS || text.split('\n').length > ASKED_LINES;

export function Asked({ text }: { text: string }) {
  useTheme();
  const t = useT();
  const [all, setAll] = useState(false);
  const shown = clean(text).trim();
  const long = isLong(shown);
  return (
    <View style={styles.part}>
      <Text testID="center-asked" style={styles.asked} numberOfLines={long && !all ? ASKED_LINES : undefined}>
        {shown}
      </Text>
      {long ? <Button small kind="ghost" label={t(all ? 'command_center.said.less' : 'command_center.said.more')} onPress={() => setAll(!all)} style={styles.more} /> : null}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    part: { gap: 6 },
    said: { minHeight: 44, justifyContent: 'center', borderRadius: radius.row },
    asked: { color: colors.fg, fontSize: type.body, lineHeight: type.body * 1.5 },
    pressed: { opacity: 0.7 },
    window: { overflow: 'hidden' },
    whole: { flexShrink: 0 },
    fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 28 },
    more: { alignSelf: 'flex-start' },
  }),
);
