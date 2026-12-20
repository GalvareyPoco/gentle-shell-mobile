import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { formatDuration } from '../display';
import { runLabel, runSummary } from '../steps';
import type { Item } from '../types';
import { useExpanded } from './hooks';
import { runKey } from './layout';
import { glyphTone, kindGlyph } from './StepRow';
import { themed, useTheme } from '../../theme/store';

export function RunLine({ items, open }: { items: Item[]; open: boolean }) {
  useTheme();
  const [, toggle] = useExpanded(runKey(items[0]));
  const parts = runSummary(items, { start: 0, end: items.length });
  const took = items.reduce((ms, i) => ms + (i.kind === 'tool' && i.durationMs != null && i.durationMs >= 50 ? i.durationMs : 0), 0);
  const label = parts.map(([kind, count]) => runLabel(kind, count)).join(', ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      onPress={toggle}
      style={({ pressed }) => [styles.line, pressed && styles.pressed]}
    >
      <View style={styles.parts}>
        {parts.map(([kind, count], n) => {
          const glyph = kindGlyph(kind);
          return (
            <View key={kind} style={styles.part}>
              {n > 0 ? <Text style={styles.dot}>·</Text> : null}
              <Glyph name={glyph} color={glyphTone(glyph)} size={14} />
              <Text numberOfLines={1} style={styles.label}>
                {runLabel(kind, count)}
              </Text>
            </View>
          );
        })}
      </View>
      {took > 0 ? <Text style={styles.time}>{formatDuration(took)}</Text> : null}
      <Glyph name={open ? 'chevron-up' : 'chevron-down'} color={colors.faint} size={12} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 36, borderRadius: 8 },
  pressed: { backgroundColor: colors.surfaceHover },
  parts: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'hidden' },
  part: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  dot: { color: colors.faint, fontSize: 13 },
  label: { color: colors.muted, fontSize: 13 },
  time: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 11 },
}));
