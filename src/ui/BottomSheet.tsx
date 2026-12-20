import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useT } from '../i18n';
import { colors, island, space, touch, type } from '../theme';
import { PopIn } from '../theme/live';
import { FormScrollView } from './FormScrollView';
import { Icon } from './Icon';
import { useKeyboardLift } from './keyboard';
import { Scrim } from './Scrim';
import { useHostedSheet } from './SheetHost';
import { useBackClose } from './useBackClose';
import { themed, useTheme } from '../theme/store';

export interface BottomSheetProps {
  title: string;
  label?: string;
  closeLabel?: string;
  onClose(): void;
  children: ReactNode;
}

const TOP_ROOM = 56;

export function BottomSheet({ title, label, closeLabel, onClose, children }: BottomSheetProps) {
  useTheme();
  useBackClose(onClose);
  return useHostedSheet(
    <SheetFrame title={title} label={label} closeLabel={closeLabel} onClose={onClose}>
      {children}
    </SheetFrame>,
  );
}

/** The sheet itself, where it is drawn (the host's layer, or in place): its keyboard lift is measured there. */
function SheetFrame({ title, label, closeLabel, onClose, children }: BottomSheetProps) {
  useTheme();
  const t = useT();
  const { lift: overlap, ref, onLayout } = useKeyboardLift();
  const { height } = useWindowDimensions();
  // Over the keyboard: as tall as the room above it allows (85 % of the window at most).
  const lift = overlap > 0 ? { bottom: overlap, maxHeight: Math.max(160, Math.min(height * 0.85, height - overlap - TOP_ROOM)) } : null;
  return (
    <View ref={ref} onLayout={onLayout} style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Scrim onPress={onClose} />
      <View testID="sheet-place" pointerEvents="box-none" style={[styles.sheet, lift]}>
      <PopIn style={styles.fill}>
        <View accessibilityLabel={label ?? t('native.ui.sheet_named', { title })} style={styles.inner}>
          <View style={styles.grab} />
          <View style={styles.header}>
            <Text style={styles.heading} numberOfLines={1}>
              {title}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel={closeLabel ?? t('session.agents.close')} onPress={onClose} hitSlop={6} style={styles.close}>
              <Icon name="x" color={colors.muted} size={18} />
            </Pressable>
          </View>
          <FormScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {children}
          </FormScrollView>
        </View>
      </PopIn>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '85%' },
  fill: { flexShrink: 1 },
  inner: {
    ...island(),
    flexShrink: 1,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderBottomWidth: 0,
  },
  grab: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, marginTop: space.gap },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingLeft: space.section, paddingRight: space.gap, paddingTop: space.gutter },
  heading: { flex: 1, color: colors.fg, fontSize: type.body, fontWeight: '600' },
  close: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center' },
  body: { padding: space.section, paddingTop: space.gap, gap: space.gap },
}));
