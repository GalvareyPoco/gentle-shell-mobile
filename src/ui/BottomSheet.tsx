import { useContext, useEffect, useRef, type ComponentRef, type ReactNode, type Ref } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, useWindowDimensions, View, type ScrollView, type ViewProps } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useT } from '../i18n';
import { colors, island, space, touch, type } from '../theme';
import { PopIn } from '../theme/live';
import { FormScrollView } from './FormScrollView';
import { Icon } from './Icon';
import { useKeyboardLift } from './keyboard';
import { Scrim } from './Scrim';
import { useHostedSheet } from './SheetHost';
import { useSheetWidth } from './sheetWidth';
import { useBackClose } from './useBackClose';
import { themed, useTheme } from '../theme/store';

export interface BottomSheetProps {
  title: string;
  label?: string;
  closeLabel?: string;
  testID?: string;
  mark?: ReactNode;
  detail?: ReactNode;
  footer?: ReactNode;
  scrollViewRef?: Ref<ComponentRef<typeof ScrollView>>;
  touches?: Pick<ViewProps, 'onTouchStart' | 'onTouchEnd' | 'onTouchCancel'>;
  onClose(): void;
  children: ReactNode;
}

const TOP_ROOM = 56;

export function BottomSheet(props: BottomSheetProps) {
  useTheme();
  useBackClose(props.onClose);
  return useHostedSheet(<SheetFrame {...props} />);
}

function SheetFrame({ title, label, closeLabel, testID, mark, detail, footer, scrollViewRef, touches, onClose, children }: BottomSheetProps) {
  useTheme();
  const t = useT();
  const { lift: overlap, ref, onLayout } = useKeyboardLift();
  const { height } = useWindowDimensions();
  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const width = useSheetWidth();
  const under = overlap > 0 ? 0 : bottom;
  const heading = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
  }, []);
  const lift = overlap > 0 ? { bottom: overlap, maxHeight: Math.max(160, Math.min(height * 0.85, height - overlap - TOP_ROOM)) } : null;
  return (
    <View ref={ref} onLayout={onLayout} style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Scrim onPress={onClose} />
      <View testID="sheet-place" pointerEvents="box-none" style={[styles.sheet, lift]}>
      <PopIn testID="sheet-frame" style={[styles.fill, width]}>
        <View testID={testID} accessibilityViewIsModal accessibilityLabel={label ?? t('native.ui.sheet_named', { title })} style={styles.inner} {...touches}>
          <View style={styles.grab} />
          <View style={styles.header}>
            {mark}
            <View style={styles.names}>
              <Text ref={heading} accessibilityRole="header" style={styles.heading} numberOfLines={detail ? 2 : 1}>
                {title}
              </Text>
              {detail}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={closeLabel ?? t('session.agents.close')} onPress={onClose} hitSlop={6} style={styles.close}>
              <Icon name="x" color={colors.muted} size={18} />
            </Pressable>
          </View>
          <FormScrollView scrollViewRef={scrollViewRef} contentContainerStyle={[styles.body, footer ? null : { paddingBottom: space.section + under }]} keyboardShouldPersistTaps="handled">
            {children}
          </FormScrollView>
          {footer ? <View style={[styles.footer, { paddingBottom: space.gap + under }]}>{footer}</View> : null}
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
  names: { flex: 1, minWidth: 0, gap: 2 },
  heading: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  close: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center' },
  footer: { flexShrink: 0, gap: space.gap, paddingHorizontal: space.inset, paddingTop: space.gap, borderTopWidth: 1, borderTopColor: colors.border },
  body: { padding: space.section, paddingTop: space.gap, gap: space.gap },
}));
