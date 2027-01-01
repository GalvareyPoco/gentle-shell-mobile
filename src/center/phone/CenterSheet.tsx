import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { ago } from '../../inbox/grouping';
import type { SessionSubagent } from '../../relay/protocol';
import { colors, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { BottomSheet, type BottomSheetProps } from '../../ui/BottomSheet';
import { Button } from '../../ui/common';
import { useKeyboardLift } from '../../ui/keyboard';
import { SubagentWord } from '../CrewCards';
import type { SubagentReading } from '../details';
import { Enter } from '../motion';
import { pointsTo, QuestionBody } from '../QuestionBody';
import type { CenterSession } from '../rules';
import { Again, GoingOn, saidLast, type SessionPanelProps } from '../SessionPanel';
import { subagentState, SubagentPanel, subagentTitle } from '../SubagentPanel';
import { clean } from '../text';
import { fillEach, joined, placeOf, stateColor, stateWord } from '../words';
import { About } from './About';

const WHY_LINES = 6;

export interface CenterSheetProps extends Omit<SessionPanelProps, 'onLeave'>, Pick<BottomSheetProps, 'scrollViewRef' | 'touches'> {
  subagent: { chosen: SessionSubagent; reading: SubagentReading } | null;
  field: ReactNode;
  onSession(session: CenterSession): void;
  onClose(): void;
}

export function CenterSheet(props: CenterSheetProps) {
  useTheme();
  const { session, subagent, reading, way, field, scrollViewRef, touches, onSession, onClose, onOpen, onLater } = props;
  const away = session.state === 'away';
  const later = !subagent && session.state === 'needs' ? () => onLater(session) : null;
  return (
    <BottomSheet
      testID="center-panel"
      title={subagent ? subagentTitle(subagent.chosen) : session.title}
      mark={<View style={[styles.dot, { backgroundColor: stateColor(session.state) }]} />}
      detail={subagent && !away ? <SubagentWord state={subagentState(session, subagent.chosen, subagent.reading)} /> : <Where {...props} />}
      footer={<Footer field={field} onOpen={() => onOpen(session)} onLater={later} />}
      scrollViewRef={scrollViewRef}
      touches={touches}
      onClose={onClose}
    >
      <View key={JSON.stringify([session.key, subagent?.chosen.id, reading?.screen])} style={styles.body}>
        {subagent ? (
          <SubagentPanel session={session} subagent={subagent.chosen} reading={subagent.reading} way={way} field="below" onSession={() => onSession(session)} onOpen={onOpen} />
        ) : (
          <SessionIn {...props} />
        )}
      </View>
    </BottomSheet>
  );
}

function Where({ session, several, now }: Pick<CenterSheetProps, 'session' | 'several' | 'now'>) {
  const t = useT();
  const { state, asleep, since } = session;
  const place = placeOf(session, several);
  const waits = ago(since, now);
  return (
    <Text style={styles.detail}>
      {place ? `${place} · ` : ''}
      <Text style={{ color: stateColor(state) }}>{joined(stateWord(t, state), asleep && state !== 'asleep' && stateWord(t, 'asleep'))}</Text>
      {waits ? ` · ${waits}` : ''}
    </Text>
  );
}

function Footer({ field, onOpen, onLater }: { field: ReactNode; onOpen(): void; onLater: (() => void) | null }) {
  const t = useT();
  const { up } = useKeyboardLift();
  return (
    <>
      {up ? null : (
        <View style={styles.actions}>
          <Button label={t('command_center.open')} onPress={onOpen} style={styles.fills} />
          {onLater ? <Button kind="ghost" label={t('command_center.later')} onPress={onLater} /> : null}
        </View>
      )}
      {field}
    </>
  );
}

function SessionIn({ session, reading, onNewQuestion, heard, listening, details, asking, way, onOpen, onRetry, onSubagent }: CenterSheetProps) {
  const t = useT();
  const away = session.state === 'away';
  const number = asking.findIndex((other) => other.key === session.key) + 1;
  const told = reading?.details ?? null;
  const context = told?.context ?? [];
  const position = number > 0 && asking.length > 1 && fillEach(t('command_center.position'), number, asking.length);
  const step = told && told.of > 1 && fillEach(t('command_center.question_step'), told.number, told.of);
  const unread = (session.state === 'needs' || away) && !reading && !onNewQuestion;
  return (
    <>
      {position || step ? (
        <Enter way={way} order={0} style={styles.steps}>
          {position ? <Text style={styles.detail}>{position}</Text> : null}
          {step ? <Text style={styles.detail}>{step}</Text> : null}
        </Enter>
      ) : null}
      {reading ? (
        <>
          <About card={details.card} context={context} said={saidLast(heard, listening, details)} way={way} onOpen={() => onOpen(session)} />
          <Enter way={way} order={2}>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.question}>
              {clean(reading.question.title).trim()}
            </Text>
          </Enter>
          <QuestionBody {...reading} details={told && { ...told, context: [] }} away={away} way={way} field="below" />
        </>
      ) : null}
      {session.why ? (
        <Enter way={way} order={1} style={styles.failure}>
          <Text style={styles.why} numberOfLines={WHY_LINES}>
            {session.why}
          </Text>
          <Again session={session} heard={heard} onRetry={onRetry} />
        </Enter>
      ) : null}
      {onNewQuestion ? (
        <Enter way={way} order={2} fixed style={styles.part}>
          <Text accessibilityLiveRegion="polite" style={styles.new}>
            {t('command_center.new_question')}
          </Text>
          <Button kind="primary" label={t('command_center.see_question')} onPress={onNewQuestion} style={styles.see} />
        </Enter>
      ) : null}
      {unread ? (
        <Enter way={way} order={2}>
          <Text style={styles.detail}>{t(away ? 'command_center.away' : pointsTo('below', 'command_center.unopened'))}</Text>
        </Enter>
      ) : null}
      {away ? null : (
        <GoingOn
          session={session}
          heard={heard}
          listening={listening}
          details={details}
          way={way}
          toldAbove={reading ? { asked: true, answer: context.length === 0 } : undefined}
          on={colors.popover}
          onOpen={onOpen}
          onSubagent={onSubagent}
        />
      )}
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    body: { gap: space.inset },
    dot: { width: 10, height: 10, borderRadius: 5 },
    detail: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    steps: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.section },
    question: { color: colors.fg, fontSize: type.title, lineHeight: type.title * 1.4, fontWeight: '600' },
    failure: { gap: space.gap, padding: space.inset, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.danger },
    why: { color: colors.fg, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    part: { gap: space.gap },
    new: { color: colors.warning, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    see: { alignSelf: 'flex-start' },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
    fills: { flexGrow: 1 },
  }),
);
