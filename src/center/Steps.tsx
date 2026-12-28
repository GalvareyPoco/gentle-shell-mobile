import { StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../i18n';
import type { SubagentStep } from '../relay/protocol';
import { colors, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico, type IcoName } from '../ui/Lucide';
import { oneLine } from './text';

const LETTERS = 160;

const STATES: Record<SubagentStep['state'], { icon: IcoName; word: TextKey }> = {
  running: { icon: 'chevron-right', word: 'command_center.subagent.running' },
  done: { icon: 'check', word: 'command_center.task.done' },
  failed: { icon: 'x', word: 'command_center.subagent.failed' },
};

function colorOf(state: SubagentStep['state']): string {
  if (state === 'running') return colors.petal;
  return state === 'failed' ? colors.danger : colors.muted;
}

export function Steps({ steps }: { steps: readonly SubagentStep[] }) {
  useTheme();
  const t = useT();
  return (
    <>
      {steps.map(({ text, state }, i) => {
        const { icon, word } = STATES[state];
        const says = oneLine(text, LETTERS);
        return (
          <View key={i} testID="center-step" accessible accessibilityLabel={`${says}, ${t(word)}`} style={styles.step}>
            <Ico name={icon} color={colorOf(state)} size={12} />
            <Text style={styles.text} numberOfLines={2}>
              {says}
            </Text>
          </View>
        );
      })}
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    step: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingVertical: 2 },
    text: { flex: 1, minWidth: 0, color: colors.fg, fontSize: type.tab },
  }),
);
