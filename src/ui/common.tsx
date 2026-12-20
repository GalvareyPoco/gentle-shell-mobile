import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { alpha, colors, radius, space, touch, type } from '../theme';
import { Icon, type IconName } from './Icon';
import { Ico, type IcoName } from './Lucide';
import { themed, useTheme } from '../theme/store';

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body: string; action?: ReactNode }) {
  useTheme();
  return (
    <View style={styles.empty}>
      <View style={styles.tile}>
        <Icon name={icon} color={colors.muted} size={22} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
      {action}
    </View>
  );
}

type ButtonKind = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  label,
  onPress,
  kind = 'secondary',
  disabled,
  accessibilityLabel,
  icon,
  small,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  accessibilityLabel?: string;
  icon?: IcoName;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  useTheme();
  const height = small ? 32 : 40;
  const filled = kind === 'primary' || kind === 'danger';
  const ink = filled ? colors.onAccent : kind === 'ghost' ? colors.muted : colors.fg;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={(touch - height) / 2}
      style={({ pressed }) => [
        styles.button,
        { height, paddingHorizontal: small ? 10 : 14 },
        KIND[kind],
        pressed && (kind === 'ghost' ? styles.ghostPressed : styles.pressed),
        disabled && styles.disabled,
        style,
      ]}
    >
      {kind === 'primary' ? <AccentGradient /> : null}
      {icon ? <Ico name={icon} color={filled ? colors.onAccent : colors.accent} size={small ? 12 : 14} /> : null}
      <Text style={[styles.buttonText, { color: ink, fontSize: small ? 12 : 14 }]}>{label}</Text>
    </Pressable>
  );
}

function AccentGradient() {
  useTheme();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="primary" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.accentActive} />
            <Stop offset="1" stopColor={colors.accent} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" rx={radius.row - 1} fill="url(#primary)" />
      </Svg>
    </View>
  );
}

const KIND = themed(() => StyleSheet.create({
  primary: {
    backgroundColor: colors.accent,
    borderColor: alpha(colors.accentActive, 0.7),
    shadowColor: colors.accent,
    shadowOpacity: 0.28,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 5,
    elevation: 3,
  },
  danger: {
    backgroundColor: colors.danger,
    borderColor: alpha(colors.danger, 0.8),
    shadowColor: colors.danger,
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 5,
    elevation: 3,
  },
  secondary: {
    backgroundColor: colors.surface,
    borderColor: alpha(colors.borderStrong, 0.8),
    shadowColor: '#000000',
    shadowOpacity: 0.14,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 1,
    elevation: 1,
  },
  ghost: { backgroundColor: 'transparent', borderColor: 'transparent' },
}));

export function Notice({ children, bad, icon }: { children: ReactNode; bad?: boolean; icon?: IconName }) {
  useTheme();
  return (
    <View style={[styles.notice, bad && { borderColor: alpha(colors.danger, 0.4) }]} accessibilityRole="alert">
      {icon ? <Icon name={icon} color={bad ? colors.danger : colors.muted} size={14} /> : null}
      <Text style={styles.noticeText}>{children}</Text>
    </View>
  );
}

export function SectionLabel({ children, style }: { children: string; style?: StyleProp<ViewStyle> }) {
  useTheme();
  return (
    <View style={style}>
      <Text accessibilityRole="header" style={styles.eyebrow}>
        {children.toUpperCase()}
      </Text>
    </View>
  );
}

export const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground },
  empty: { paddingVertical: space.section * 2, paddingHorizontal: space.section, alignItems: 'center', gap: space.gap },
  tile: {
    width: 48,
    height: 48,
    borderRadius: radius.panel,
    backgroundColor: colors.well,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  emptyBody: { color: colors.muted, fontSize: type.tab, textAlign: 'center', maxWidth: 280, lineHeight: type.tab * 1.5 },
  button: {
    flexDirection: 'row',
    gap: 6,
    borderRadius: radius.row,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  buttonText: { fontWeight: '500' },
  pressed: { opacity: 0.85 },
  ghostPressed: { backgroundColor: colors.surfaceHover },
  disabled: { opacity: 0.45 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    marginHorizontal: space.gap,
    marginBottom: space.gutter,
    paddingVertical: space.gap,
    paddingHorizontal: space.inset,
    borderRadius: radius.panel,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  noticeText: { flex: 1, color: colors.muted, fontSize: type.tab },
  eyebrow: { fontSize: type.group, fontWeight: '600', letterSpacing: 0.6, color: colors.faint, textTransform: 'uppercase' },
}));
