import { StyleSheet, Text, View } from 'react-native';

import { t, useT } from '../i18n';
import { colors } from '../theme';
import { Orbit } from '../theme/live';
import { Ico } from '../ui/Lucide';
import { PulseDot, Spinner } from '../ui/motion';
import type { SessionMark } from './sidebar';
import { themed, useTheme } from '../theme/store';

const WORDS = {
  working: 'bots.status.working',
  needs: 'bots.status.waiting',
  failed: 'session.view.failed',
  detached: 'terminal.relay.detached',
  idle: 'workspace.pane_kind.agent',
} as const satisfies Record<SessionMark, string>;

/** The state's word in the active language. */
export function markWord(mark: SessionMark, translate = t): string {
  return translate(WORDS[mark]);
}

function Dot({ color }: { color: string }) {
  useTheme();
  return <View style={[styles.dot, { backgroundColor: color }]} />;
}

export function TabMark({ mark, shown, testID }: { mark: SessionMark; shown: boolean; testID?: string }) {
  useTheme();
  const t = useT();
  let inner;
  switch (mark) {
    case 'working':
      inner = <PulseDot color={colors.accent} size={7} />;
      break;
    case 'needs':
      inner = <Dot color={colors.warning} />;
      break;
    case 'failed':
      inner = <Dot color={colors.danger} />;
      break;
    case 'detached':
      inner = <Ico name="moon" color={colors.faint} size={12} />;
      break;
    default:
      inner = <Text style={[styles.flower, { color: shown ? colors.petal : colors.faint }]}>❀</Text>;
  }
  return (
    <View testID={testID} accessible accessibilityLabel={markWord(mark, t)} style={styles.tabSlot}>
      {inner}
    </View>
  );
}

export function TabOrbit() {
  useTheme();
  return (
    <View testID="tab-orbit" style={styles.orbitBox} pointerEvents="none">
      <Orbit size={14} color={colors.accent} />
    </View>
  );
}

/** The sidebar row's trailing slot; nothing for an idle session. */
export function RowMark({ mark }: { mark: SessionMark }) {
  useTheme();
  const t = useT();
  if (mark === 'idle') return null;
  let inner;
  switch (mark) {
    case 'working':
      inner = <Spinner color={colors.accent} size={11} />;
      break;
    case 'needs':
      inner = <Dot color={colors.warning} />;
      break;
    case 'failed':
      inner = <Dot color={colors.danger} />;
      break;
    default:
      inner = <Ico name="moon" color={colors.faint} size={12} />;
  }
  return (
    <View accessible accessibilityLabel={markWord(mark, t)} style={styles.rowSlot}>
      {inner}
    </View>
  );
}

// Themed: the flower is text and takes the interface font, which may change.
const styles = themed(() => StyleSheet.create({
  tabSlot: { width: 14, height: 14, alignItems: 'center', justifyContent: 'center' },
  rowSlot: { width: 12, height: 12, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  flower: { fontSize: 13, lineHeight: 14 },
  orbitBox: { width: 8, height: 8, marginHorizontal: 3 },
}));
