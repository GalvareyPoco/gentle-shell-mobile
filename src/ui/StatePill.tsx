import { StyleSheet, Text, View } from 'react-native';

import { alpha, colors, mix, radius, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { workColor } from './states';

export type Tone = 'need' | 'error' | 'working' | 'offline' | 'open' | 'on' | 'muted';

const TONES: Record<Tone, string> = themed(() => ({
  need: workColor('needs'),
  error: workColor('failed'),
  working: workColor('working'),
  offline: colors.muted,
  open: colors.info,
  on: colors.success,
  muted: colors.muted,
}));

export function Pill({ tone, label, mark }: { tone: Tone; label: string; mark?: React.ReactNode }) {
  useTheme();
  const color = TONES[tone];
  const plain = tone === 'offline' || tone === 'muted';
  return (
    <View
      style={[
        styles.pill,
        plain
          ? { backgroundColor: colors.surfaceHover, borderColor: colors.border }
          : { backgroundColor: mix(color, colors.surface, 0.12), borderColor: alpha(color, 0.28) },
      ]}
    >
      {mark}
      <Text style={[styles.word, { color }]}>{label}</Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 22,
    paddingHorizontal: space.gap,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  word: { fontSize: type.meta, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  dot: { width: 7, height: 7, borderRadius: 4 },
}));
