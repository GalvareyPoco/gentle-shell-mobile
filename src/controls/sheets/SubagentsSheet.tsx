import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { alpha, colors, type } from '../../theme';
import { IslandSheet } from '../IslandSheet';
import { helperColor, helperWord, workColor } from '../../ui/states';
import { useWriteCancel } from '../useWriteCancel';
import { isLiveAgent, modelEffort, type SessionControls, type Subagent } from '../controls';
import { ErrorText, Hint, message, SmallButton } from './parts';
import { themed, useTheme } from '../../theme/store';

export const LIVE_POLL_MS = 3000;

export function SubagentsSheet({ controls, agents, onClose }: { controls: SessionControls; agents: Subagent[]; onClose(): void }) {
  useTheme();
  const t = useT();
  const [error, setError] = useState('');
  const [stopping, setStopping] = useState<string | null>(null);
  const writeCancel = useWriteCancel();
  const active = agents.filter(isLiveAgent).length;

  useEffect(() => {
    void controls.readAgents();
  }, [controls]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void controls.readAgents(), LIVE_POLL_MS);
    return () => clearInterval(timer);
  }, [controls, active]);

  const stop = useCallback(
    async (agent: Subagent) => {
      setStopping(agent.id);
      setError('');
      try {
        await controls.cancelAgent(agent.id, writeCancel());
      } catch (e) {
        setError(message(e));
      }
      await controls.readAgents();
      setStopping(null);
    },
    [controls, writeCancel],
  );

  return (
    <IslandSheet title={t('session.activity.helpers')} onClose={onClose}>
      <View style={styles.pills}>
        <Pill text={`${active} ${t.n('session.activity.active', active)}`} color={active ? workColor('working') : colors.muted} />
        <Pill text={`${agents.length} ${t('session.activity.total')}`} color={colors.muted} />
      </View>
      {agents.length ? (
        agents.slice(0, 20).map((a) => {
          const color = helperColor(a.status);
          const label = modelEffort(a.model, a.thinking);
          return (
            <View key={a.id} accessibilityLabel={`${a.agent}, ${helperWord(t, a.status)}`} style={styles.row}>
              <View style={styles.line}>
                <View style={[styles.dot, { backgroundColor: color }]} />
                <Text style={styles.agent} numberOfLines={1}>
                  {a.agent}
                </Text>
                <Text style={[styles.status, { color }]}>{helperWord(t, a.status)}</Text>
                {isLiveAgent(a) ? <SmallButton label={t('session.agents.stop')} accessibilityLabel={`${t('session.agents.stop')} ${a.agent}`} warn disabled={stopping === a.id} onPress={() => stop(a)} /> : null}
              </View>
              {label ? <Text style={styles.label}>{label}</Text> : null}
              {a.lastStep ? (
                <Text style={styles.step} numberOfLines={1}>
                  {a.lastStep}
                </Text>
              ) : null}
            </View>
          );
        })
      ) : (
        <Hint>{t('session.agents.empty.subagents')}</Hint>
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </IslandSheet>
  );
}

export function Pill({ text, color }: { text: string; color: string }) {
  useTheme();
  return <Text style={[styles.pill, { color, borderColor: alpha(color, 0.35), backgroundColor: alpha(color, 0.1) }]}>{text}</Text>;
}

const styles = themed(() => StyleSheet.create({
  pills: { flexDirection: 'row', gap: 6 },
  pill: { overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 1, borderRadius: 999, borderWidth: 1, fontSize: 11 },
  row: { gap: 2, paddingVertical: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  agent: { flexShrink: 1, color: colors.fg, fontSize: 13 },
  status: { flex: 1, fontSize: 13 },
  label: { paddingLeft: 14, color: colors.muted, fontSize: 11 },
  step: { paddingLeft: 14, color: colors.faint, fontSize: 11, fontFamily: type.monoFamily },
}));

