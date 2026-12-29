import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { beaconOf, type Tells } from '../center/beacon';
import { useFinishedIn, type Center } from '../center/context';
import type { Letters } from '../center/live/letters';
import { messageColor } from '../center/live/names';
import type { Light } from '../center/live/traffic';
import { GROUPS } from '../center/map/groups';
import { centerSessions } from '../center/rules';
import { groupColor, tellsWords } from '../center/words';
import { useT } from '../i18n';
import type { MachineView } from '../machines/fleet';
import { alpha, colors, growthIn, touch } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico } from '../ui/Lucide';
import { usePulse } from '../ui/motion';

const BOX = 28;
const ICON = 14;
const EDGE = 1.5;
const BADGE = 13;
const BADGE_TEXT = 9;
const FADE_MS = 220;
const BEAT = { grows: 0.14, up: 450, down: 650, rests: 1300 };
const FLASH = { grows: 0.35, up: 120, down: 480 };
const SLOW = Easing.inOut(Easing.sin);

export function useTells(center: Center, machines: readonly MachineView[]): Tells {
  const finished = useFinishedIn(center.attention);
  const { group, count, moves } = useMemo(() => beaconOf(centerSessions(machines, finished)), [machines, finished]);
  return useMemo(() => ({ group, count, moves }), [group, count, moves]);
}

export interface CenterButtonProps {
  tells: Tells;
  letters?: Letters;
  shown: boolean;
  onScreen: boolean;
  thin?: boolean;
  onShow(): void;
}

export function CenterButton({ tells, letters, shown, onScreen, thin = false, onShow }: CenterButtonProps) {
  useTheme();
  const t = useT();
  const moving = !useReducedMotion() && onScreen;
  const icon = shown ? colors.petal : colors.muted;
  return (
    <Pressable
      testID="center-button"
      accessibilityRole="button"
      accessibilityLabel={tellsWords(t, tells)}
      accessibilityState={{ selected: shown }}
      onPress={onShow}
      hitSlop={thin ? THIN_SLOP : undefined}
      style={[styles.button, thin && styles.thin]}
    >
      {({ pressed }) => (
        <>
          <View style={[styles.box, shown && styles.shown, pressed && styles.pressed]}>
            <Ico name="radar" color={icon} size={ICON} />
            {letters ? <Flashes letters={letters} on={moving} /> : null}
          </View>
          <Edge tells={tells} moving={moving} />
          {tells.group === 'needs' ? (
            <View style={[styles.badge, thin && styles.thinBadge]}>
              <Text style={styles.badgeText} maxFontSizeMultiplier={growthIn(BADGE, BADGE_TEXT)}>
                {tells.count > 99 ? '99+' : String(tells.count)}
              </Text>
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

function Edge({ tells: { group, moves }, moving }: { tells: Tells; moving: boolean }) {
  const breath = usePulse(moving && moves === 'breathes');
  const beat = useBeat(moving && moves === 'beats');
  const lives = useAnimatedStyle(() => ({ opacity: breath.value, transform: [{ scale: 1 + BEAT.grows * beat.value }] }));
  return (
    <Animated.View testID="center-button-pulse" pointerEvents="none" style={[styles.edges, lives]}>
      <Layer color={colors.border} width={1} on={group === null} moving={moving} />
      {GROUPS.map((one) => (
        <Layer key={one} testID={`center-button-edge-${one}`} color={groupColor(one)} width={EDGE} on={one === group} moving={moving} />
      ))}
    </Animated.View>
  );
}

function Layer({ testID, color, width, on, moving }: { testID?: string; color: string; width: number; on: boolean; moving: boolean }) {
  const strong = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    const to = on ? 1 : 0;
    strong.value = moving ? withTiming(to, { duration: FADE_MS }) : to;
  }, [on, moving, strong]);
  const fades = useAnimatedStyle(() => ({ opacity: strong.value }));
  return <Animated.View testID={testID} style={[styles.edge, { borderWidth: width, borderColor: color }, fades]} />;
}

function useBeat(on: boolean) {
  const beat = useSharedValue(0);
  useEffect(() => {
    if (!on) {
      beat.value = withTiming(0, { duration: FADE_MS });
      return;
    }
    beat.value = withRepeat(
      withSequence(withTiming(1, { duration: BEAT.up, easing: SLOW }), withTiming(0, { duration: BEAT.down, easing: SLOW }), withDelay(BEAT.rests, withTiming(0, { duration: 0 }))),
      -1,
    );
    return () => cancelAnimation(beat);
  }, [on, beat]);
  return beat;
}

function Flashes({ letters, on }: { letters: Letters; on: boolean }) {
  useEffect(() => {
    letters.look(() => true);
    letters.watch(on);
    return () => letters.watch(false);
  }, [letters, on]);
  const newest = useSyncExternalStore(letters.subscribe, () => letters.snapshot().lights.at(-1));
  const [flash, setFlash] = useState<{ light: Light; over: boolean } | null>(null);
  if (flash && !flash.over && !on) setFlash({ ...flash, over: true });
  if (on && newest && (!flash || (flash.over && newest.id > flash.light.id))) setFlash({ light: newest, over: false });
  if (!on || !flash || flash.over) return null;
  const { light } = flash;
  return <Flash key={light.id} wait={letters.arrivesIn(light)} color={messageColor(light.message)} onOver={() => setFlash({ light, over: true })} />;
}

function Flash({ wait, color, onOver }: { wait: number; color: string; onOver(): void }) {
  const [run] = useState({ wait, onOver });
  const strong = useSharedValue(0);
  useEffect(() => {
    strong.value = withDelay(run.wait, withSequence(withTiming(1, { duration: FLASH.up }), withTiming(0, { duration: FLASH.down })));
    const timer = setTimeout(run.onOver, run.wait + FLASH.up + FLASH.down);
    return () => {
      clearTimeout(timer);
      cancelAnimation(strong);
    };
  }, [run, strong]);
  const shines = useAnimatedStyle(() => ({ opacity: strong.value, transform: [{ scale: 1 + FLASH.grows * strong.value }] }));
  return (
    <Animated.View testID="center-button-flash" style={[styles.flash, shines]}>
      <Ico name="radar" color={color} size={ICON} />
    </Animated.View>
  );
}

const THIN = 36;
const THIN_SLOP = { top: (touch - THIN) / 2, bottom: (touch - THIN) / 2 };

export const CENTER_BUTTON_WIDTH = touch;

const styles = themed(() =>
  StyleSheet.create({
    button: { width: CENTER_BUTTON_WIDTH, height: touch, alignItems: 'center', justifyContent: 'center' },
    thin: { height: THIN },
    box: { width: BOX, height: BOX, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: alpha(colors.popover, 0.8) },
    shown: { backgroundColor: colors.raised },
    pressed: { backgroundColor: colors.surfaceHover },
    edges: { position: 'absolute', width: BOX, height: BOX },
    edge: { ...StyleSheet.absoluteFill, borderRadius: 8 },
    flash: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
    badge: {
      position: 'absolute',
      top: 4,
      right: 3,
      height: BADGE,
      minWidth: BADGE,
      paddingHorizontal: 3,
      borderRadius: 7,
      backgroundColor: colors.warning,
      alignItems: 'center',
      justifyContent: 'center',
    },
    thinBadge: { top: 0 },
    badgeText: { color: colors.well, fontSize: BADGE_TEXT, fontWeight: '700', lineHeight: 11 },
  }),
);
