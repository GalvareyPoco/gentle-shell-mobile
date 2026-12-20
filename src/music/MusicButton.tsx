import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, Modal, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions, type AppStateStatus } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';

import { useT } from '../i18n';
import type { Clock } from '../relay/clock';
import { alpha, colors, field, island, ISLAND_ROW, space, touch, type } from '../theme';
import { useStyle } from '../theme/appearance';
import { eased, usePower } from '../theme/power';
import { themed, useTheme } from '../theme/store';
import { Ico } from '../ui/Lucide';
import { Scrim } from '../ui/Scrim';
import { Slider } from '../ui/Slider';
import { MusicController, type MusicView } from './controller';
import { MusicCtl, type MusicHost } from './ctl';
import { details } from './envelope';
import { BUTTON_BARS, EQ_BARS, EQ_H, PAUSED_LEVEL, barHeight, barLevel, barSeed, buttonBar } from './equalizer';
import { MusicIcon } from './icons';

export interface MusicButtonProps {
  client: MusicHost | null;
  top: number;
  clock?: Clock;
  machine?: string;
}

const HIDDEN: MusicView = { available: null, music: null, job: null, note: null, open: false, volume: 80 };

function useMusic(client: MusicHost | null, clock?: Clock): [MusicController | null, MusicView] {
  const controller = useMemo(() => (client ? new MusicController(new MusicCtl(client), clock) : null), [client, clock]);
  useEffect(() => {
    if (!controller) return;
    controller.setForeground(AppState.currentState == null || AppState.currentState === 'active');
    const watch = AppState.addEventListener('change', (state) => controller.setForeground(state === 'active'));
    controller.start();
    return () => {
      watch.remove();
      controller.dispose();
    };
  }, [controller]);
  const subscribe = useCallback((listener: () => void) => (controller ? controller.subscribe(listener) : () => undefined), [controller]);
  const view = useSyncExternalStore(subscribe, () => controller?.view ?? HIDDEN, () => controller?.view ?? HIDDEN);
  return [controller, view];
}

function useAppActive(): boolean {
  const [state, setState] = useState<string | null>(() => AppState.currentState ?? null);
  useEffect(() => {
    const watch = AppState.addEventListener('change', (next: AppStateStatus) => setState(next));
    return () => watch?.remove();
  }, []);
  return state !== 'background' && state !== 'inactive';
}

function useMotionAllowed(): boolean {
  const reduced = useReducedMotion();
  const still = eased(useStyle().sceneMotion, usePower()) === 'still';
  const active = useAppActive();
  return active && !reduced && !still;
}

const LAP_S = 600;
function useLiveClock(moving: boolean): SharedValue<number> {
  const t = useSharedValue(0);
  useEffect(() => {
    if (!moving) return;
    t.value = 0;
    t.value = withRepeat(withTiming(LAP_S, { duration: LAP_S * 1000, easing: Easing.linear }), -1, false);
    return () => {
      cancelAnimation(t);
      t.value = 0;
    };
  }, [moving, t]);
  return t;
}

export function MusicButton({ client, top, clock, machine }: MusicButtonProps) {
  useTheme();
  const text = useT();
  const [controller, view] = useMusic(client, clock);
  const { width } = useWindowDimensions();
  const playing = view.music?.playing ?? false;
  const shown = !!controller && view.available === true;
  const buttonClock = useLiveClock(false);
  if (!controller || !shown) return null;
  const close = () => controller.setOpen(false);
  return (
    <>
      <Pressable
        testID="music-button"
        accessibilityRole="button"
        accessibilityLabel={text('native.music.title')}
        accessibilityState={{ expanded: view.open }}
        onPress={() => controller.setOpen(!view.open)}
        style={({ pressed }) => [styles.button, (pressed || view.open) && styles.buttonPressed]}
      >
        {playing ? (
          <View style={styles.bars}>
            {BUTTON_BARS.map((_, i) => (
              <ButtonBar key={i} i={i} t={buttonClock} />
            ))}
          </View>
        ) : (
          <MusicIcon name="music" color={colors.muted} size={16} />
        )}
      </Pressable>
      {view.open ? (
        <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
          <Scrim onPress={close} />
          <View pointerEvents="box-none" style={[styles.place, { top: top + touch, width: Math.min(340, width - 16) }]}>
            <View accessibilityLabel={text('native.music.title')} style={styles.island}>
              <MusicPanel controller={controller} view={view} machine={machine} />
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

function ButtonBar({ i, t }: { i: number; t: SharedValue<number> }) {
  const animated = useAnimatedStyle(() => ({ height: buttonBar(i, t.value) }));
  return <Animated.View testID="music-button-bar" style={[styles.bar, animated]} />;
}

function EqBar({ i, t }: { i: number; t: SharedValue<number> }) {
  const [seed1, seed2] = useMemo(() => [barSeed(i, 1), barSeed(i, 2)], [i]);
  const animated = useAnimatedStyle(() => {
    const level = barLevel(i, t.value, seed1, seed2);
    return { height: barHeight(level), opacity: 0.4 + 0.6 * level };
  });
  return <Animated.View testID="music-eq-bar" style={[styles.eqBar, styles.eqPlaying, animated]} />;
}

function Equalizer({ playing }: { playing: boolean }) {
  useTheme();
  const allowed = useMotionAllowed();
  const t = useLiveClock(playing && allowed);
  return (
    <View style={styles.eqWell} accessible={false} importantForAccessibility="no-hide-descendants">
      <View style={styles.eq}>
        {Array.from({ length: EQ_BARS }, (_, i) =>
          playing ? <EqBar key={i} i={i} t={t} /> : <View key={i} testID="music-eq-bar" style={[styles.eqBar, styles.eqPaused]} />,
        )}
      </View>
    </View>
  );
}

function MusicPanel({ controller, view, machine }: { controller: MusicController; view: MusicView; machine?: string }) {
  useTheme();
  const text = useT();
  const [mood, setMood] = useState('');
  const music = view.music;
  const submit = () => {
    if (controller.submitMood(mood)) setMood('');
  };
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <View style={styles.disc}>
          <MusicIcon name="music" color={colors.petal} size={14} />
        </View>
        <View style={styles.titles}>
          <Text style={styles.title} numberOfLines={1}>
            {music ? music.name : text('native.music.title')}
          </Text>
          <Text style={styles.details} numberOfLines={1}>
            {music ? details(music) : text('native.music.subtitle')}
          </Text>
        </View>
        {music ? (
          <Pressable accessibilityRole="button" accessibilityLabel={text('native.music.stop_tip')} onPress={() => controller.stop()} hitSlop={8} style={styles.ghost}>
            <Ico name="square" color={colors.muted} size={14} />
          </Pressable>
        ) : null}
      </View>
      {machine ? (
        <Text testID="music-plays-on" style={styles.playsOn} numberOfLines={1}>
          {text('native.music.plays_on', { machine })}
        </Text>
      ) : null}
      {music ? (
        <View style={styles.now}>
          <Equalizer playing={music.playing} />
          <View style={styles.controls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={music.playing ? text('native.music.pause_tip') : text('native.music.play_tip')}
              onPress={() => controller.toggle()}
              hitSlop={6}
              style={({ pressed }) => [styles.toggle, pressed && styles.togglePressed]}
            >
              <MusicIcon name={music.playing ? 'pause' : 'play'} color={colors.popover} fill={colors.popover} size={14} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={text('native.music.next_tip')} onPress={() => controller.next()} hitSlop={6} style={styles.ghost}>
              <MusicIcon name="skip-forward" color={colors.muted} size={14} />
            </Pressable>
            <View style={styles.divider} />
            <MusicIcon name="volume-2" color={colors.faint} size={14} />
            <View style={styles.slider}>
              <Slider label={text('native.music.volume_label')} value={view.volume} text={`${view.volume}%`} onChange={(value) => controller.setVolume(value)} />
            </View>
            <Text style={styles.percent}>{`${view.volume}%`}</Text>
          </View>
        </View>
      ) : (
        <View style={styles.idle}>
          <Equalizer playing={false} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={text('native.music.start')}
            accessibilityState={{ disabled: view.job !== null }}
            disabled={view.job !== null}
            onPress={() => controller.startPlayer()}
            style={({ pressed }) => [styles.start, pressed && styles.togglePressed, view.job !== null && styles.off]}
          >
            <MusicIcon name="play" color={colors.popover} fill={colors.popover} size={12} />
            <Text style={styles.startText}>{text('native.music.start')}</Text>
          </Pressable>
        </View>
      )}
      <View style={styles.moodBlock}>
        <View style={styles.field}>
          <Ico name="sparkles" color={colors.faint} size={14} />
          <TextInput
            value={mood}
            onChangeText={setMood}
            onSubmitEditing={submit}
            placeholder={text('native.music.mood.placeholder')}
            placeholderTextColor={colors.faint}
            returnKeyType="send"
            maxLength={400}
            style={styles.input}
          />
          <Pressable accessibilityRole="button" accessibilityLabel={text('native.music.mood.send')} onPress={submit} hitSlop={8} style={styles.key}>
            <Ico name="corner-down-left" color={colors.muted} size={12} />
          </Pressable>
        </View>
        <StatusLine view={view} />
      </View>
    </View>
  );
}

function StatusLine({ view }: { view: MusicView }) {
  useTheme();
  const text = useT();
  if (view.job) {
    return (
      <View style={styles.status}>
        <ActivityIndicator size="small" color={colors.accent} />
        <Text style={styles.statusText}>{view.job.kind === 'starting' ? text('native.music.job.starting') : text('native.music.job.composing', { mood: view.job.mood })}</Text>
      </View>
    );
  }
  const note = view.note;
  if (note?.kind === 'playing') return <Text style={[styles.statusText, { color: colors.success }]}>{text('native.music.now_playing', { name: note.name })}</Text>;
  if (note?.kind === 'error') return <Text style={[styles.statusText, { color: colors.danger }]}>{note.message}</Text>;
  if (note?.kind === 'waiting') return <Text style={styles.statusText}>{text('native.music.waiting')}</Text>;
  return <Text style={[styles.statusText, { color: colors.faint }]}>{text('native.music.mood.hint')}</Text>;
}

const styles = themed(() =>
  StyleSheet.create({
    button: { width: touch - 4, height: touch, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    buttonPressed: { backgroundColor: colors.surfaceHover },
    bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 12 },
    bar: { width: 2.5, borderRadius: 2, backgroundColor: colors.petal },
    place: { position: 'absolute', right: 8 },
    island: island(),
    panel: { padding: 12, gap: 12 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    disc: { width: 36, height: 36, borderRadius: ISLAND_ROW, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(colors.petal, 0.14) },
    titles: { flex: 1, minWidth: 0 },
    title: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
    details: { color: colors.muted, fontSize: type.meta + 1 },
    ghost: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    now: { gap: 12 },
    idle: { gap: 8, alignItems: 'center', paddingVertical: 8 },
    eqWell: { alignSelf: 'stretch', paddingHorizontal: 12, paddingVertical: 10, borderRadius: ISLAND_ROW, backgroundColor: colors.well },
    eq: { height: EQ_H, flexDirection: 'row', alignItems: 'center', gap: 3 },
    eqBar: { flex: 1, borderRadius: 2 },
    eqPlaying: { backgroundColor: colors.petal },
    eqPaused: { height: barHeight(PAUSED_LEVEL), backgroundColor: alpha(colors.faint, 0.5) },
    playsOn: { color: colors.faint, fontSize: type.meta + 1, marginTop: -6 },
    controls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    toggle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.petal },
    togglePressed: { backgroundColor: colors.accentActive },
    divider: { width: 1, height: 16, marginHorizontal: 4, backgroundColor: colors.border },
    slider: { flex: 1 },
    percent: { width: 34, textAlign: 'right', color: colors.faint, fontSize: type.mono - 1, fontFamily: type.monoFamily },
    start: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.petal },
    startText: { color: colors.popover, fontSize: type.tab, fontWeight: '600' },
    off: { opacity: 0.5 },
    moodBlock: { gap: 6 },
    field: { ...field(), flexDirection: 'row', alignItems: 'center', gap: space.gap },
    input: { flex: 1, minWidth: 0, color: colors.fg, fontSize: type.body, paddingVertical: 0 },
    key: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: colors.border },
    status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    statusText: { color: colors.muted, fontSize: type.meta + 1 },
  }),
);
