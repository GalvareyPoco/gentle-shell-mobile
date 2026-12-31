import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { languageLabel } from '../conversation/display';
import { useT } from '../i18n';
import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import { codeSize, colors, palette, type } from '../theme';
import { Glyph } from '../theme/Glyph';
import { Copyable, HeldText } from '../ui/Copyable';
import { highlight, type TokenKind } from './highlight';
import { themed, useTheme } from '../theme/store';

export const COPY_RESET_MS = 1600;

export function CopyButton({ code, clock = systemClock }: { code: string; clock?: Clock }) {
  useTheme();
  const t = useT();
  const [copied, setCopied] = useState(false);
  const timer = useRef<TimerHandle | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clock.clearTimeout(timer.current);
    },
    [clock],
  );
  const copy = async () => {
    try {
      await Clipboard.setStringAsync(code);
    } catch {
      return;
    }
    setCopied(true);
    if (timer.current) clock.clearTimeout(timer.current);
    timer.current = clock.setTimeout(() => {
      timer.current = null;
      setCopied(false);
    }, COPY_RESET_MS);
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={copied ? t('phone.ui.copied') : t('phone.ui.copy_code')}
      onPress={copy}
      hitSlop={10}
      style={({ pressed }) => [styles.copy, pressed && { backgroundColor: colors.surfaceHover }]}
    >
      <Glyph name={copied ? 'check' : 'copy'} color={copied ? colors.success : colors.muted} size={12} />
    </Pressable>
  );
}

const SYNTAX: Record<TokenKind, string> = themed(() => ({
  plain: palette.syntax.variable,
  comment: palette.syntax.comment,
  keyword: palette.syntax.keyword,
  string: palette.syntax.string,
  number: palette.syntax.number,
  function: palette.syntax.function,
  type: palette.syntax.type,
  operator: palette.syntax.operator,
  punctuation: palette.syntax.punctuation,
}));

export function CodeBlock({ code, lang, clock }: { code: string; lang: string; clock?: Clock }) {
  useTheme();
  const lines = useMemo(() => highlight(code, lang), [code, lang]);
  return (
    <Copyable testID="code-card" text={code} mono style={codeStyles.code}>
      <View style={codeStyles.head}>
        {lang ? (
          <Text style={codeStyles.lang} numberOfLines={1}>
            {languageLabel(lang)}
          </Text>
        ) : (
          <View />
        )}
        <CopyButton code={code} clock={clock} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={codeStyles.scroll}>
        <HeldText testID="code-body" style={codeStyles.body}>
          {lines
            ? lines.map((tokens, i) => (
                <Text key={i}>
                  {tokens.map((t, k) => (
                    <Text key={k} style={{ color: SYNTAX[t.kind], fontStyle: t.kind === 'comment' ? 'italic' : 'normal' }}>
                      {t.text}
                    </Text>
                  ))}
                  {i < lines.length - 1 ? '\n' : ''}
                </Text>
              ))
            : code}
        </HeldText>
      </ScrollView>
    </Copyable>
  );
}

const codeText = () => codeSize(12.5);
const CODE_PAD = 14;
const MONO_ADVANCE = 0.62;

export function codeWidth(code: string): number {
  const longest = code.split('\n').reduce((most, line) => Math.max(most, line.length), 0);
  return longest * MONO_ADVANCE * codeText() * PixelRatio.getFontScale() + 2 * CODE_PAD;
}

export const codeStyles = themed(() => StyleSheet.create({
  code: { backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingLeft: 6 + 8, paddingRight: 4 + 4, paddingTop: 8 },
  lang: {
    flexShrink: 1,
    overflow: 'hidden',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 11,
    paddingVertical: 3,
    fontSize: 12,
    fontWeight: '600',
    color: colors.fg,
    backgroundColor: colors.surfaceHover,
  },
  end: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center' },
  scroll: { flexGrow: 1 },
  body: { paddingHorizontal: CODE_PAD, paddingTop: 8, paddingBottom: 12, color: colors.fg, fontFamily: type.monoFamily, fontSize: codeText(), lineHeight: codeText() * 1.7 },
}));

const styles = StyleSheet.create({
  copy: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
});
