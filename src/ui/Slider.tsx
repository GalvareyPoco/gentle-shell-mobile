import { useRef, useState } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { colors } from '../theme';
import { themed, useTheme } from '../theme/store';

export interface SliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  text: string;
  disabled?: boolean;
  onChange(value: number): void;
}

const THUMB = 18;
const TAP = 6;

export function Slider({ label, value, min = 0, max = 100, step = 1, text, disabled = false, onChange }: SliderProps) {
  useTheme();
  const [width, setWidth] = useState(0);
  const touch = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  const pick = (x: number) => {
    if (disabled || width <= THUMB) return;
    const share = Math.min(1, Math.max(0, (x - THUMB / 2) / (width - THUMB)));
    const next = Math.round((min + share * (max - min)) / step) * step;
    onChange(Math.min(max, Math.max(min, next)));
  };
  const moved = (e: GestureResponderEvent) => {
    const start = touch.current;
    return start ? { dx: e.nativeEvent.pageX - start.x, dy: e.nativeEvent.pageY - start.y } : null;
  };
  const onAction = (event: AccessibilityActionEvent) => {
    if (disabled) return;
    const by = event.nativeEvent.actionName === 'increment' ? step : event.nativeEvent.actionName === 'decrement' ? -step : 0;
    if (by !== 0) onChange(Math.min(max, Math.max(min, value + by)));
  };
  const share = max > min ? (Math.min(max, Math.max(min, value)) - min) / (max - min) : 0;
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value, text }}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={onAction}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      hitSlop={8}
      style={[styles.slider, disabled && styles.off]}
      onStartShouldSetResponder={() => !disabled}
      onResponderGrant={(e) => {
        touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, dragging: false };
      }}
      onResponderMove={(e) => {
        const d = moved(e);
        if (!d || !touch.current) return;
        if (!touch.current.dragging && Math.abs(d.dx) >= TAP && Math.abs(d.dx) > Math.abs(d.dy)) touch.current.dragging = true;
        if (touch.current.dragging) pick(e.nativeEvent.locationX);
      }}
      onResponderRelease={(e) => {
        const d = moved(e);
        const dragging = touch.current?.dragging ?? false;
        touch.current = null;
        if (d && !dragging && Math.abs(d.dx) < TAP && Math.abs(d.dy) < TAP) pick(e.nativeEvent.locationX);
      }}
      // A vertical drag goes to the page's scroll; a sideways one stays here.
      onResponderTerminationRequest={() => !(touch.current?.dragging ?? false)}
      onResponderTerminate={() => {
        touch.current = null;
      }}
    >
      <View style={styles.track} pointerEvents="none">
        <View style={[styles.fill, { width: `${share * 100}%` }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: share * Math.max(0, width - THUMB) }]} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  slider: { height: 32, justifyContent: 'center' },
  off: { opacity: 0.5 },
  track: { height: 6, borderRadius: 3, marginHorizontal: THUMB / 2, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.accent },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: colors.fg, borderWidth: 2, borderColor: colors.accent },
}));
