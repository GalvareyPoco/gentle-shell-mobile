import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { faceOf, FLASH, useFlash, type Face, type Flashing, type Tells } from '../center/beacon';
import { useT } from '../i18n';
import { alpha, colors, growthIn, touch } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico } from '../ui/Lucide';
import { workColor } from '../ui/states';
import { usePulse } from '../ui/motion';

const BOX = 28;
const ICON = 14;
const EDGE = 1.5;
const BADGE = 13;
const BADGE_TEXT = 9;
const FADE_MS = 220;
const BEAT = { grows: 0.14, up: 450, down: 650, rests: 1300 };
const FLASH_GROWS = 0.35;
const SLOW = Easing.inOut(Easing.sin);

export interface CenterButtonProps {
  tells: Tells;
  letters?: Flashing;
  shown: boolean;
  onScreen: boolean;
  thin?: boolean;
  onShow(): void;
}

export function CenterButton({ tells, letters, shown, onScreen, thin = false, onShow }: CenterButtonProps) {
  useTheme();
  const t = useT();
  const moving = !useReducedMotion() && onScreen;
  const { label, number, edges } = faceOf(t, tells);
  const icon = shown ? colors.petal : colors.muted;
  return (
    <Pressable
      testID="center-button"
      accessibilityRole="button"
      accessibilityLabel={label}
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
          <Edge edges={edges} moves={moving ? tells.moves : null} moving={moving} />
          {number ? (
            <View style={[styles.badge, thin && styles.thinBadge]}>
              <Text style={styles.badgeText} maxFontSizeMultiplier={growthIn(BADGE, BADGE_TEXT)}>
                {number}
              </Text>
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

function Edge({ edges, moves, moving }: Pick<Face, 'edges'> & Pick<Tells, 'moves'> & { moving: boolean }) {
  const breath = usePulse(moves === 'breathes');
  const beat = useBeat(moves === 'beats');
  const lives = useAnimatedStyle(() => ({ opacity: breath.value, transform: [{ scale: 1 + BEAT.grows * beat.value }] }));
  return (
    <Animated.View testID="center-button-pulse" pointerEvents="none" style={[styles.edges, lives]}>
      <Layer color={colors.border} width={1} on={!edges.some(({ on }) => on)} moving={moving} />
      {edges.map(({ group, color, on }) => (
        <Layer key={group} testID={`center-button-edge-${group}`} color={color} width={EDGE} on={on} moving={moving} />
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

function Flashes({ letters, on }: { letters: Flashing; on: boolean }) {
  const flash = useFlash(letters, on);
  return flash && <Flash key={flash.id} {...flash} />;
}

function Flash({ wait, color }: { wait: number; color: string }) {
  const [delay] = useState(wait);
  const strong = useSharedValue(0);
  useEffect(() => {
    strong.value = withDelay(delay, withSequence(withTiming(1, { duration: FLASH.up }), withTiming(0, { duration: FLASH.down })));
    return () => cancelAnimation(strong);
  }, [delay, strong]);
  const shines = useAnimatedStyle(() => ({ opacity: strong.value, transform: [{ scale: 1 + FLASH_GROWS * strong.value }] }));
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
      backgroundColor: workColor('needs'),
      alignItems: 'center',
      justifyContent: 'center',
    },
    thinBadge: { top: 0 },
    badgeText: { color: colors.well, fontSize: BADGE_TEXT, fontWeight: '700', lineHeight: 11 },
  }),
);
