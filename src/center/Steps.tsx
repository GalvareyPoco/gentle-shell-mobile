import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import type { SubagentStep } from '../relay/protocol';
import { colors, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico, type IcoName } from '../ui/Lucide';
import { helperColor, helperWord } from '../ui/states';
import { oneLine } from './text';

const LETTERS = 160;

const ICONS: Record<SubagentStep['state'], IcoName> = { running: 'chevron-right', done: 'check', failed: 'x' };

export function Steps({ steps }: { steps: readonly SubagentStep[] }) {
  useTheme();
  const t = useT();
  return (
    <>
      {steps.map(({ text, state }, i) => {
        const says = oneLine(text, LETTERS);
        return (
          <View key={i} testID="center-step" accessible accessibilityLabel={`${says}, ${state === 'done' ? t('command_center.task.done') : helperWord(t, state)}`} style={styles.step}>
            <Ico name={ICONS[state]} color={state === 'done' ? colors.muted : helperColor(state)} size={12} />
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
