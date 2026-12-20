import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Ellipse, Path, Rect as SvgRect } from 'react-native-svg';

import { lookup, useT } from '../../i18n';
import { alpha, colors, island, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { appIcon } from '../palette';
import { type TapDragOptions, useTapDrag } from './Canvas';
import { GenIcon, styles as parts } from './parts';

export function useText(): (key: string, english: string, params?: Record<string, string | number>) => string {
  const t = useT();
  return (key, english, params) => {
    const text = lookup(t.language, key) ?? english;
    return params ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (params[name] == null ? whole : String(params[name]))) : text;
  };
}

export function Grab({ testID, label, style, children, ...touch }: TapDragOptions & { testID: string; label: string; style: object; children?: ReactNode }) {
  const { gesture } = useTapDrag({ ...touch, testID });
  return (
    <GestureDetector gesture={gesture}>
      <View
        testID={testID}
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={() => touch.onTap?.()}
        style={style}
      >
        {children}
      </View>
    </GestureDetector>
  );
}

const ICONS = {
  user: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', 'circle:12,7,4'],
  server: ['rect:2,2,20,8,2', 'rect:2,14,20,8,2', 'M6 6h.01M6 18h.01'],
  database: ['ellipse:12,5,9,3', 'M3 5V19A9 3 0 0 0 21 19V5', 'M3 12A9 3 0 0 0 21 12'],
  layers: [
    'm12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z',
    'm22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65',
    'm22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65',
  ],
  globe: ['circle:12,12,10', 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20', 'M2 12h20'],
  trash: ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2'],
  'arrow-left-right': ['M8 3 4 7l4 4', 'M4 7h16', 'm16 21 4-4-4-4', 'M20 17H4'],
  flag: ['M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z', 'M4 22v-7'],
  link: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
  unlink: [
    'm18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71',
    'm5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71',
    'M8 2v3M2 8h3M16 19v3M19 16h3',
  ],
  'chart-gantt': ['M10 6h8', 'M12 16h6', 'M3 3v16a2 2 0 0 0 2 2h16', 'M8 11h7'],
  plus: ['M5 12h14', 'M12 5v14'],
} as const;

export type LineIconName = keyof typeof ICONS;

export function LineIcon({ name, color: tint, size = 14 }: { name: LineIconName; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {ICONS[name].map((part, i) => {
        const [shape, args] = part.split(':');
        const n = (args ?? '').split(',').map(Number);
        if (shape === 'circle') return <Circle key={i} cx={n[0]} cy={n[1]} r={n[2]} />;
        if (shape === 'ellipse') return <Ellipse key={i} cx={n[0]} cy={n[1]} rx={n[2]} ry={n[3]} />;
        if (shape === 'rect') return <SvgRect key={i} x={n[0]} y={n[1]} width={n[2]} height={n[3]} rx={n[4]} />;
        return <Path key={i} d={part} />;
      })}
    </Svg>
  );
}

export function Badge({ tone, icon, size = 26, custom }: { tone: string; icon: LineIconName; size?: number; custom?: string }) {
  useTheme();
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: tone }]}>
      {custom && appIcon(custom) ? <GenIcon name={custom} tint={colors.popover} size={size * 0.58} /> : <LineIcon name={icon} color={colors.popover} size={size * 0.58} />}
    </View>
  );
}

export function Details({ testID, tone, icon, title, full, children }: { testID: string; tone: string; icon: LineIconName; title: string; full?: boolean; children: ReactNode }) {
  useTheme();
  return (
    <View testID={testID} style={[styles.details, full && styles.detailsFull]}>
      <View style={styles.detailsHead}>
        <Badge tone={tone} icon={icon} size={20} />
        <Text style={styles.detailsTitle} numberOfLines={1}>
          {title}
        </Text>
      </View>
      {children}
    </View>
  );
}

export function DetailsAction({ testID, icon, label, onPress, disabled }: { testID: string; icon: LineIconName; label: string; onPress: () => void; disabled?: boolean }) {
  useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && parts.disabled]}
    >
      {({ pressed }) => (
        <>
          <LineIcon name={icon} color={pressed ? colors.fg : colors.muted} size={13} />
          <Text style={[styles.actionText, pressed && { color: colors.fg }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Pills({ id, choices, current, onPick, disabled }: { id: string; choices: readonly string[]; current: string; onPick?: (choice: string) => void; disabled?: boolean }) {
  useTheme();
  return (
    <View style={styles.pills} accessibilityRole="radiogroup">
      {choices.map((choice) => {
        const on = choice === current;
        return (
          <Pressable
            key={choice}
            testID={`${id}-${choice}`}
            accessibilityRole="radio"
            accessibilityLabel={choice}
            accessibilityState={{ selected: on, disabled: !onPick || disabled }}
            disabled={!onPick || disabled}
            onPress={() => onPick?.(choice)}
            hitSlop={8}
            style={[styles.pill, on && styles.pillOn]}
          >
            <Text style={[styles.pillText, on && { color: colors.accent }]}>{choice}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function chevron(tip: { x: number; y: number }, from: { x: number; y: number }): string {
  const len = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const dx = (tip.x - from.x) / len;
  const dy = (tip.y - from.y) / len;
  const back = { x: tip.x - dx * 8, y: tip.y - dy * 8 };
  return `${back.x - dy * 4.5},${back.y + dx * 4.5} ${tip.x},${tip.y} ${back.x + dy * 4.5},${back.y - dx * 4.5}`;
}

const styles = themed(() =>
  StyleSheet.create({
    badge: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    details: { ...island(), padding: space.gap, gap: space.gutter },
    detailsFull: { position: 'absolute', left: space.inset, right: space.inset, bottom: space.inset + 52 },
    detailsHead: { flexDirection: 'row', alignItems: 'center', gap: space.gutter, minWidth: 0 },
    detailsTitle: { flex: 1, color: colors.fg, fontWeight: '600', fontSize: 12 },
    action: { flexDirection: 'row', alignItems: 'center', gap: space.gutter, minHeight: 28, paddingHorizontal: 8, borderRadius: radius.row },
    actionText: { color: colors.muted, fontSize: type.tab },
    pressed: { backgroundColor: colors.hover },
    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    pill: { minHeight: 24, justifyContent: 'center', paddingHorizontal: 6, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    pillOn: { borderColor: alpha(colors.accent, 0.6), backgroundColor: alpha(colors.accent, 0.14) },
    pillText: { color: colors.muted, fontSize: 11 },
  }),
);
