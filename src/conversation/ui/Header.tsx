import { StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../../i18n';
import { colors, space, type } from '../../theme';
import { PulseDot, Spinner } from '../../ui/motion';
import { themed, useTheme } from '../../theme/store';

export type ConversationState = 'loading' | 'reconnecting' | 'ended' | 'error' | 'needs' | 'working' | 'open';

const LABEL: Record<ConversationState, TextKey> = {
  loading: 'native.conversation.state.loading',
  reconnecting: 'native.conversation.state.reconnecting',
  ended: 'native.conversation.state.ended',
  error: 'settings.notifications.tone_error',
  needs: 'bots.status.waiting',
  working: 'bots.status.working',
  open: 'native.status.open',
};

function mark(state: ConversationState) {
  switch (state) {
    case 'loading':
      return <Spinner color={colors.muted} size={9} />;
    case 'needs':
      return <View style={[styles.dot, { backgroundColor: colors.warning }]} />;
    case 'working':
      return <PulseDot color={colors.accent} size={6} />;
    case 'error':
      return <View style={[styles.dot, { backgroundColor: colors.danger }]} />;
    case 'open':
      return <View style={[styles.dot, { backgroundColor: colors.success }]} />;
    default:
      return <View style={[styles.dot, { backgroundColor: colors.faint }]} />;
  }
}

export function Header({ title, machineName, state }: { title: string; machineName: string; state: ConversationState; onBack: () => void }) {
  useTheme();
  const t = useT();
  const label = t(LABEL[state]);
  return (
    <View style={styles.head}>
      <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <Text style={styles.machine} numberOfLines={1}>
        {machineName}
      </Text>
      <View accessible accessibilityLabel={t('native.conversation.state_label', { state: label })} style={styles.state}>
        {mark(state)}
        <Text style={styles.word}>{label}</Text>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    height: 30,
    paddingHorizontal: space.inset,
    backgroundColor: colors.panel,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  title: { flexShrink: 1, color: colors.muted, fontSize: type.tab },
  machine: { flexShrink: 2, color: colors.faint, fontSize: type.meta, fontFamily: type.monoFamily },
  state: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 5 },
  word: { color: colors.faint, fontSize: type.meta },
  dot: { width: 6, height: 6, borderRadius: 3 },
}));
