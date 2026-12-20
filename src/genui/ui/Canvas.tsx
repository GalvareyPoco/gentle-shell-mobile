import { type ReactNode, useContext, useEffect, useMemo, useReducer, useState } from 'react';
import { Animated, type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  type ComposedGesture,
  GestureDetector,
  GestureHandlerRootView,
  ScrollView as GestureScrollView,
  useCompetingGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';

import { useT } from '../../i18n';
import { colors, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { DragScaleContext, type DragOptions, TOUCH_SLOP, useDrag, useDragging } from './drag';

const MIN = 0.25;
const MAX = 4;
export const CANVAS_BORDER = 1;
export const INLINE_MAX = 2;
export const FIT_ROOM = 24;
const PAN_SLOP = 6;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function fitView(content: { w: number; h: number }, view: { w: number; h: number }, floor: number, top = 0): { s: number; x: number; y: number } | null {
  const band = clamp(top, 0, Math.max(0, view.h - 1));
  const room = { w: view.w, h: view.h - band };
  if (room.w < 1 || room.h < 1) return null;
  const w = content.w + 2 * FIT_ROOM;
  const h = content.h + 2 * FIT_ROOM;
  const s = w <= 0 || h <= 0 ? 1 : clamp(Math.min(room.w / w, room.h / h), floor, 1);
  const axis = (size: number, length: number) => (length * s <= size ? size / 2 - (-FIT_ROOM + length / 2) * s : FIT_ROOM * s);
  return { s, x: axis(room.w, w), y: band + axis(room.h, h) };
}

function box<T>(value: T) {
  let v = value;
  return { get: () => v, set: (next: T) => void (v = next) };
}

interface Props {
  width: number;
  height: number;
  full?: boolean;
  label: string;
  children: ReactNode;
  fit?: boolean;
  locked?: boolean;
  overlay?: ReactNode;
  top?: ReactNode;
}

export function Canvas({ width, height, full, label, children, fit, locked, overlay, top }: Props) {
  useTheme();
  if (full)
    return (
      <ZoomPan width={width} height={height} label={label} overlay={overlay} top={top}>
        {children}
      </ZoomPan>
    );
  if (fit)
    return (
      <FitView width={width} height={height} label={label} locked={locked}>
        {children}
      </FitView>
    );
  return (
    <ScrollView horizontal style={styles.wrap} contentContainerStyle={styles.content} accessibilityLabel={label} showsHorizontalScrollIndicator>
      <View style={{ width, height }}>{children}</View>
    </ScrollView>
  );
}

export function inlineScale(width: number, available: number): number {
  if (!available || !width) return 1;
  return Math.min(available / width, INLINE_MAX);
}

function FitView({ width, height, label, locked, children }: Omit<Props, 'full' | 'fit' | 'overlay' | 'top'>) {
  const [available, setAvailable] = useState(0);
  const dragging = useDragging();
  const s = inlineScale(width, available);
  const [scale] = useState(() => box(s));
  useEffect(() => scale.set(s), [scale, s]);
  // The room inside the border: a drawing as wide as the card itself lost its right edge under it.
  const onLayout = (e: LayoutChangeEvent) => setAvailable(Math.max(0, e.nativeEvent.layout.width - 2 * CANVAS_BORDER));
  const w = width * s;
  const h = height * s;
  return (
    // Its own gesture root (a no-op under the app's): a canvas also draws outside a surface card (Markdown's Mermaid).
    <GestureHandlerRootView style={styles.wrap} onLayout={onLayout} testID="genui-canvas">
      <GestureScrollView
        horizontal
        scrollEnabled={!locked && !dragging && w > available + 1}
        contentContainerStyle={[styles.content, { minWidth: available, justifyContent: 'center' }]}
        accessibilityLabel={label}
        showsHorizontalScrollIndicator={w > available + 1}
      >
        <View style={{ width: w, height: h }}>
          <DragScaleContext.Provider value={scale.get}>
            <View testID="genui-canvas-drawing" style={{ width, height, transformOrigin: 'left top', transform: [{ scale: s }] }}>
              {children}
            </View>
          </DragScaleContext.Provider>
        </View>
      </GestureScrollView>
    </GestureHandlerRootView>
  );
}

type Translation = { translationX?: number; translationY?: number };
type Pinch = { scale?: number; focalX?: number; focalY?: number };

function zoomer(width: number, height: number) {
  const scale = new Animated.Value(1);
  const tx = new Animated.Value(0);
  const ty = new Animated.Value(0);
  let now = { s: 1, x: 0, y: 0 };
  let view = { w: 0, h: 0 };
  let size = { w: width, h: height };
  let band = 0;
  let touched = false;
  let fitted = () => {};
  let pan = { x: 0, y: 0, tx: 0, ty: 0, lastX: 0, lastY: 0 };
  let pinch: { s: number; x: number; y: number; fx: number; fy: number } | null = null;

  const apply = (s: number, x: number, y: number) => {
    now = { s, x, y };
    scale.setValue(s);
    tx.setValue(x);
    ty.setValue(y);
  };
  const fitNow = () => {
    const f = fitView(size, view, MIN, band);
    if (f) apply(f.s, f.x, f.y);
  };
  const refit = () => {
    if (touched) return;
    const before = now;
    fitNow();
    if (now !== before) fitted();
  };
  const touch = (s: number, x: number, y: number) => {
    if (s !== now.s || x !== now.x || y !== now.y) touched = true;
  };
  const rebasePan = () => {
    pan = { ...pan, x: now.x, y: now.y, tx: pan.lastX, ty: pan.lastY };
  };

  return {
    scale,
    tx,
    ty,
    fit() {
      touched = false;
      fitNow();
    },
    zoomBy(f: number) {
      const { s, x, y } = now;
      const next = clamp(s * f, MIN, MAX);
      const cx = view.w / 2;
      const cy = band + (view.h - band) / 2;
      touched = true;
      apply(next, cx - ((cx - x) * next) / s, cy - ((cy - y) * next) / s);
    },
    resize(w: number, h: number) {
      if (w === view.w && h === view.h) return;
      view = { w, h };
      refit();
    },
    settle: refit,
    onFit(f: () => void) {
      fitted = f;
    },
    setBand(bottom: number) {
      if (bottom === band) return;
      band = bottom;
      refit();
    },
    setSize(w: number, h: number) {
      if (w === size.w && h === size.h) return;
      size = { w, h };
      refit();
    },
    current: () => now.s,
    pan: {
      onActivate(e: Translation) {
        pan = { x: now.x, y: now.y, tx: 0, ty: 0, lastX: e.translationX ?? 0, lastY: e.translationY ?? 0 };
      },
      onUpdate(e: Translation) {
        pan.lastX = e.translationX ?? 0;
        pan.lastY = e.translationY ?? 0;
        if (pinch) return;
        const x = pan.x + pan.lastX - pan.tx;
        const y = pan.y + pan.lastY - pan.ty;
        touch(now.s, x, y);
        apply(now.s, x, y);
      },
    },
    pinch: {
      onActivate(e: Pinch) {
        pinch = { ...now, fx: e.focalX ?? view.w / 2, fy: e.focalY ?? view.h / 2 };
      },
      onUpdate(e: Pinch) {
        const b = pinch;
        if (!b) return;
        const s = clamp(b.s * (e.scale ?? 1), MIN, MAX);
        const fx = e.focalX ?? b.fx;
        const fy = e.focalY ?? b.fy;
        const x = fx - ((b.fx - b.x) * s) / b.s;
        const y = fy - ((b.fy - b.y) * s) / b.s;
        touch(s, x, y);
        apply(s, x, y);
      },
      onFinalize() {
        if (!pinch) return;
        pinch = null;
        rebasePan();
      },
    },
  };
}

function useStageGesture(zoom: ReturnType<typeof zoomer>): ComposedGesture {
  const pan = usePanGesture(
    useMemo(() => ({ testID: 'genui-zoom-pan', minDistance: PAN_SLOP, runOnJS: true, disableReanimated: true, ...zoom.pan }), [zoom]),
  );
  const pinch = usePinchGesture(useMemo(() => ({ testID: 'genui-zoom-pinch', runOnJS: true, disableReanimated: true, ...zoom.pinch }), [zoom]));
  return useSimultaneousGestures(pan, pinch);
}

function ZoomPan({ width, height, label, children, overlay, top }: Omit<Props, 'full' | 'fit' | 'locked'>) {
  useTheme();
  const t = useT();
  const [zoom] = useState(() => zoomer(width, height));
  const [, fitted] = useReducer((n: number) => n + 1, 0);
  useEffect(() => zoom.onFit(fitted), [zoom]);
  useEffect(() => zoom.setSize(width, height), [zoom, width, height]);
  const stage = useStageGesture(zoom);
  const onLayout = (e: LayoutChangeEvent) => zoom.resize(e.nativeEvent.layout.width, e.nativeEvent.layout.height);
  const onTop = (e: LayoutChangeEvent) => zoom.setBand(e.nativeEvent.layout.y + e.nativeEvent.layout.height);

  return (
    <GestureHandlerRootView style={styles.full} onLayout={onLayout} testID="genui-zoom">
      <GestureDetector gesture={stage}>
        <View style={styles.stage} accessibilityLabel={label} testID="genui-zoom-stage">
          <Animated.View
            testID="genui-zoom-drawing"
            onLayout={zoom.settle}
            style={{
              width,
              height,
              transformOrigin: 'left top',
              transform: [{ translateX: zoom.tx }, { translateY: zoom.ty }, { scale: zoom.scale }],
            }}
          >
            <DragScaleContext.Provider value={zoom.current}>{children}</DragScaleContext.Provider>
          </Animated.View>
        </View>
      </GestureDetector>
      {top ? (
        <View testID="genui-zoom-top" style={styles.top} pointerEvents="box-none" onLayout={onTop}>
          {top}
        </View>
      ) : null}
      {overlay}
      <View style={styles.tools}>
        <Tool label={t('genui.canvas.zoom_out')} text="−" onPress={() => zoom.zoomBy(1 / 1.4)} />
        <Tool label={t('genui.canvas.zoom_in')} text="+" onPress={() => zoom.zoomBy(1.4)} />
        <Tool label={t('native.genui.fit')} text="⤢" onPress={() => zoom.fit()} />
      </View>
    </GestureHandlerRootView>
  );
}

function Tool({ label, text, onPress }: { label: string; text: string; onPress: () => void }) {
  useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.tool} hitSlop={4}>
      <Text style={styles.toolText}>{text}</Text>
    </Pressable>
  );
}

export const useCanvasScale = () => useContext(DragScaleContext);

export interface TapDragOptions extends DragOptions {
  onTap?: () => void;
  draggable?: boolean;
  testID?: string;
}

export function useTapDrag(options: TapDragOptions): { gesture: ComposedGesture; dragging: boolean } {
  const { onTap, draggable = true, testID, ...drag } = options;
  const { gesture: pan, dragging } = useDrag({
    ...drag,
    testID: testID ? `${testID}-drag` : undefined,
    enabled: draggable && drag.enabled !== false,
  });
  const [taps] = useState(() => box<(() => void) | undefined>(onTap));
  useEffect(() => taps.set(onTap));
  const tap = useTapGesture(
    useMemo(
      () => ({
        testID: testID ? `${testID}-tap` : undefined,
        maxDistance: TOUCH_SLOP,
        runOnJS: true,
        disableReanimated: true,
        onActivate: () => taps.get()?.(),
      }),
      [taps, testID],
    ),
  );
  const gesture = useCompetingGestures(pan, tap);
  return { gesture, dragging };
}

const styles = themed(() => StyleSheet.create({
  wrap: { borderRadius: radius.row, backgroundColor: colors.well, borderWidth: CANVAS_BORDER, borderColor: colors.edge, flexGrow: 0, overflow: 'hidden' },
  content: { flexGrow: 0 },
  full: { flex: 1, overflow: 'hidden', backgroundColor: colors.well },
  stage: { flex: 1, overflow: 'hidden' },
  top: { position: 'absolute', top: space.gap, left: space.gap, right: space.gap, gap: space.gutter, alignItems: 'flex-start' },
  tools: { position: 'absolute', right: space.inset, bottom: space.inset, flexDirection: 'row', gap: space.gutter },
  tool: {
    width: 44,
    height: 44,
    borderRadius: radius.row,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.edge,
  },
  toolText: { color: colors.fg, fontSize: type.title },
}));
