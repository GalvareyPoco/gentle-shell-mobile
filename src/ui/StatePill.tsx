import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import type { GroupId } from '../inbox/grouping';
import { alpha, colors, mix, radius, space, type } from '../theme';
import { Icon } from './Icon';
import { PulseDot } from './motion';
import { themed, useTheme } from '../theme/store';

export type Tone = 'need' | 'error' | 'working' | 'offline' | 'open' | 'on' | 'muted';

const TONES: Record<Tone, string> = themed(() => ({
  need: colors.warning,
  error: colors.danger,
  working: colors.accent,
  offline: colors.muted,
  open: colors.info,
  on: colors.success,
  muted: colors.muted,
}));

/** A state as one pill: always a word as well as a mark. */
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

export function GroupMark({ group }: { group: GroupId }) {
  useTheme();
  const t = useT();
  switch (group) {
    case 'need':
      return <PulseDot color={colors.warning} size={7} label={t('bots.status.waiting')} />;
    case 'working':
      return <PulseDot color={colors.accent} size={7} label={t('bots.status.working')} />;
    case 'error':
      return <Icon name="error" color={colors.danger} size={12} />;
    case 'offline':
      return <Icon name="off" color={colors.muted} size={12} />;
    default:
      return <View style={[styles.dot, { backgroundColor: colors.info }]} />;
  }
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
