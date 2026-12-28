import { useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { AccessibilityInfo, AppState, Keyboard, StyleSheet, View, type AppStateStatus } from 'react-native';
import { WebView as NativeWebView, type WebViewMessageEvent } from 'react-native-webview';

import { t } from '../i18n';
import { systemClock, type Clock } from '../relay/clock';
import { readSceneMessage, sceneCall, SCENE_FONT_FAMILY, scenePage, sceneSource, type SceneCellScale, type SceneMotionId, type SceneStats } from '../scenes';
import { HARDENED_WEBVIEW, useRendererRestarts, type HardenedProps } from '../ui/SandboxedHtml';
import { current, useStyle } from './appearance';
import { colors } from './colors';
import { cssFamily } from './fonts';
import { eased, usePower } from './power';
import { type } from './tokens';
import { useTheme } from './store';

export const QUIET_MS = 5000;
export { IDLE_MS, useIdleRest } from './idle';
export const FIRST_FRAME_MS = 15_000;
export const STATS_EVERY_MS = 1000;

interface PageHandle {
  injectJavaScript(code: string): void;
}
interface PageProps extends HardenedProps {
  ref?: Ref<PageHandle>;
  source: { html: string; baseUrl?: string };
  onMessage(event: WebViewMessageEvent): void;
  javaScriptEnabled: boolean;
  focusable: boolean;
  scrollEnabled: boolean;
  overScrollMode: 'never';
  showsHorizontalScrollIndicator: boolean;
  showsVerticalScrollIndicator: boolean;
  style: object;
  containerStyle: object;
}
const WebView = NativeWebView as unknown as ComponentType<PageProps>;

export interface SceneBackdropProps {
  scene: string;
  sky?: readonly string[];
  veil?: number;
  speed?: number;
  cell?: number;
  cellScale?: SceneCellScale;
  working?: boolean;
  idle?: boolean;
  onReady?(scene: string): void;
  onStats?(stats: SceneStats): void;
  onError?(message: string): void;
  testID?: string;
  clock?: Clock;
}

export function sceneMoves({ motion, active, reduced, resting }: { motion: SceneMotionId; active: boolean; reduced: boolean; resting: boolean }): boolean {
  return motion !== 'still' && active && !reduced && !resting;
}

function useAppActive(): boolean {
  const [state, setState] = useState<string | null>(() => AppState.currentState ?? null);
  useEffect(() => {
    const watch = AppState.addEventListener('change', (next: AppStateStatus) => setState(next));
    return () => watch?.remove();
  }, []);
  return state !== 'background' && state !== 'inactive';
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => live && setReduced(on), () => undefined);
    const watch = AccessibilityInfo.addEventListener('reduceMotionChanged', (on: boolean) => setReduced(on));
    return () => {
      live = false;
      watch?.remove();
    };
  }, []);
  return reduced;
}

function useKeyboardUp(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setUp(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setUp(false));
    return () => {
      show?.remove();
      hide?.remove();
    };
  }, []);
  return up;
}

function useWorkRest(busy: boolean, clock: Clock): boolean {
  const [quiet, setQuiet] = useState(false);
  const was = useRef(busy);
  useEffect(() => {
    const ended = was.current && !busy;
    was.current = busy;
    if (!ended) return;
    setQuiet(true);
    const timer = clock.setTimeout(() => setQuiet(false), QUIET_MS);
    return () => clock.clearTimeout(timer);
  }, [busy, clock]);
  return busy || quiet;
}

function sceneTheme(): Record<string, string | boolean> {
  return { bg: colors.bg, text: colors.fg, muted: colors.muted, accent: colors.accent, info: colors.info, success: colors.success, warning: colors.warning, danger: colors.danger, light: current.light };
}

function glyphFamily(): string {
  return type.monoFamily === 'monospace' ? `"${SCENE_FONT_FAMILY}", monospace` : cssFamily(type.monoFamily);
}

function pageKey(scene: string, sky: readonly string[], veil: number, speed: number, cell: number, cellScale: SceneCellScale): string {
  return JSON.stringify([scene, sceneTheme(), glyphFamily(), sky, veil, speed, cell, cellScale]);
}

const NO_SKY: readonly string[] = [];

export function SceneBackdrop({ scene, sky = NO_SKY, veil = 0, speed = 1, cell = 22, cellScale: told, working = false, idle = false, onReady, onStats, onError, testID = 'scene-backdrop', clock = systemClock }: SceneBackdropProps) {
  useTheme();
  const style = useStyle();
  const cellScale = told ?? style.sceneScale;
  const active = useAppActive();
  const reduced = useReducedMotion();
  const keyboardUp = useKeyboardUp();
  const resting = useWorkRest(!style.animateWhileWorking && (working || keyboardUp), clock) || idle;
  const motion = eased(style.sceneMotion, usePower());
  const moving = sceneMoves({ motion, active, reduced, resting });
  const shown = style.decorations === 'shown';

  const key = pageKey(scene, sky, veil, speed, cell, cellScale);
  const [made, setMade] = useState<{ key: string; html: string | null } | null>(null);
  let html: string | null = null;
  if (made?.key === key) html = made.html;
  else {
    const code = sceneSource(scene);
    html = code === null ? null : scenePage({ name: scene, code, theme: sceneTheme(), motion, moving, speed, cell, cellScale, fontFamily: glyphFamily(), sky, veil });
    setMade({ key, html });
  }

  const page = useRef<PageHandle>(null);
  const { generation, guard, gaveUp, onDeath } = useRendererRestarts();
  const heard = useRef({ ready: false, error: false, framed: false, statsAt: -Infinity });
  const [loads, setLoads] = useState(0);
  const latest = useRef({ motion, moving, onReady, onStats, onError });
  useEffect(() => {
    latest.current = { motion, moving, onReady, onStats, onError };
  });

  useEffect(() => {
    if (heard.current.ready) page.current?.injectJavaScript(sceneCall({ type: 'set', motion, moving }));
  }, [motion, moving]);
  useEffect(() => {
    heard.current = { ready: false, error: false, framed: false, statsAt: -Infinity };
  }, [generation, shown, html]);

  const toldGaveUp = useRef(false);
  useEffect(() => {
    if (!gaveUp || toldGaveUp.current) return;
    toldGaveUp.current = true;
    latest.current.onError?.(t('native.scene.gave_up'));
  }, [gaveUp]);

  const running = shown && html !== null && !gaveUp;
  useEffect(() => {
    if (!running || !active || heard.current.framed || heard.current.error) return;
    const timer = clock.setTimeout(() => {
      if (heard.current.framed || heard.current.error) return;
      heard.current.error = true;
      latest.current.onError?.(t('native.scene.no_frame', { seconds: FIRST_FRAME_MS / 1000 }));
    }, FIRST_FRAME_MS);
    return () => clock.clearTimeout(timer);
  }, [running, active, generation, html, loads, clock]);

  if (!running) return null;

  const onMessage = (event: WebViewMessageEvent) => {
    const message = readSceneMessage(event.nativeEvent.data);
    const now = latest.current;
    if (!message || heard.current.error) return;
    if (message.type === 'ready') {
      if (heard.current.ready || message.scene !== scene) return;
      heard.current.ready = true;
      page.current?.injectJavaScript(sceneCall({ type: 'set', motion: now.motion, moving: now.moving }));
      now.onReady?.(message.scene);
    } else if (message.type === 'stats') {
      const at = clock.now();
      if (!heard.current.ready || at - heard.current.statsAt < STATS_EVERY_MS) return;
      heard.current.statsAt = at;
      heard.current.framed = true;
      now.onStats?.({ frames: message.frames, average: message.average, worst: message.worst, totalAverage: message.totalAverage, totalWorst: message.totalWorst, interval: message.interval });
    } else {
      heard.current.error = true;
      now.onError?.(message.message);
    }
  };

  return (
    <View testID={testID} style={StyleSheet.absoluteFill} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <WebView
        key={generation}
        ref={page}
        {...HARDENED_WEBVIEW}
        source={{ html: html!, baseUrl: '' }}
        javaScriptEnabled
        onShouldStartLoadWithRequest={guard.shouldStart}
        onLoadStart={() => {
          guard.onLoadStart();
          setLoads((n) => n + 1);
        }}
        onLoadEnd={guard.onLoadEnd}
        onContentProcessDidTerminate={onDeath}
        onRenderProcessGone={onDeath}
        onMessage={onMessage}
        focusable={false}
        scrollEnabled={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        style={styles.page}
        containerStyle={styles.page}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
});
