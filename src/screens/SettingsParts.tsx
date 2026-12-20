import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { alpha, card, colors, space, type } from '../theme';
import { Ico, type IcoName } from '../ui/Lucide';
import { themed, useTheme } from '../theme/store';

export function Section({ icon, art, title, description, children }: { icon: IcoName; art?: (color: string) => ReactNode; title: string; description?: string; children?: ReactNode }) {
  useTheme();
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <View style={styles.tile}>{art ? art(colors.accent) : <Ico name={icon} color={colors.accent} size={14} />}</View>
        <View style={styles.titles}>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {description ? <Text style={styles.description}>{description}</Text> : null}
        </View>
      </View>
      {children}
    </View>
  );
}

export function Fact({ label, value, accessibilityLabel }: { label: string; value: string; accessibilityLabel?: string }) {
  useTheme();
  return (
    <View style={styles.fact} accessible accessibilityLabel={accessibilityLabel ?? `${label}: ${value}`}>
      <Text style={styles.factLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  section: {
    ...card(),
    padding: 20,
    gap: 4,
    shadowColor: '#000000',
    shadowOpacity: 0.14,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 5,
    elevation: 2,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.inset, paddingBottom: space.inset },
  tile: { width: 32, height: 32, borderRadius: 8, backgroundColor: alpha(colors.accent, 0.12), alignItems: 'center', justifyContent: 'center' },
  titles: { flex: 1, gap: 2 },
  title: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  description: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: space.inset, paddingVertical: space.gap, borderTopWidth: 1, borderTopColor: colors.border },
  factLabel: { width: '32%', maxWidth: 200, color: colors.muted, fontSize: type.body },
  factValue: { flex: 1, color: colors.fg, fontSize: 12, fontFamily: type.monoFamily },
}));
