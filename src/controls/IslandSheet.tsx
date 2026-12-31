import { useEffect, useMemo, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { useT } from '../i18n';
import { colors, island, motion, space } from '../theme';
import { Glyph } from '../theme/Glyph';
import { PopIn } from '../theme/live';
import { useBarRoom } from '../ui/AboveBar';
import { useKeyboardLift } from '../ui/keyboard';
import { useSheetWidth } from '../ui/sheetWidth';
import { useBackClose } from '../ui/useBackClose';
import { themed, useTheme } from '../theme/store';

export interface IslandSheetProps {
  title: string;
  label?: string;
  closeLabel?: string;
  header?: ReactNode;
  pinned?: ReactNode;
  onClose(): void;
  children: ReactNode;
}

function Scrim({ onPress }: { onPress(): void }) {
  useTheme();
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) t.value = withTiming(1, { duration: motion.scrim.duration, easing: Easing.bezier(0.22, 1, 0.36, 1) });
  }, [reduced, t]);
  const animated = useAnimatedStyle(() => ({ opacity: t.value }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, reduced ? null : animated]}>
      <Pressable accessibilityElementsHidden importantForAccessibility="no" onPress={onPress} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

const EDGE = 12;
const TOP_ROOM = 56;

export function IslandSheet({ title, label, closeLabel, header, pinned, onClose, children }: IslandSheetProps) {
  useTheme();
  const t = useT();
  useBackClose(onClose);
  const width = useSheetWidth();
  const rest = useBarRoom();
  const animate = useMemo(() => ({ ride: { edge: EDGE, room: TOP_ROOM, share: 0.8, rest } }), [rest]);
  const { style: ride } = useKeyboardLift({ animate });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Scrim onPress={onClose} />
      <Animated.View testID="island-place" pointerEvents="box-none" style={[styles.place, ride]}>
      <PopIn testID="sheet-frame" style={[styles.fill, width]}>
        <View accessibilityLabel={label ?? t('native.ui.sheet_named', { title })} style={styles.island}>
          <View style={styles.header}>
            {header ? (
              <View style={styles.custom}>{header}</View>
            ) : (
              <Text style={styles.heading} numberOfLines={1}>
                {title.toUpperCase()}
              </Text>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={closeLabel ?? t('session.agents.close')} onPress={onClose} hitSlop={10} style={styles.close}>
              <Glyph name="x" color={colors.muted} size={14} />
            </Pressable>
          </View>
          {pinned ? (
            <View testID="sheet-pinned" style={styles.pinned}>
              {pinned}
            </View>
          ) : null}
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </PopIn>
      </Animated.View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  scrim: { backgroundColor: colors.backdrop },
  place: { position: 'absolute', left: EDGE, right: EDGE, bottom: EDGE, maxHeight: '80%', justifyContent: 'flex-end' },
  fill: { flexShrink: 1 },
  island: { ...island(), flexShrink: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingLeft: 14, paddingRight: 6, paddingTop: 6 },
  heading: { flex: 1, color: colors.faint, fontSize: 10, fontWeight: '600', letterSpacing: 0.4 },
  custom: { flex: 1, minWidth: 0 },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  pinned: { paddingHorizontal: space.inset, paddingTop: space.gap, gap: space.gap },
  body: { paddingHorizontal: 12, paddingBottom: 12, paddingTop: 4, gap: space.gap },
}));

