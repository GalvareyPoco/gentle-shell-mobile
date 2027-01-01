import { Pressable, StyleSheet, Text, View } from 'react-native';

import { RetryLast } from '../conversation/ui/FailureNotice';
import { retryOf } from '../conversation/retries';
import { useT } from '../i18n';
import { useFleet } from '../state/FleetContext';
import { ago } from '../inbox/grouping';
import type { QuestionDetails, SessionQuestion, SessionSubagent } from '../relay/protocol';
import { colors, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { PanelCrew } from './CrewCards';
import type { PanelDetails } from './details';
import type { Heard } from './heard';
import { Enter, type Way } from './motion';
import { Heading } from './parts';
import { QuestionBody, type QuestionActions } from './QuestionBody';
import type { CenterSession } from './rules';
import { Asked, Said } from './Said';
import { Steps } from './Steps';
import type { Standing } from './talk';
import { Tasks } from './Tasks';
import { clean } from './text';
import { fillEach, joined, placeOf, stateColor, stateWord } from './words';

const WHY_LINES = 6;

export interface Reading extends QuestionActions {
  question: SessionQuestion;
  screen: string;
  standing: Standing;
  details: QuestionDetails | null;
  loading: boolean;
}

export interface SessionPanelProps {
  session: CenterSession;
  reading: Reading | null;
  onNewQuestion: (() => void) | null;
  heard: Heard | null;
  listening: boolean;
  details: PanelDetails;
  asking: readonly CenterSession[];
  several: boolean;
  now: number;
  way: Way | null;
  onLeave(): void;
  onOpen(session: CenterSession): void;
  onLater(session: CenterSession): void;
  onRetry(session: CenterSession, text: string): Promise<void>;
  onSubagent(session: CenterSession, subagent: SessionSubagent): void;
}

export function saidLast(heard: Heard | null, listening: boolean, { card }: PanelDetails): string | null {
  const waits = !heard && listening;
  return heard?.said ?? (waits || !card?.said ? null : clean(card.said));
}

export function SessionPanel(props: SessionPanelProps) {
  useTheme();
  const t = useT();
  const { session, reading, onNewQuestion, heard, asking, several, now, way, onLeave, onOpen, onLater, onRetry } = props;
  const number = asking.findIndex((other) => other.key === session.key) + 1;
  const away = session.state === 'away';
  const since = ago(session.since, now);
  const place = placeOf(session, several);
  const asked = reading ? clean(reading.question.title).trim() : '';
  const where = asked ? joined(session.title, place) : place;
  const details = reading?.details;
  const step = details && details.of > 1 ? fillEach(t('command_center.question_step'), details.number, details.of) : null;
  const position = number ? joined(fillEach(t('command_center.position'), number, asking.length), since) : t('command_center.context');
  const word = joined(stateWord(t, session.state), session.asleep && session.state !== 'asleep' && stateWord(t, 'asleep'), since);
  return (
    <>
      <View style={styles.head}>
        <Enter way={way} order={0} style={styles.words}>
          <Text style={styles.detail}>{position}</Text>
        </Enter>
        <Button small kind="ghost" label={asking.length > 1 ? t('command_center.see_all', asking.length) : t('command_center.close')} onPress={onLeave} />
      </View>
      <Enter way={way} order={1}>
        <Pressable accessible={false} onPress={() => onOpen(session)} style={({ pressed }) => [styles.about, pressed && styles.pressed]}>
          <View style={styles.names}>
            {step ? <Text style={styles.detail}>{step}</Text> : null}
            <Text accessibilityRole="header" accessibilityLiveRegion={reading ? 'polite' : 'none'} style={styles.title}>
              {asked || session.title}
            </Text>
            {where ? <Text style={styles.detail}>{where}</Text> : null}
            {number || away || reading ? null : <Text style={[styles.detail, { color: stateColor(session.state) }]}>{word}</Text>}
          </View>
          <Ico name="chevron-right" color={colors.faint} size={16} />
        </Pressable>
      </Enter>
      {reading ? <QuestionBody {...reading} away={away} way={way} /> : null}
      {session.why ? (
        <Enter way={way} order={2} style={styles.failure}>
          <Text style={styles.why} numberOfLines={WHY_LINES}>
            {session.why}
          </Text>
          <Again session={session} heard={heard} onRetry={onRetry} />
        </Enter>
      ) : null}
      {onNewQuestion ? (
        <Enter way={way} order={2} fixed style={styles.asks}>
          <Text accessibilityLiveRegion="polite" style={styles.new}>
            {t('command_center.new_question')}
          </Text>
          <Button kind="primary" label={t('command_center.see_question')} onPress={onNewQuestion} style={styles.see} />
        </Enter>
      ) : null}
      {(number || away) && !reading && !onNewQuestion ? (
        <Enter way={way} order={2}>
          <Text style={styles.hint}>{t(away ? 'command_center.away' : 'command_center.unopened')}</Text>
        </Enter>
      ) : null}
      <Enter way={way} order={4} fixed style={styles.actions}>
        <Button label={t('command_center.open')} onPress={() => onOpen(session)} />
        {number ? <Button kind="ghost" label={t('command_center.later')} onPress={() => onLater(session)} /> : null}
      </Enter>
      {away ? null : <GoingOn {...props} />}
    </>
  );
}

export function Again({ session, heard, onRetry }: Pick<SessionPanelProps, 'session' | 'heard' | 'onRetry'>) {
  const client = useFleet().client(session.machineId);
  const again = heard?.again ?? null;
  const retry = async () => {
    if (again) await onRetry(session, again.text);
  };
  if (!client) return null;
  return <RetryLast key={`${session.why}/${again?.key ?? ''}`} message={again && clean(again.text)} disabled={false} once={retryOf(client, session.sessionId)} onRetry={retry} />;
}

export interface GoingOnProps extends Pick<SessionPanelProps, 'session' | 'heard' | 'listening' | 'details' | 'way' | 'onOpen' | 'onSubagent'> {
  toldAbove?: { asked: boolean; answer: boolean };
  on?: string;
}

const NOTHING_ABOVE = { asked: false, answer: false };

export function GoingOn({ session, heard, listening, details, way, toldAbove = NOTHING_ABOVE, on, onOpen, onSubagent }: GoingOnProps) {
  const t = useT();
  const { todo, subagents, asleep } = session;
  const { card } = details;
  const now = asleep ? null : heard?.now;
  const steps = toldAbove.answer ? [] : (card?.steps ?? []).filter(({ state }) => !now || state !== 'running');
  const did = (
    <>
      {card?.asked && !toldAbove.asked ? (
        <Enter way={way} order={5} fixed style={styles.part}>
          <Heading>{t('phone.ui.center_asked')}</Heading>
          <Asked text={card.asked} />
        </Enter>
      ) : null}
      {steps.length ? (
        <Enter way={way} order={5} style={styles.part}>
          <Heading>{t('phone.ui.center_subagent_did')}</Heading>
          <Steps steps={steps} />
        </Enter>
      ) : null}
    </>
  );
  if (asleep) {
    return (
      <>
        <Enter way={way} order={5}>
          <Text style={styles.hint}>{t('native.center.asleep')}</Text>
        </Enter>
        {did}
        {card?.said && !toldAbove.answer ? (
          <Enter way={way} order={5} fixed style={styles.part}>
            <Heading>{t('command_center.last_said')}</Heading>
            <Said text={clean(card.said)} on={on} onOpen={() => onOpen(session)} />
          </Enter>
        ) : null}
      </>
    );
  }
  const doing = toldAbove.answer ? null : heard?.now;
  const waits = !heard && listening && !toldAbove.answer;
  const said = toldAbove.answer ? null : saidLast(heard, listening, details);
  return (
    <>
      {did}
      {said || doing || waits ? (
        <Enter way={way} order={5} fixed style={styles.part}>
          <Heading>{t('command_center.last_said')}</Heading>
          {doing ? (
            <Text testID="center-now" style={styles.now}>
              {doing}
            </Text>
          ) : null}
          {said ? <Said text={said} on={on} onOpen={() => onOpen(session)} /> : null}
          {waits ? <Text style={styles.hint}>{t('files.tree.loading')}</Text> : null}
        </Enter>
      ) : null}
      {todo ? (
        <Enter way={way} order={6} fixed>
          <Tasks todo={todo} tasks={details.tasks} />
        </Enter>
      ) : null}
      {subagents ? (
        <Enter way={way} order={7} fixed>
          <PanelCrew session={session} all={details.subagents} onSubagent={onSubagent} />
        </Enter>
      ) : null}
      {heard?.nothing && !toldAbove.asked && !card && !todo && !subagents ? <Text style={styles.hint}>{t('command_center.nothing_yet')}</Text> : null}
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    title: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
    words: { flex: 1, gap: 2 },
    detail: { color: colors.muted, fontSize: type.tab },
    head: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
    about: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch, borderRadius: radius.row },
    names: { flex: 1, minWidth: 0, gap: 4 },
    pressed: { backgroundColor: colors.surfaceHover },
    why: { color: colors.fg, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    failure: { gap: space.gap },
    asks: { gap: space.gap },
    new: { color: colors.warning, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    see: { alignSelf: 'flex-start' },
    hint: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap, paddingTop: 4 },
    part: { gap: 6 },
    now: { color: colors.accent, fontSize: type.tab, lineHeight: type.tab * 1.5 },
  }),
);
