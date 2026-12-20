import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { colors, radius, space, type } from '../theme';
import { Appear } from '../ui/motion';
import type { SlashCommand } from './slash';
import { themed, useTheme } from '../theme/store';

const MENU_HEIGHT = 256;

export function SlashMenu({ matches, onPick }: { matches: readonly SlashCommand[]; onPick(name: string): void }) {
  useTheme();
  const t = useT();
  return (
    <Appear>
      <View accessibilityLabel={t('session.slash.section')} style={styles.menu}>
        <Text style={styles.section}>{t('session.slash.section')}</Text>
        <ScrollView style={styles.list} keyboardShouldPersistTaps="always">
          {matches.map((c) => (
            <Pressable
              key={c.name}
              accessibilityRole="button"
              accessibilityLabel={`/${c.name}`}
              accessibilityHint={c.description || undefined}
              onPress={() => onPick(c.name)}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.hover }]}
            >
              <Text style={styles.name}>{`/${c.name}`}</Text>
              <Text style={styles.description} numberOfLines={1}>
                {c.description}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Appear>
  );
}

const styles = themed(() => StyleSheet.create({
  menu: { padding: 4, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  section: { paddingHorizontal: space.gap, paddingVertical: 4, fontSize: type.meta, fontWeight: '700', letterSpacing: 1, color: colors.muted, textTransform: 'uppercase' },
  list: { maxHeight: MENU_HEIGHT },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.inset, minHeight: 40, paddingHorizontal: space.gap, borderRadius: radius.row },
  name: { flexShrink: 0, color: colors.accent, fontFamily: type.monoFamily, fontSize: type.tab },
  description: { flex: 1, color: colors.muted, fontSize: type.tab },
}));
