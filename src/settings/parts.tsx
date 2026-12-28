import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { alpha, colors, radius, space, type } from '../theme';
import { Spinner } from '../ui/motion';
import { themed, useTheme } from '../theme/store';

export type Tone = 'info' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, string> = themed(() => ({ info: colors.info, success: colors.success, warning: colors.warning, danger: colors.danger }));

export function Note({ tone, children }: { tone: Tone; children: string }) {
  useTheme();
  return (
    <View style={[styles.note, { backgroundColor: alpha(TONES[tone], 0.1), borderColor: alpha(TONES[tone], 0.35) }]}>
      <Text accessibilityRole={tone === 'danger' ? 'alert' : undefined} style={[styles.noteText, { color: tone === 'info' ? colors.muted : TONES[tone] }]}>
        {children}
      </Text>
    </View>
  );
}

export function Chip({ label, tone }: { label: string; tone: Tone }) {
  useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: alpha(TONES[tone], 0.14) }]}>
      <Text style={[styles.chipText, { color: TONES[tone] }]}>{label}</Text>
    </View>
  );
}

export function Setting({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  useTheme();
  return (
    <View style={styles.setting}>
      <View style={styles.settingText}>
        <Text style={styles.settingLabel}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <View style={styles.control}>{children}</View>
    </View>
  );
}

export function Switch({ label, value, pending, disabled, onChange }: { label: string; value: boolean; pending?: boolean; disabled?: boolean; onChange(value: boolean): void }) {
  useTheme();
  const off = disabled || pending;
  return (
    <View style={styles.inline}>
      {pending ? <Spinner color={colors.muted} size={12} /> : null}
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityState={{ checked: value, disabled: !!off, busy: !!pending }}
        disabled={off}
        onPress={() => onChange(!value)}
        hitSlop={10}
        style={[styles.track, value && styles.trackOn, off && styles.dim]}
      >
        <View style={[styles.knob, value && styles.knobOn]} />
      </Pressable>
    </View>
  );
}

export function Choice<T extends string>({ label, options, value, pending, disabled, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T | null; pending?: boolean; disabled?: boolean; onChange(value: T): void }) {
  useTheme();
  const off = disabled || pending;
  return (
    <View style={styles.inline}>
      {pending ? <Spinner color={colors.muted} size={12} /> : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.segments, off && styles.dim]}>
        {options.map((o) => {
          const chosen = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityState={{ selected: chosen, disabled: !!off }}
              disabled={off}
              onPress={() => !chosen && onChange(o.value)}
              hitSlop={{ top: 6, bottom: 6 }}
              style={[styles.segment, chosen && styles.chosen]}
            >
              <Text style={[styles.segmentText, chosen && styles.chosenText]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  useTheme();
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.rowLabel} numberOfLines={2}>
        {label}
      </Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  note: { borderWidth: 1, borderRadius: radius.row, paddingHorizontal: space.inset, paddingVertical: space.gap, marginTop: space.gap },
  noteText: { fontSize: 12, lineHeight: 17 },
  chip: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  chipText: { fontSize: 11, fontWeight: '600' },
  setting: { flexDirection: 'row', alignItems: 'center', gap: space.inset, paddingVertical: space.gap, borderTopWidth: 1, borderTopColor: colors.border },
  settingText: { flex: 1, gap: 2 },
  settingLabel: { color: colors.fg, fontSize: type.body },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  control: { flexShrink: 0 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  track: { width: 40, height: 24, borderRadius: 12, padding: 2, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  trackOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  knob: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.muted },
  knobOn: { alignSelf: 'flex-end', backgroundColor: colors.onAccent },
  dim: { opacity: 0.6 },
  segments: { flexDirection: 'row', padding: 2, gap: 2, borderRadius: radius.row, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border },
  segment: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 10, borderRadius: radius.row - 2 },
  chosen: { backgroundColor: colors.raised },
  segmentText: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  chosenText: { color: colors.fg },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.inset, paddingVertical: space.gap, borderTopWidth: 1, borderTopColor: colors.border },
  rowLabel: { width: '38%', color: colors.muted, fontSize: type.body },
  rowValue: { flex: 1, color: colors.fg, fontSize: 12, fontFamily: type.monoFamily },
}));
