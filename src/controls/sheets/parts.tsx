import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { busyText } from '../controls';
import { alpha, colors, radius, space, touch, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { Spinner } from '../../ui/motion';
import { themed, useTheme } from '../../theme/store';

export function Loading({ children }: { children: string }) {
  useTheme();
  return (
    <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={children}>
      <Spinner color={colors.muted} size={13} />
      <Text style={styles.muted}>{children}</Text>
    </View>
  );
}

export function ErrorText({ children }: { children: string }) {
  useTheme();
  return (
    <Text accessibilityRole="alert" style={styles.error}>
      {children}
    </Text>
  );
}

export function Hint({ children }: { children: string }) {
  useTheme();
  return <Text style={styles.hint}>{children}</Text>;
}

export function Eyebrow({ children }: { children: string }) {
  useTheme();
  return <Text style={styles.eyebrow}>{children}</Text>;
}

export function Option({ title, detail, on, disabled, onPress }: { title: string; detail?: string; on?: boolean; disabled?: boolean; onPress(): void }) {
  useTheme();
  const t = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={on ? `${title}, ${t('sessions.row.current')}` : title}
      accessibilityState={{ selected: !!on, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.option, on && styles.optionOn, pressed && styles.pressed, disabled && styles.off]}
    >
      {on ? <View style={styles.bar} /> : null}
      <View style={styles.optionText}>
        <Text style={styles.optionTitle} numberOfLines={1}>
          {title}
        </Text>
        {detail ? (
          <Text style={styles.muted} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {on ? <Glyph name="check" color={colors.accent} size={14} /> : null}
    </Pressable>
  );
}

export type Tone = 'working' | 'error' | 'on';

export function Status({ text, tone }: { text: string; tone: Tone }) {
  useTheme();
  const t = useT();
  const color = tone === 'working' ? colors.accent : tone === 'error' ? colors.error : colors.success;
  return (
    <Text accessibilityLabel={t('native.controls.status_label', { status: text })} style={[styles.status, { color, borderColor: alpha(color, 0.4), backgroundColor: alpha(color, 0.1) }]}>
      {text}
    </Text>
  );
}

export function SmallButton({ label, accessibilityLabel, warn, disabled, onPress }: { label: string; accessibilityLabel?: string; warn?: boolean; disabled?: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.small, warn && styles.smallWarn, pressed && styles.pressed, disabled && styles.off]}
    >
      <Text style={[styles.smallText, warn && { color: colors.warning }]}>{label}</Text>
    </Pressable>
  );
}

export function Card({ live, children }: { live?: boolean; children: ReactNode }) {
  useTheme();
  return <View style={[styles.card, live && styles.cardLive]}>{children}</View>;
}

export const styles = themed(() => StyleSheet.create({
  loading: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingVertical: space.gap },
  muted: { color: colors.muted, fontSize: type.tab },
  error: { color: colors.error, fontSize: type.tab },
  hint: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.5 },
  eyebrow: { fontSize: 10, fontWeight: '600', letterSpacing: 0.4, color: colors.faint, textTransform: 'uppercase', marginTop: space.gap, paddingHorizontal: 12 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: touch,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  optionOn: { backgroundColor: colors.surfaceHover },
  bar: { position: 'absolute', left: 0, top: 6, bottom: 6, width: 3, borderRadius: 2, backgroundColor: colors.accent },
  optionText: { flex: 1, gap: 2 },
  optionTitle: { color: colors.fg, fontSize: 13, fontWeight: '600' },
  pressed: { backgroundColor: colors.surfaceHover },
  off: { opacity: 0.5 },
  status: {
    overflow: 'hidden',
    paddingHorizontal: space.gutter + 2,
    paddingVertical: 1,
    borderRadius: radius.pill,
    borderWidth: 1,
    fontSize: type.meta,
    fontWeight: '700',
  },
  small: {
    minHeight: 34,
    paddingHorizontal: space.inset,
    borderRadius: radius.row,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallWarn: { borderColor: alpha(colors.warning, 0.4) },
  smallText: { color: colors.fg, fontSize: type.tab, fontWeight: '600' },
  card: { gap: space.gutter, padding: space.inset, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  cardLive: { borderColor: alpha(colors.accent, 0.35) },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  title: { flex: 1, color: colors.fg, fontSize: type.body, fontWeight: '600' },
  meta: { color: colors.dim, fontSize: type.meta + 1 },
  pre: {
    padding: space.gap,
    borderRadius: radius.small,
    backgroundColor: colors.well,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.fg,
    fontFamily: type.monoFamily,
    fontSize: type.meta + 1,
    lineHeight: (type.meta + 1) * 1.5,
  },
  acts: { flexDirection: 'row', gap: space.gap },
}));

export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

export const message = (error: unknown): string => busyText(error) ?? (error instanceof Error ? error.message : String(error));
