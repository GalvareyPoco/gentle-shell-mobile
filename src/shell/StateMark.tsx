import { StyleSheet, Text, View } from 'react-native';

import { t, useT } from '../i18n';
import { colors } from '../theme';
import { Orbit } from '../theme/live';
import { Ico } from '../ui/Lucide';
import { PulseDot, Spinner } from '../ui/motion';
import { stateTitle, workColor, type WorkState } from '../ui/states';
import type { SessionMark } from './sidebar';
import { themed, useTheme } from '../theme/store';

const WORK = { working: 'working', needs: 'needs', failed: 'failed', finished: 'done' } as const satisfies Partial<Record<SessionMark, WorkState>>;

const atWork = (mark: SessionMark): mark is keyof typeof WORK => mark in WORK;

export const markColor = (mark: SessionMark): string | null => (atWork(mark) ? workColor(WORK[mark]) : mark === 'detached' ? colors.faint : null);

const FOLDED_WORDS = {
  working: 'workspace.sidebar.entry.working',
  needs: 'workspace.sidebar.entry.needs_you',
  failed: 'workspace.sidebar.entry.failed',
  finished: 'workspace.sidebar.entry.done',
  detached: 'workspace.sidebar.entry.asleep',
} as const satisfies Record<Exclude<SessionMark, 'idle'>, string>;

export function markValue(mark: SessionMark, folded = false, translate = t): { text: string } | undefined {
  if (mark === 'idle') return undefined;
  return { text: folded ? translate(FOLDED_WORDS[mark]) : markWord(mark, translate) };
}

export function markWord(mark: SessionMark, translate = t): string {
  return atWork(mark) ? stateTitle(translate, WORK[mark]) : translate(mark === 'detached' ? 'terminal.relay.detached' : 'workspace.pane_kind.agent');
}

function Dot({ color }: { color: string }) {
  useTheme();
  return <View style={[styles.dot, { backgroundColor: color }]} />;
}

function Still({ mark }: { mark: Exclude<SessionMark, 'working' | 'idle'> }) {
  useTheme();
  switch (mark) {
    case 'needs':
      return <Dot color={workColor('needs')} />;
    case 'failed':
      return <Ico name="circle-x" color={workColor('failed')} size={12} />;
    case 'finished':
      return <Ico name="check" color={workColor('done')} size={12} strokeWidth={3} />;
    default:
      return <Ico name="moon" color={colors.faint} size={12} />;
  }
}

export function TabMark({ mark, shown, testID }: { mark: SessionMark; shown: boolean; testID?: string }) {
  useTheme();
  const t = useT();
  let inner;
  switch (mark) {
    case 'working':
      inner = <PulseDot color={workColor('working')} size={7} />;
      break;
    case 'idle':
      inner = <Text maxFontSizeMultiplier={1} style={[styles.flower, { color: shown ? colors.petal : colors.faint }]}>❀</Text>;
      break;
    default:
      inner = <Still mark={mark} />;
  }
  return (
    <View testID={testID} accessible accessibilityLabel={markWord(mark, t)} style={styles.tabSlot}>
      <View testID={`mark-${mark}`}>{inner}</View>
    </View>
  );
}

export function TabOrbit() {
  useTheme();
  return (
    <View testID="tab-orbit" style={styles.orbitBox} pointerEvents="none">
      <Orbit size={14} color={workColor('working')} />
    </View>
  );
}

export function RowMark({ mark, folded = false }: { mark: SessionMark; folded?: boolean }) {
  useTheme();
  const t = useT();
  if (mark === 'idle') return null;
  return (
    <View testID={`mark-${mark}`} accessible accessibilityLabel={markValue(mark, folded, t)?.text} style={styles.rowSlot}>
      {mark === 'working' ? <Spinner color={workColor('working')} size={11} /> : <Still mark={mark} />}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  tabSlot: { width: 14, height: 14, alignItems: 'center', justifyContent: 'center' },
  rowSlot: { width: 12, height: 12, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  flower: { fontSize: 13, lineHeight: 14 },
  orbitBox: { width: 8, height: 8, marginHorizontal: 3 },
}));
