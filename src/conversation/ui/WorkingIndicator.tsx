import { StyleSheet, Text, View } from 'react-native';

import { colors, type } from '../../theme';
import { PetalPulse } from '../../theme/live';
import { ShimmerText } from '../../ui/motion';
import { clock } from '../display';
import { useNow } from './hooks';
import { themed, useTheme } from '../../theme/store';

export function WorkingIndicator({ label, since }: { label: string; since: number | null }) {
  useTheme();
  const now = useNow(1000, since != null);
  return (
    <View style={styles.row} accessibilityLabel={label}>
      <PetalPulse />
      <ShimmerText active style={styles.label} color={colors.muted} highlight={colors.fg}>
        {label}
      </ShimmerText>
      {since != null && now ? <Text style={styles.clock}>{clock(now - since)}</Text> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontSize: 13, fontStyle: 'italic' },
  clock: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 11 },
}));
