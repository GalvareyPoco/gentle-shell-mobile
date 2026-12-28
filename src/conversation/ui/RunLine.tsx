import { useContext, useEffect, useLayoutEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, cancelAnimation, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { useT } from '../../i18n';
import { colors, motion, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { PetalPulse } from '../../theme/live';
import { formatDuration } from '../display';
import { runLabel, runSummary } from '../steps';
import type { Item } from '../types';
import { ExpandedContext } from './hooks';
import { runKey } from './layout';
import { glyphTone, kindGlyph } from './StepRow';
import { themed, useTheme } from '../../theme/store';

const LEAVE = { ms: 160, rise: 10 };
const ENTER = { ms: 240, rise: 12 };
const SETTLED_MS = 1000;

const quint = (t: number) => {
  'worklet';
  return 1 - (1 - Math.min(1, t)) ** 5;
};

export function RunLine({ items, open, title }: { items: Item[]; open: boolean; title: string | null }) {
  useTheme();
  useT();
  const folds = useContext(ExpandedContext);
  const live = title !== null;
  const parts = live ? [] : runSummary(items, { start: 0, end: items.length });
  const took = live ? 0 : items.reduce((ms, i) => ms + (i.kind === 'tool' && i.durationMs != null && i.durationMs >= 50 ? i.durationMs : 0), 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title ?? parts.map(([kind, count]) => runLabel(kind, count)).join(', ')}
      accessibilityState={{ expanded: open }}
      accessibilityLiveRegion={live ? 'polite' : 'none'}
      onPress={() => folds.setAll(items.map(runKey), !open)}
      style={({ pressed }) => [styles.line, pressed && styles.pressed]}
    >
      {live ? (
        <>
          <PetalPulse />
          <TitleNow title={title} />
        </>
      ) : (
        <View style={styles.parts}>
          {parts.map(([kind, count], n) => {
            const glyph = kindGlyph(kind);
            return (
              <View key={kind} style={styles.part}>
                {n > 0 ? <Text style={styles.dot}>·</Text> : null}
                <Glyph name={glyph} color={glyphTone(glyph)} size={14} />
                <Text numberOfLines={1} style={styles.label}>
                  {runLabel(kind, count)}
                </Text>
              </View>
            );
          })}
        </View>
      )}
      {took > 0 ? <Text style={styles.time}>{formatDuration(took)}</Text> : null}
      <Glyph name={open ? 'chevron-up' : 'chevron-down'} color={colors.faint} size={12} />
    </Pressable>
  );
}

function TitleNow({ title }: { title: string }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState<{ title: string; before: string | null; changed: boolean }>({ title, before: null, changed: false });
  if (shown.title !== title) setShown({ title, before: reduced ? null : shown.title, changed: true });
  const { before, changed } = shown;

  useEffect(() => {
    if (!changed || Platform.OS !== 'ios') return;
    const timer = setTimeout(() => AccessibilityInfo.announceForAccessibilityWithOptions(title, { queue: true }), SETTLED_MS);
    return () => clearTimeout(timer);
  }, [title, changed]);

  const played = useSharedValue<number>(ENTER.ms);
  useLayoutEffect(() => {
    if (before === null) return;
    played.set(0);
    played.set(withTiming(ENTER.ms, { duration: ENTER.ms, easing: Easing.linear }));
    const timer = setTimeout(() => setShown((now) => ({ ...now, before: null })), ENTER.ms);
    return () => clearTimeout(timer);
  }, [title, before, played]);

  const glow = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    glow.set(withRepeat(withTiming(1, { duration: motion.shimmer.period / 2, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(glow);
  }, [reduced, glow]);
  const { muted, fg } = colors;
  const entering = useAnimatedStyle(() => {
    const at = quint(played.value / ENTER.ms);
    return { opacity: at, transform: [{ translateY: (1 - at) * ENTER.rise }], color: interpolateColor(glow.value, [0, 1], [muted, fg]) };
  });
  const leaving = useAnimatedStyle(() => {
    const at = quint(played.value / LEAVE.ms);
    return { opacity: 1 - at, transform: [{ translateY: -at * LEAVE.rise }] };
  });
  return (
    <View style={styles.title}>
      <Animated.Text numberOfLines={1} style={[styles.label, reduced ? null : entering]}>
        {title}
      </Animated.Text>
      {before !== null ? (
        <Animated.Text accessibilityElementsHidden importantForAccessibility="no" numberOfLines={1} style={[styles.label, styles.before, leaving]}>
          {before}
        </Animated.Text>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 36, borderRadius: 8 },
  pressed: { backgroundColor: colors.surfaceHover },
  title: { flex: 1, minWidth: 0, overflow: 'hidden' },
  before: { position: 'absolute', left: 0, right: 0, top: 0 },
  parts: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  part: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  dot: { color: colors.faint, fontSize: 13 },
  label: { color: colors.muted, fontSize: 13, flexShrink: 1 },
  time: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 11 },
}));
