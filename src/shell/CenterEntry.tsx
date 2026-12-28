import { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { needsYou } from '../center/rules';
import { useT } from '../i18n';
import type { MachineView } from '../machines/fleet';
import { useFleetSnapshot } from '../state/FleetContext';
import { colors, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico } from '../ui/Lucide';

const TILE = 34;
const TILE_SLOP = (touch - TILE) / 2;

export function useCenterLabel(machines: readonly MachineView[]): { count: number; label: string } {
  const t = useT();
  const count = useMemo(() => needsYou(machines), [machines]);
  const name = t('command_center.name');
  if (!count) return { count, label: name };
  return { count, label: `${name} · ${count === 1 ? t('command_center.needs_you.one') : t('command_center.needs_you.many', count)}` };
}

export interface CenterEntryProps {
  shown: boolean;
  tile?: boolean;
  onPress(): void;
}

export function CenterEntry({ shown, tile = false, onPress }: CenterEntryProps) {
  useTheme();
  const t = useT();
  const { count, label } = useCenterLabel(useFleetSnapshot().machines);
  return (
    <Pressable
      testID="center-entry"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: shown }}
      onPress={onPress}
      hitSlop={tile ? TILE_SLOP : undefined}
      style={({ pressed }) => [tile ? styles.tile : styles.row, shown && styles.shown, tile && shown && styles.chosen, pressed && styles.pressed]}
    >
      <Ico name="radar" color={shown ? colors.petal : colors.muted} size={tile && count ? 12 : 14} />
      {tile ? null : (
        <Text style={styles.name} numberOfLines={1}>
          {t('command_center.name')}
        </Text>
      )}
      {count ? (
        <Text style={styles.count} maxFontSizeMultiplier={tile ? 1.2 : undefined}>
          {count}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: touch, marginHorizontal: space.gap, marginBottom: 2, paddingHorizontal: space.gap, borderRadius: 6 },
    tile: { width: TILE, height: TILE, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: 6, borderWidth: 1, borderColor: 'transparent' },
    shown: { backgroundColor: colors.raised },
    chosen: { borderColor: colors.petal },
    pressed: { backgroundColor: colors.surfaceHover },
    name: { flex: 1, minWidth: 0, color: colors.fg, fontSize: type.body - 0.5, fontWeight: '500' },
    count: { color: colors.warning, fontSize: type.meta, fontFamily: type.monoFamily },
  }),
);
