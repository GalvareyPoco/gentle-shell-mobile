import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { alpha, colors } from '../theme';
import { Glyph } from '../theme/Glyph';
import { PopIn } from '../theme/live';
import type { ReviewConfirmation } from './controls';
import { themed, useTheme } from '../theme/store';

export function ReviewConfirm({ confirmation, error, onAnswer }: { confirmation: ReviewConfirmation; error?: string; onAnswer(approved: boolean): void }) {
  useTheme();
  const t = useT();
  const action = confirmation.enabled ? t('session.review.turn_on') : t('session.review.turn_off');
  return (
    <PopIn>
      <View accessibilityLabel={t('native.review.confirmation')} style={styles.card}>
        <View style={styles.head}>
          <View style={styles.iconBox}>
            <Glyph name="shield-check" color={colors.accent} size={14} />
          </View>
          <Text style={styles.title}>{confirmation.title}</Text>
        </View>
        {confirmation.message ? <Text style={styles.message}>{confirmation.message}</Text> : null}
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" accessibilityLabel={action} onPress={() => onAnswer(true)} style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
            <Glyph name="check" color={colors.onAccent} size={14} />
            <Text style={styles.primaryText}>{action}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('session.review.cancel')} onPress={() => onAnswer(false)} style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}>
            <Text style={styles.secondaryText}>{t('session.review.cancel')}</Text>
          </Pressable>
        </View>
      </View>
    </PopIn>
  );
}

const styles = themed(() => StyleSheet.create({
  card: {
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: alpha(colors.accent, 0.45),
    backgroundColor: colors.surface,
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBox: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(colors.accent, 0.12) },
  title: { flex: 1, minWidth: 0, color: colors.fg, fontSize: 14, fontWeight: '600' },
  message: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  error: { color: colors.danger, fontSize: 12 },
  actions: { flexDirection: 'row', gap: 8 },
  primary: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: 8, backgroundColor: colors.accent },
  primaryText: { color: colors.onAccent, fontSize: 13, fontWeight: '600' },
  secondary: { minHeight: 36, paddingHorizontal: 14, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  secondaryText: { color: colors.fg, fontSize: 13, fontWeight: '600' },
  pressed: { opacity: 0.85 },
}));
