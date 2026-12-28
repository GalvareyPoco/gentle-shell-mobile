import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { ago } from '../inbox/grouping';
import type { SessionSubagent } from '../relay/protocol';
import { colors, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import type { SubagentReading } from './details';
import { Enter } from './motion';
import { Heading, NumberBadge, Some } from './parts';
import type { CenterSession } from './rules';
import { SessionPanel, type SessionPanelProps } from './SessionPanel';
import { SubagentPanel } from './SubagentPanel';
import { countWords, joined, placeOf, stateWord } from './words';

const NEWS_FIRST = 3;

export interface PanelProps extends Omit<SessionPanelProps, 'session'> {
  sessions: readonly CenterSession[];
  chosen: CenterSession | null;
  subagent: { chosen: SessionSubagent; reading: SubagentReading } | null;
  onChoose(session: CenterSession): void;
  onSession(session: CenterSession): void;
}

export function Panel(props: PanelProps) {
  useTheme();
  return (
    <View testID="center-panel" style={styles.panel}>
      <Shown {...props} />
    </View>
  );
}

function Shown(props: PanelProps) {
  const { chosen, subagent, way, onOpen, onSession } = props;
  if (!chosen) return <List key="list" {...props} />;
  if (!subagent) return <SessionPanel key={`${chosen.key}\n${props.reading?.screen ?? ''}`} {...props} session={chosen} />;
  return <SubagentPanel key={`${chosen.key}\n\n${subagent.chosen.id}`} session={chosen} subagent={subagent.chosen} reading={subagent.reading} way={way} onOpen={onOpen} onSession={() => onSession(chosen)} />;
}

function List({ sessions, asking, several, now, way, onChoose }: PanelProps) {
  const t = useT();
  const count = asking.length;
  const unknown = sessions.some((session) => session.state === 'away');
  const nobody = t(unknown ? 'command_center.needs_you.none_open' : 'command_center.needs_you.none');
  const title = count === 0 ? nobody : count === 1 ? t('command_center.needs_you.one') : t('command_center.needs_you.many', count);
  return (
    <>
      <Enter way={way} order={0}>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      </Enter>
      {count ? (
        <Enter way={way} order={1} fixed>
          <Some items={asking}>
            {(session, i) => {
              const place = placeOf(session, several);
              const waits = ago(session.since, now);
              return (
                <Row key={session.key} testID="center-asks" label={`${i + 1}. ${[session.title, place, waits].filter(Boolean).join(', ')}`} onPress={() => onChoose(session)}>
                  <NumberBadge number={i + 1} />
                  <View style={styles.words}>
                    <Text style={styles.name} numberOfLines={2}>
                      {session.title}
                    </Text>
                    {place ? (
                      <Text style={styles.detail} numberOfLines={1}>
                        {place}
                      </Text>
                    ) : null}
                  </View>
                  {waits ? <Text style={styles.detail}>{waits}</Text> : null}
                </Row>
              );
            }}
          </Some>
        </Enter>
      ) : null}
      {(['failed', 'finished'] as const).map((state, i) => {
        const found = sessions.filter((session) => session.state === state);
        if (!found.length) return null;
        return (
          <Enter key={state} way={way} order={2 + i} fixed>
            <Heading style={styles.label}>{countWords(t, state, found.length)}</Heading>
            <Some items={found} first={NEWS_FIRST}>
              {(session) => {
                const place = placeOf(session, several);
                const why = session.why?.split('\n')[0];
                return (
                  <Row
                    key={session.key}
                    testID={`center-${state}`}
                    label={[session.title, place, stateWord(t, state), why].filter(Boolean).join(', ')}
                    onPress={() => onChoose(session)}
                  >
                    <View style={styles.words}>
                      <Text style={styles.name} numberOfLines={1}>
                        {joined(session.title, place)}
                      </Text>
                      {why ? (
                        <Text style={styles.detail} numberOfLines={1}>
                          {why}
                        </Text>
                      ) : null}
                    </View>
                  </Row>
                );
              }}
            </Some>
          </Enter>
        );
      })}
    </>
  );
}

function Row({ testID, label, onPress, children }: { testID: string; label: string; onPress(): void; children: ReactNode }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    panel: { gap: space.gap },
    title: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
    label: { paddingBottom: 2 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.inset, minHeight: touch, paddingVertical: 6, paddingHorizontal: space.gap, borderRadius: radius.row },
    pressed: { backgroundColor: colors.surfaceHover },
    words: { flex: 1, gap: 2 },
    name: { color: colors.fg, fontSize: type.body },
    detail: { color: colors.muted, fontSize: type.tab },
  }),
);
