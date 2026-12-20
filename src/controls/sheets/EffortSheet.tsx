import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedProps, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { t, textOr, useT } from '../../i18n';
import { effortGlyph } from '../../conversation/display';
import type { KeyValueStorage } from '../../machines/store';
import { alpha, colors, type } from '../../theme';
import { setStyle, useStyle } from '../../theme/appearance';
import { springCurve } from '../../theme/motion';
import { Segmented } from '../../ui/Segmented';
import { ControlGlyph } from '../ControlGlyph';
import { IslandSheet } from '../IslandSheet';
import { playSurge } from '../surge';
import { useWriteCancel } from '../useWriteCancel';
import { isRefusal, type SessionControls } from '../controls';
import { ErrorText, Loading, message } from './parts';
import { themed, useTheme } from '../../theme/store';

const ARect = Animated.createAnimatedComponent(Rect);

const EFFORT_PAD = 16;
const TRACK_H = 40;
const INSET = 3;
const KNOB = TRACK_H - 2 * INSET;
const DEFAULT_TRACK = 320 - 2 * EFFORT_PAD - 2;
export const EFFORT_MOTION = 420;
const DRAG_SLOP = 8;
const SPARKLES: [number, number, number, number][] = [
  [0.07, 13, 2, 0.1],
  [0.12, 25, 3, 0.55],
  [0.18, 9, 2, 0.8],
  [0.24, 21, 2, 0.3],
  [0.3, 14, 3, 0.65],
  [0.37, 27, 2, 0.05],
  [0.43, 8, 2, 0.45],
  [0.49, 18, 3, 0.9],
  [0.55, 28, 2, 0.2],
  [0.61, 11, 2, 0.7],
  [0.67, 22, 3, 0.35],
  [0.72, 7, 2, 0.85],
  [0.78, 16, 2, 0.15],
  [0.84, 26, 3, 0.6],
  [0.9, 12, 2, 0.4],
  [0.95, 20, 2, 0.95],
];

const KNOWN = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

export const effortCopy = (level: string): { title: string; detail: string } =>
  KNOWN.has(level)
    ? { title: textOr(`session.picker.effort.${level}.title`, level), detail: textOr(`session.picker.effort.${level}.detail`, '') }
    : { title: t('session.picker.effort.other.title'), detail: t('session.picker.effort.other.detail') };
export const effortName = (level: string): string => (KNOWN.has(level) ? textOr(`session.picker.effort.${level}.name`, level) : level);
export const effortShort = (level: string): string => (KNOWN.has(level) ? textOr(`session.picker.effort.${level}.short`, level) : level);

export function effortGeometry(levels: readonly string[], level: string, width: number) {
  const index = Math.max(0, levels.indexOf(level));
  const fraction = levels.length < 2 ? 0 : index / (levels.length - 1);
  const span = width - 2 * INSET - KNOB;
  const stops = levels.map((_, i) => INSET + KNOB / 2 + span * (levels.length < 2 ? 0 : i / (levels.length - 1)));
  return { index, fraction, stops, knobLeft: INSET + span * fraction, fill: 2 * INSET + KNOB + span * fraction };
}

export function effortFillWidth(span: number, glide: number): number {
  'worklet';
  return 2 * INSET + KNOB + span * glide;
}

export function effortKnobLeft(span: number, glide: number): number {
  'worklet';
  return INSET + span * glide;
}

export function effortGlide(from: number, to: number, t: number): number {
  'worklet';
  return from + (to - from) * springCurve(t);
}

export function effortStopAt(stops: readonly number[], x: number): number {
  for (let i = 0; i + 1 < stops.length; i++) if (x < (stops[i] + stops[i + 1]) / 2) return i;
  return Math.max(0, stops.length - 1);
}

/** The app's storage, loaded when used (as Appearance loads it): AsyncStorage's native module isn't there under some tests. */
function appStorage(): KeyValueStorage {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('../../machines/asyncStorage') as typeof import('../../machines/asyncStorage')).appStorage;
}

function deep(hex: string): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const s2 = s * 0.7;
  const l2 = l * 0.32;
  const c = (1 - Math.abs(2 * l2 - 1)) * s2;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l2 - c / 2;
  const [r2, g2, b2] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${to(r2)}${to(g2)}${to(b2)}`;
}

export function EffortSheet({ controls, current, onClose }: { controls: SessionControls; current: string | null; onClose(): void }) {
  useTheme();
  const tr = useT();
  const [levels, setLevels] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [level, setLevel] = useState(current ?? '');
  const cancel = useWriteCancel();
  const [width, setWidth] = useState(DEFAULT_TRACK);
  const reduced = useReducedMotion();
  const hidden = useStyle().hideThinking;

  useEffect(() => {
    let live = true;
    controls.listLevels().then(
      (list) => live && setLevels(list),
      (e: unknown) => live && !isRefusal(e) && setError(message(e)),
    );
    return () => {
      live = false;
    };
  }, [controls]);

  // A fast drag sends a pick per stop: only the latest one's answer counts.
  const latest = useRef(0);
  const taken = useRef({ seq: 0, level: current ?? '' });
  const pick = async (next: string) => {
    if (next === level) return;
    const seq = ++latest.current;
    setLevel(next);
    setError('');
    try {
      await controls.setLevel(next, cancel());
    } catch (e) {
      if (seq !== latest.current) return;
      setLevel(taken.current.level);
      setError(message(e));
      return;
    }
    if (seq > taken.current.seq) taken.current = { seq, level: next };
    if (seq !== latest.current) return;
    playSurge(next);
  };
  // The drag reads the newest `pick` (and its `level`), not the one of the render it began in.
  const pickNow = useRef(pick);
  useEffect(() => {
    pickNow.current = pick;
  });

  const showThinking = (show: boolean) => {
    setStyle(appStorage(), { hideThinking: !show }).catch((e: unknown) => setError(message(e)));
  };

  const shape = levels?.length ? effortGeometry(levels, level, width) : null;
  const span = width - 2 * INSET - KNOB;

  const from = useSharedValue(shape?.fraction ?? 0);
  const to = useSharedValue(shape?.fraction ?? 0);
  const step = useSharedValue(1);
  const fraction = shape?.fraction ?? 0;
  const placed = useRef(false);
  const ready = shape !== null;
  useEffect(() => {
    if (!ready) return;
    if (!placed.current) {
      placed.current = true;
      cancelAnimation(step);
      from.value = fraction;
      to.value = fraction;
      step.value = 1;
      return;
    }
    if (to.value === fraction) return;
    from.value = effortGlide(from.value, to.value, step.value);
    to.value = fraction;
    cancelAnimation(step);
    step.value = 0;
    step.value = reduced ? 1 : withTiming(1, { duration: EFFORT_MOTION, easing: Easing.linear });
  }, [ready, fraction, reduced, from, to, step]);
  // One glided value moves the fill, its gradient and the knob, so the fill always ends 3 px past
  // the knob.
  const glided = useDerivedValue(() => effortGlide(from.value, to.value, step.value));
  const fillStyle = useAnimatedStyle(() => ({ width: effortFillWidth(span, glided.value) }), [span]);
  const knobStyle = useAnimatedStyle(() => ({ left: effortKnobLeft(span, glided.value) }), [span]);
  const paintProps = useAnimatedProps(() => ({ width: effortFillWidth(span, glided.value) }), [span]);

  const track = useRef<React.ComponentRef<typeof View>>(null);
  const trackX = useRef(0);
  const drag = useRef({ x0: 0, y0: 0, last: '' });
  const stopsNow = useRef<{ levels: string[]; stops: number[] }>({ levels: [], stops: [] });
  const stops = shape?.stops;
  useEffect(() => {
    stopsNow.current = { levels: levels ?? [], stops: stops ?? [] };
  }, [levels, stops]);
  const measure = useCallback(() => {
    track.current?.measure?.((_x: number, _y: number, _w: number, _h: number, pageX: number) => {
      if (typeof pageX === 'number' && Number.isFinite(pageX)) trackX.current = pageX;
    });
  }, []);
  const dragTo = (e: GestureResponderEvent) => {
    const { levels: list, stops } = stopsNow.current;
    if (!stops.length) return;
    const next = list[effortStopAt(stops, e.nativeEvent.pageX - trackX.current)];
    if (next === undefined || next === drag.current.last) return;
    drag.current.last = next;
    void pickNow.current(next);
  };
  const dragHandlers = {
    // Every touch on the track: where it began. It never claims the touch here, so a tap reaches its stop.
    onStartShouldSetResponderCapture: (e: GestureResponderEvent) => {
      drag.current = { x0: e.nativeEvent.pageX, y0: e.nativeEvent.pageY, last: level };
      measure();
      return false;
    },
    onMoveShouldSetResponderCapture: (e: GestureResponderEvent) => {
      const dx = e.nativeEvent.pageX - drag.current.x0;
      const dy = e.nativeEvent.pageY - drag.current.y0;
      return Math.abs(dx) > DRAG_SLOP && Math.abs(dx) > Math.abs(dy);
    },
    onResponderGrant: dragTo,
    onResponderMove: dragTo,
    onResponderTerminationRequest: () => false,
    onResponderRelease: () => undefined,
    onResponderTerminate: () => undefined,
  };

  const wine = deep(colors.petal);
  const copy = effortCopy(level);
  const header = (
    <View style={styles.header}>
      <ControlGlyph name={effortGlyph(level)} color={colors.petal} size={14} />
      <Text style={styles.label}>{tr('session.picker.effort').toUpperCase()}</Text>
      <View style={styles.spacer} />
      <Text testID="effort-level" style={styles.level}>
        {effortName(level)}
      </Text>
    </View>
  );
  return (
    <IslandSheet title={tr('session.picker.effort')} header={header} onClose={onClose}>
      <View style={styles.card}>
        <View style={styles.copy}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.detail}>{copy.detail}</Text>
        </View>
        {!levels && !error ? <Loading>{tr('native.controls.loading_levels')}</Loading> : null}
        {levels && shape ? (
          <>
            <View
              ref={track}
              testID="effort-track"
              style={styles.track}
              onLayout={(e: LayoutChangeEvent) => {
                setWidth(e.nativeEvent.layout.width);
                measure();
              }}
              {...dragHandlers}
            >
              <Svg width={width} height={TRACK_H} style={styles.paint} pointerEvents="none">
                <Defs>
                  <LinearGradient id="effort" x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0" stopColor={wine} />
                    <Stop offset="1" stopColor={colors.petal} />
                  </LinearGradient>
                </Defs>
                <ARect x={0} y={0} width={shape.fill} height={TRACK_H} rx={TRACK_H / 2} ry={TRACK_H / 2} fill="url(#effort)" animatedProps={paintProps} />
              </Svg>
              {/* The fill's own rounded clip keeps the sparkles inside it, so more show the higher the effort. */}
              <Animated.View testID="effort-fill" pointerEvents="none" style={[styles.fill, fillStyle]}>
                {SPARKLES.map(([x, y, size, phase], i) => (
                  <Sparkle key={i} index={i} left={x * width} top={y} size={size} phase={phase} still={reduced} />
                ))}
              </Animated.View>
              <Animated.View
                testID="effort-knob"
                style={[styles.knob, { shadowColor: colors.petal, shadowOpacity: 0.2 + 0.4 * shape.fraction, elevation: 2 + Math.round(6 * shape.fraction) }, knobStyle]}
              >
                <ControlGlyph name={effortGlyph(level)} color={wine} size={12} />
              </Animated.View>
              {levels.map((l, i) => {
                const left = i === 0 ? 0 : (shape.stops[i - 1] + shape.stops[i]) / 2;
                const right = i + 1 === levels.length ? width : (shape.stops[i] + shape.stops[i + 1]) / 2;
                return (
                  <Pressable
                    key={l}
                    accessible={false}
                    importantForAccessibility="no"
                    testID={`effort-stop-${l}`}
                    onPress={() => void pick(l)}
                    style={[styles.zone, { left, width: right - left }]}
                  />
                );
              })}
            </View>
            <View style={[styles.labels, { width }]}>
              {levels.map((l, i) => {
                const on = l === level;
                return (
                  <Pressable
                    key={l}
                    accessibilityRole="button"
                    accessibilityLabel={on ? `${effortName(l)}, ${tr('sessions.row.current')}` : effortName(l)}
                    accessibilityState={{ selected: on }}
                    onPress={() => void pick(l)}
                    hitSlop={{ top: 10, bottom: 10 }}
                    style={[styles.stopLabel, { left: shape.stops[i] - 22 }]}
                  >
                    <Text style={[styles.short, { color: on ? colors.petal : colors.faint }]}>{effortShort(l)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}
        {error ? <ErrorText>{error}</ErrorText> : null}
        <View style={styles.thinking}>
          <View style={styles.thinkingText}>
            <Text style={styles.thinkingLabel}>{tr('session.picker.effort.thinking.label')}</Text>
            <Text style={styles.thinkingHint}>{tr('session.picker.effort.thinking.hint')}</Text>
          </View>
          <Segmented<'hide' | 'show'>
            label={tr('session.picker.effort.thinking.label')}
            segments={[
              { value: 'hide', label: tr('session.picker.effort.thinking.hide') },
              { value: 'show', label: tr('session.picker.effort.thinking.show') },
            ]}
            value={hidden ? 'hide' : 'show'}
            onChange={(v) => showThinking(v === 'show')}
          />
        </View>
      </View>
    </IslandSheet>
  );
}

function Sparkle({ index, left, top, size, phase, still }: { index: number; left: number; top: number; size: number; phase: number; still: boolean }) {
  const turn: SharedValue<number> = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    turn.value = withRepeat(withTiming(1, { duration: 1400 + (index % 5) * 260, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(turn);
  }, [still, index, turn]);
  const twinkle = useAnimatedStyle(() => ({ opacity: 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(2 * Math.PI * (turn.value + phase))) }), [phase]);
  return <Animated.View testID={`effort-sparkle-${index}`} style={[styles.sparkle, { left, top, width: size, height: size }, twinkle]} />;
}

export function sparkleOf(petal: string): string {
  const n = parseInt(petal.slice(1, 7), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const hue = (h * 60 + 360) % 360;
  const c = (1 - Math.abs(2 * 0.93 - 1)) * 0.9;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = 0.93 - c / 2;
  const [r1, g1, b1] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return `#${[r1, g1, b1].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

const styles = themed(() => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 2 },
  label: { color: colors.faint, fontSize: 10, fontWeight: '600', letterSpacing: 0.4 },
  spacer: { flex: 1 },
  level: { color: colors.muted, fontFamily: type.monoFamily, fontSize: 11 },
  card: { gap: 12, paddingHorizontal: EFFORT_PAD - 12, paddingBottom: 4 },
  copy: { alignItems: 'center', gap: 2 },
  title: { color: colors.petal, fontSize: 17, fontWeight: '600' },
  detail: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  track: { height: TRACK_H, borderRadius: TRACK_H / 2, backgroundColor: colors.well },
  paint: { position: 'absolute', left: 0, top: 0 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: TRACK_H / 2, overflow: 'hidden' },
  sparkle: { position: 'absolute', backgroundColor: alpha(sparkleOf(colors.accent), 0.92) },
  knob: {
    position: 'absolute',
    top: INSET,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fg,
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 9,
  },
  zone: { position: 'absolute', top: 0, bottom: 0 },
  labels: { height: 16, position: 'relative' },
  stopLabel: { position: 'absolute', top: 0, width: 44, alignItems: 'center' },
  short: { fontFamily: type.monoFamily, fontSize: 10.5 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 4 },
  thinkingText: { flex: 1, minWidth: 0, gap: 2 },
  thinkingLabel: { color: colors.fg, fontSize: 12 },
  thinkingHint: { color: colors.faint, fontSize: 12 },
}));
