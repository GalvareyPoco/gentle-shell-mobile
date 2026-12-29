import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../../i18n';
import { alpha, colors, radius, space, touch, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { GROUPS, type Group } from '../map/groups';

const WORDS = {
  needs: 'native.center.count.needs',
  failed: 'native.center.count.failed',
  working: 'native.center.count.working',
  review: 'native.center.count.review',
  paused: 'native.center.count.paused',
} as const satisfies Record<Group, TextKey>;

const WORD_GROWS = 1.3;
const DOT = 8;

function dotOf(group: Group) {
  switch (group) {
    case 'needs':
      return { backgroundColor: colors.warning };
    case 'failed':
      return { backgroundColor: colors.danger };
    case 'working':
      return { backgroundColor: colors.accent };
    case 'review':
      return { backgroundColor: colors.success };
    default:
      return { borderWidth: 1.5, borderColor: colors.faint };
  }
}

export type CountsProps = Record<Group, number> & { lit: Group | null; onPress(group: Group): void };

export const Counts = memo(function Counts({ lit, onPress, ...counts }: CountsProps) {
  useTheme();
  const t = useT();
  return (
    <View testID="center-counts" accessibilityLabel={t('native.center.counts')} style={styles.counts}>
      {GROUPS.map((group) => {
        const word = t(WORDS[group]);
        const none = counts[group] === 0;
        return (
          <Pressable
            key={group}
            accessibilityRole="button"
            accessibilityLabel={`${word}: ${counts[group]}`}
            accessibilityHint={none ? undefined : t('native.center.count.hint')}
            accessibilityState={{ selected: lit === group, disabled: none }}
            disabled={none}
            onPress={() => onPress(group)}
            style={({ pressed }) => [styles.count, pressed && styles.pressed, lit === group && styles.lit]}
          >
            <View testID="center-count-number" style={styles.row}>
              <View style={[styles.dot, dotOf(group)]} />
              <Text style={[styles.number, none && styles.none]} numberOfLines={1}>
                {counts[group]}
              </Text>
              <View style={styles.room} />
            </View>
            <Text style={styles.word} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={WORD_GROWS}>
              {word}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
});

const styles = themed(() =>
  StyleSheet.create({
    counts: { flexDirection: 'row', gap: 4, paddingHorizontal: space.gap, paddingVertical: space.gutter, borderBottomWidth: 1, borderBottomColor: colors.border },
    count: { flex: 1, minWidth: 0, minHeight: touch + space.gap, alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: radius.row, borderWidth: 1, borderColor: 'transparent' },
    pressed: { backgroundColor: colors.surfaceHover },
    lit: { backgroundColor: alpha(colors.accent, 0.12), borderColor: alpha(colors.accent, 0.45) },
    row: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
    room: { width: DOT },
    number: { color: colors.fg, fontSize: type.title, fontWeight: '600', textAlign: 'center', fontVariant: ['tabular-nums'] },
    none: { color: colors.muted },
    word: { color: colors.muted, fontSize: type.tab, textAlign: 'center' },
  }),
);
