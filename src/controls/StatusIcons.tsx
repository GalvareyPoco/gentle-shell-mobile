import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { colors, type } from '../theme';
import type { ChipKind, StatusIcon, StatusTone } from './chips';
import { ControlGlyph } from './ControlGlyph';
import { themed, useTheme } from '../theme/store';

export const TONE: Record<StatusTone, string> = themed(() => ({ faint: colors.faint, muted: colors.muted, warning: colors.warning, accent: colors.accent, info: colors.info, danger: colors.danger }));

export function StatusIcons({ icons, onOpen }: { icons: readonly StatusIcon[]; onOpen(kind: ChipKind): void }) {
  useTheme();
  const t = useT();
  if (!icons.length) return null;
  return (
    <View accessibilityRole="toolbar" accessibilityLabel={t('native.controls.session_status')} style={styles.row}>
      {icons.map((icon) => (
        <Pressable
          key={icon.kind}
          accessibilityRole="button"
          accessibilityLabel={icon.label}
          onPress={() => onOpen(icon.kind)}
          hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <ControlGlyph name={icon.glyph} color={TONE[icon.tone]} size={12} />
          {icon.text ? (
            <Text numberOfLines={1} style={[styles.text, { color: TONE[icon.textTone] }, icon.kind === 'profile' && styles.word]}>
              {icon.text}
            </Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 2, flexShrink: 1, minWidth: 0, height: 24, overflow: 'hidden' },
  button: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 24, paddingHorizontal: 4, borderRadius: 6 },
  pressed: { backgroundColor: colors.surfaceHover },
  text: { fontFamily: type.monoFamily, fontSize: 10.5 },
  word: { fontFamily: undefined, fontSize: 11, maxWidth: 72 },
}));
