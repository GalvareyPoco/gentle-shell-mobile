import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../i18n';
import type { SessionSubagent, SubagentDetails, SubagentState } from '../relay/protocol';
import { colors, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { SubagentWord } from './CrewCards';
import type { SubagentReading } from './details';
import { Enter, type Way } from './motion';
import { Heading } from './parts';
import { pointsTo, type FieldPlace } from './QuestionBody';
import type { CenterSession } from './rules';
import { Said } from './Said';
import { Steps } from './Steps';
import { clean, oneLine } from './text';

const SEE_LETTERS = 22;

const NOTHING = {
  running: 'command_center.subagent.works',
  waiting: 'command_center.subagent.works',
  finished: 'command_center.subagent.ended',
  failed: 'command_center.subagent.broke',
  stopped: 'command_center.subagent.cancelled',
} as const satisfies Record<SubagentState, TextKey>;

function needsKey({ needs, question, state }: SubagentDetails): TextKey {
  if (needs === 'answer') return question ? 'command_center.subagent.asks' : 'command_center.subagent.waits';
  return needs === 'turn' ? 'command_center.subagent.queued' : NOTHING[state];
}

export interface SubagentPanelProps {
  session: CenterSession;
  subagent: SessionSubagent;
  reading: SubagentReading;
  way: Way | null;
  field?: FieldPlace;
  onSession(): void;
  onOpen(session: CenterSession): void;
}

export const subagentTitle = ({ name, task }: SessionSubagent): string => [name, task].filter(Boolean).join(', ');

export const subagentState = ({ subagents }: CenterSession, subagent: SessionSubagent, { about }: SubagentReading): SubagentState =>
  (subagents?.shown.find((one) => one.id === subagent.id) ?? about ?? subagent).state;

export function SubagentPanel({ session, subagent, reading, way, field = 'above', onSession, onOpen }: SubagentPanelProps) {
  useTheme();
  const t = useT();
  const { about } = reading;
  const { title } = session;
  const state = subagentState(session, subagent, reading);
  const away = session.state === 'away';
  const says = away ? 'command_center.away' : session.asleep ? 'native.center.asleep' : null;
  return (
    <>
      <View style={styles.head}>
        <Enter way={way} order={0} style={styles.words}>
          <Text style={styles.quiet}>{t('command_center.subagent.of', title)}</Text>
        </Enter>
        <Button small kind="ghost" label={t('command_center.see', oneLine(title, SEE_LETTERS))} accessibilityLabel={t('command_center.see', title)} onPress={onSession} />
      </View>
      {field === 'above' ? (
        <Enter way={way} order={1} style={styles.part}>
          <Text accessibilityRole="header" style={styles.title}>
            {subagentTitle(subagent)}
          </Text>
          {away ? null : <SubagentWord state={state} />}
        </Enter>
      ) : null}
      {says ? <Text style={styles.warns}>{t(says)}</Text> : null}
      {reading.state === 'unlisted' ? (
        <Text accessibilityLiveRegion="polite" style={styles.warns}>
          {t('command_center.subagent.unlisted', title)}
        </Text>
      ) : null}
      {about ? <About about={{ ...about, state }} title={title} way={way} /> : null}
      {!about && !says && reading.state !== 'unlisted' ? (
        <Part title={t('command_center.subagent.did')} way={way} order={2}>
          <Text style={styles.quiet}>{t(reading.state === 'reading' ? 'command_center.subagent.reading' : 'command_center.subagent.unreadable')}</Text>
        </Part>
      ) : null}
      <Enter way={way} order={5} style={styles.part}>
        <Text style={styles.quiet}>{t(pointsTo(field, 'command_center.subagent.goes'), title)}</Text>
        {session.state === 'needs' ? <Text style={styles.warns}>{t('command_center.subagent.not_answer', title)}</Text> : null}
      </Enter>
      {field === 'above' ? (
        <Enter way={way} order={5} fixed style={styles.actions}>
          <Button label={t('command_center.open')} onPress={() => onOpen(session)} />
        </Enter>
      ) : null}
    </>
  );
}

function About({ about, title, way }: { about: SubagentDetails; title: string; way: Way | null }) {
  const t = useT();
  const { question, asked, steps, cut, failure, said, state } = about;
  const needs = needsKey(about);
  return (
    <>
      <Part title={t('command_center.subagent.needs')} way={way} order={2}>
        <Text style={styles.says}>{t(needs, title)}</Text>
        {question && about.needs === 'answer' ? <Text style={[styles.says, styles.quote]}>{clean(question)}</Text> : null}
      </Part>
      <Part title={t('command_center.subagent.asked', title)} way={way} order={3}>
        <Text style={asked ? styles.says : styles.quiet}>{asked ? clean(asked) : t('command_center.subagent.asked_unknown')}</Text>
      </Part>
      <Part title={t('command_center.subagent.did')} way={way} order={4}>
        {steps?.length ? null : <Text style={styles.quiet}>{t(steps ? 'command_center.subagent.did_nothing' : 'command_center.subagent.unreadable')}</Text>}
        {cut && steps?.length ? <Text style={styles.quiet}>{t('command_center.subagent.latest_steps')}</Text> : null}
        {steps ? <Steps steps={steps} /> : null}
      </Part>
      {failure ? (
        <Part title={t('command_center.subagent.failure')} way={way} order={5}>
          <Text style={styles.says}>{clean(failure)}</Text>
        </Part>
      ) : null}
      {said ? (
        <Part title={t(state === 'finished' ? 'command_center.subagent.result' : 'command_center.last_said')} way={way} order={5}>
          <Said text={clean(said)} />
        </Part>
      ) : null}
    </>
  );
}

function Part({ title, way, order, children }: { title: string; way: Way | null; order: number; children: ReactNode }) {
  return (
    <Enter way={way} order={order} style={styles.part}>
      <Heading>{title}</Heading>
      {children}
    </Enter>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    head: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    words: { flex: 1, minWidth: 0 },
    part: { gap: 4 },
    title: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
    quiet: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    warns: { color: colors.warning, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    says: { color: colors.fg, fontSize: type.body, lineHeight: type.body * 1.5 },
    quote: { paddingLeft: space.gap, borderLeftWidth: 2, borderLeftColor: colors.warning },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap, paddingTop: 4 },
  }),
);
