import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { colors, space, touch, type } from '../theme';
import { PopIn } from '../theme/live';
import { Chip } from './Chip';
import { useKeyboardLift } from './keyboard';
import { Ico, type IcoName } from './Lucide';
import { useBackClose } from './useBackClose';
import { themed, useTheme } from '../theme/store';

export interface OverlayScreenProps {
  icon: IcoName;
  title: string;
  subtitle?: string;
  count?: string;
  top: number;
  bottom: number;
  onClose(): void;
  toolbar?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export function OverlayScreen({ icon, title, subtitle, count, top, bottom, onClose, toolbar, footer, children }: OverlayScreenProps) {
  useTheme();
  const t = useT();
  useBackClose(onClose);
  const { lift: overlap, ref, onLayout } = useKeyboardLift();
  return (
    <PopIn style={[StyleSheet.absoluteFill, styles.sheet, { paddingTop: top }]}>
      <View ref={ref} onLayout={onLayout} testID="overlay-body" accessibilityLabel={t('native.ui.screen_named', { title })} style={[styles.fill, { paddingBottom: Math.max(bottom, overlap) }]}>
        <View style={styles.header}>
          <Ico name={icon} color={colors.muted} size={14} />
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle ?? ''}
          </Text>
          {count ? <Chip label={count} color={colors.muted} /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={t('session.agents.close')} onPress={onClose} hitSlop={8} style={styles.close}>
            <Ico name="x" color={colors.muted} size={14} />
          </Pressable>
        </View>
        {toolbar ? <View style={styles.toolbar}>{toolbar}</View> : null}
        <View style={styles.fill}>{children}</View>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </View>
    </PopIn>
  );
}

const styles = themed(() => StyleSheet.create({
  sheet: { backgroundColor: colors.screen },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: 52, paddingHorizontal: space.section, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { flexShrink: 0, color: colors.fg, fontSize: 16, fontWeight: '600' },
  subtitle: { flex: 1, minWidth: 0, color: colors.muted, fontSize: type.meta },
  close: { width: touch - 12, height: touch - 12, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  toolbar: { paddingHorizontal: space.section, paddingTop: space.section, paddingBottom: 12, gap: space.gap },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingHorizontal: space.section, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
}));
