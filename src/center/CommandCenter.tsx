import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { Keyboard, StyleSheet, Text, View, type ScrollView } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { NEW_CHAT } from '../conversation/chatWork';
import { useNow } from '../conversation/ui/hooks';
import { useT } from '../i18n';
import { surface } from '../screens/sessionSurface';
import { useWorkspaceNamesHere } from '../shell/workspaceNames';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import type { SessionSubagent } from '../relay/protocol';
import { useRememberedHere } from '../state/workspaces';
import { colors, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { FormScrollView } from '../ui/FormScrollView';
import { useAttention, useCenter, useTalk } from './context';
import { useLanding } from './landing';
import { useSessionDetails, useSubagentDetails } from './details';
import { Field, TalkLine } from './Field';
import { useHeard } from './heard';
import { MachineMap } from './MachineMap';
import type { Way } from './motion';
import { useOnScreen } from './onScreen';
import { Panel } from './Panel';
import { usePress } from './press';
import type { Standing } from './QuestionBody';
import { saidBy, screenOf, takesWords } from './question';
import { RecipientSheet } from './RecipientSheet';
import { centerSessions, defaultPlace, forYou, mapBeside, PANEL_WIDTH, places, totals, type CenterSession, type Place } from './rules';
import type { Reading } from './SessionPanel';
import { askKey, type Recipient, type SessionRef, type TalkState } from './talk';
import { withWholeTexts } from './told';
import { joined, newSessionIn, placeOf } from './words';

const TICK_MS = 30_000;
const HELD_MS = 3000;
const COLUMN_MOST = 760;

export interface CommandCenterProps {
  onOpen(session: SessionRef): void;
  onForm(): void;
  width: number;
  footer: ReactNode;
  covered?: boolean;
}

function useHeld<T>(live: T): { value: T; touches: { onTouchStart(): void; onTouchEnd(): void; onTouchCancel(): void } } {
  const [held, setHeld] = useState<{ value: T } | null>(null);
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setHeld(null), HELD_MS);
    return () => clearTimeout(timer);
  }, [held]);
  const lift = () => setHeld(null);
  return { value: held ? held.value : live, touches: { onTouchStart: () => setHeld((now) => now ?? { value: live }), onTouchEnd: lift, onTouchCancel: lift } };
}

function standingOf({ chosen: to, reading, answered, replying, passing }: TalkState, session: CenterSession | null): Standing | null {
  if (!to || !reading) return null;
  if (passing.includes(to.key)) return 'passing';
  if (!session || session.state === 'away') return 'away';
  if (answered) return answered.more ? 'next' : 'answered';
  if (replying.includes(askKey(to.key, reading.id))) return 'going';
  if (session.question?.id === reading.id) return 'current';
  return session.question ? 'changed' : 'gone';
}

const at = (to: Recipient | null): string => (to ? JSON.stringify([to.key, to.subagent?.id]) : '');

const samePlace = (a: Place, b: Place) => a.machineId === b.machineId && a.root === b.root;

export function CommandCenter({ onOpen, onForm, width: guess, footer, covered = false }: CommandCenterProps) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const names = useWorkspaceNamesHere();
  const remembered = useRememberedHere();
  const { attention } = useCenter();
  const { finished, later } = useAttention();
  const { talk, state } = useTalk();
  const now = useNow(TICK_MS);
  const reduced = useReducedMotion();

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sessions = useMemo(() => centerSessions(machines, finished, names), [machines, finished, names, t]);
  const known = useMemo(() => places(machines, names, remembered), [machines, names, remembered]);
  const near = machines.some((view) => view.machine.id === state.chosen?.machineId && view.state === 'connected' && view.listed !== false);
  const seen = useOnScreen(covered);
  const session = useMemo(() => sessions.find((other) => other.key === state.chosen?.key) ?? null, [sessions, state.chosen]);
  const client = state.chosen ? fleet.client(state.chosen.machineId) : undefined;
  const reach = { client, near, shown: seen };
  const details = useSessionDetails(reach, state.chosen, session, state.reading);
  const subagentReading = useSubagentDetails(reach, state.chosen, session);
  const listening = near && seen && !!session && session.state !== 'away' && !session.asleep && !state.chosen?.subagent;
  const heard = useHeard(client, state.chosen?.sessionId, state.chosen?.key ?? null, listening);
  useEffect(() => talk.advance(sessions, forYou(sessions, later), fleet), [talk, fleet, sessions, later, state]);
  const live = useMemo(
    () => ({ machines, sessions, later, known, state, details, subagentReading, heard, listening }),
    [machines, sessions, later, known, state, details, subagentReading, heard, listening],
  );
  const { value: view, touches } = useHeld(live);
  const several = view.machines.length > 1;
  const asking = useMemo(() => forYou(view.sessions, view.later), [view.sessions, view.later]);
  const counts = useMemo(() => totals(view.sessions), [view.sessions]);

  const { chosen: recipient, note, sending } = view.state;
  const chosen = recipient ? (view.sessions.find((session) => session.key === recipient.key) ?? null) : null;
  const chosenKey = recipient?.key ?? null;
  const title = recipient ? (chosen?.title ?? recipient.title) : null;
  const draft = recipient?.draft ?? NEW_CHAT;
  const listed = view.state.reading;
  const reading = listed && (view.details.whole ?? listed);
  const stands = standingOf(view.state, chosen);
  const standing = stands === 'current' && reading?.id !== listed?.id ? 'next' : stands;
  const answers = !!reading && takesWords(reading) && standing !== 'answered' && standing !== 'next' && standing !== 'passing';
  const screen = listed && screenOf(listed);
  const asked = recipient && screen !== null ? askKey(recipient.key, screen) : null;
  const question = view.details.question;
  const asks = view.heard?.asks;
  const about = useMemo(() => question && (reading && asks ? withWholeTexts(question, reading, asks) : question), [question, reading, asks]);
  const shown = JSON.stringify([draft, asked, reading?.id, reading?.cut, !!question, about !== question]);
  const pressed = usePress(shown);

  const [offered, setOffered] = useState<Place | null>(null);
  const stillThere = (place: Place | null) => {
    const machine = place && view.machines.find((m) => m.machine.id === place.machineId);
    if (!machine) return null;
    return view.known.find((other) => samePlace(other, place)) ?? (machine.state === 'connected' ? null : place);
  };
  const place = stillThere(view.state.place) ?? stillThere(offered) ?? defaultPlace(view.known, view.machines);
  if (place && (!offered || !samePlace(offered, place))) setOffered(place);

  const [turn, setTurn] = useState<{ to: Recipient | null; asked: string | null; way: Way | null }>({ to: recipient, asked, way: null });
  if (at(turn.to) === at(recipient) && turn.asked !== asked) setTurn({ to: recipient, asked, way: 'next' });
  if (at(turn.to) !== at(recipient)) {
    const placeIn = (to: Recipient | null) => asking.findIndex((other) => other.key === to?.key);
    const ahead = placeIn(recipient) >= 0 && placeIn(recipient) < placeIn(turn.to);
    const leavesSubagent = !!turn.to?.subagent && turn.to.key === chosenKey && !recipient?.subagent;
    const aside = ahead || leavesSubagent ? 'back' : 'next';
    setTurn({ to: recipient, asked, way: recipient === null ? 'falls' : turn.to === null ? 'rises' : aside });
  }

  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? guess;
  const bare = view.sessions.length === 0;
  const beside = mapBeside(width) && !bare;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [asksWho, setAsksWho] = useState(false);

  const { page, scrolled, goTo, resized, taken, rests } = useLanding(reduced);
  const side = useRef<ComponentRef<typeof ScrollView>>(null);
  const before = useRef(0);

  const last = useRef(asked);
  useEffect(() => {
    if (last.current === asked) return;
    last.current = asked;
    side.current?.scrollTo?.({ y: 0, animated: false });
    if (asked) goTo(0);
  }, [asked, goTo]);

  const goOn = useCallback(
    (to: CenterSession, subagent?: SessionSubagent) => {
      if (!talk.snapshot().chosen) before.current = scrolled.current;
      talk.choose(to, fleet, subagent);
      goTo(0);
    },
    [talk, fleet, goTo, scrolled],
  );
  const choose = useCallback(
    (to: CenterSession) => {
      const was = talk.snapshot().chosen;
      if (was?.key === to.key && !was.subagent) return talk.choose(null, fleet);
      goOn(to);
    },
    [talk, fleet, goOn],
  );
  const chooseSubagent = useCallback(
    (of: CenterSession, subagent: SessionSubagent) => {
      const was = talk.snapshot().chosen;
      if (was?.key === of.key && was.subagent?.id === subagent.id) return talk.choose(null, fleet);
      goOn(of, subagent);
    },
    [talk, fleet, goOn],
  );
  const showSession = useCallback(
    (to: CenterSession) => {
      const was = talk.snapshot().chosen;
      if (was?.key === to.key && !was.subagent) return goTo(0);
      goOn(to);
    },
    [talk, goOn, goTo],
  );
  const leave = () => {
    talk.choose(null, fleet);
    goTo(before.current);
  };
  const putOff = (session: CenterSession) => {
    leave();
    attention.putOff(session);
    talk.say({ kind: 'info', text: t('command_center.put_off', session.title), undo: session.key });
  };
  const undo = (sessionKey: string) => {
    attention.undoPutOff(sessionKey);
    talk.say(null);
  };
  const over = useCallback(() => talk.say(null), [talk]);
  const fold = useCallback((machineId: string) => {
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(machineId)) next.add(machineId);
      return next;
    });
  }, []);
  const askWho = () => {
    Keyboard.dismiss();
    setAsksWho(true);
  };
  const mayAct = (): boolean => {
    const press = pressed.take();
    if (press === 'changed') talk.say({ kind: 'refused', text: t('command_center.not_sent') });
    return press === 'yes';
  };
  const more = !!question && question.number < question.of;
  const send = () => {
    if (!mayAct()) return;
    if (talk.snapshot().chosen?.draft !== recipient?.draft) return;
    if (recipient && reading && answers) void talk.answerWith(reading, fleet, asking, more);
    else if (recipient) void talk.send({ ...recipient, title: title ?? recipient.title }, fleet);
    else if (place) void talk.send(place, fleet);
    else askWho();
  };

  const why = useSyncExternalStore(talk.subscribe, () => talk.why(draft));
  const saysWhy = seen && why !== '' && (!note || note.text === why);
  useEffect(() => {
    if (saysWhy) talk.whySaid(draft);
  }, [talk, saysWhy, draft]);
  const going = sending.includes(draft);
  const written = useSyncExternalStore(talk.subscribe, () => talk.text(draft).trim() !== '');
  const readOn = () => {
    if (pressed.take() !== 'again') talk.readOn(sessions);
  };
  const panelReading: Reading | null =
    reading && screen !== null && standing
      ? {
          question: reading,
          screen,
          standing,
          details: about,
          loading: view.details.reading,
          onOption: (value) => {
            if (mayAct()) void talk.answer(reading, { value }, saidBy(reading, value), fleet, asking, more);
          },
          onConfirm: (yes) => {
            if (mayAct()) void talk.answer(reading, { confirmed: yes }, t(yes ? 'session.dialogs.yes' : 'session.dialogs.no'), fleet, asking, more);
          },
          onKeepWords: () => {
            if (chosenKey && pressed.take() !== 'again') talk.keepWords(chosenKey);
          },
          onReadOn: readOn,
          onInstead:
            written && recipient
              ? () => {
                  if (mayAct() && talk.snapshot().chosen?.key === recipient.key) void talk.send({ ...recipient, title: title ?? recipient.title }, fleet);
                }
              : null,
        }
      : null;
  const subagent = recipient?.subagent;
  const target = subagent ? joined(subagent.name, title) : recipient ? joined(title, chosen && placeOf(chosen, several)) : place ? newSessionIn(t, place, several) : t('command_center.new_session');

  const onTouches = {
    onTouchStart: () => {
      pressed.down();
      touches.onTouchStart();
    },
    onTouchEnd: () => {
      pressed.up();
      touches.onTouchEnd();
    },
    onTouchCancel: () => {
      pressed.cancel();
      touches.onTouchCancel();
    },
  };

  const talkPart = (
    <View style={styles.talk}>
      {bare ? (
        <Text accessibilityRole="header" style={styles.question}>
          {t('command_center.question')}
        </Text>
      ) : null}
      <Field talk={talk} draft={draft} title={title} target={target} answers={answers} aboutSubagent={!!subagent} sending={going} onTarget={askWho} onSend={send} />
      <TalkLine note={note ?? (why ? { kind: 'refused', text: why } : null)} sending={(going && standing !== 'passing') || standing === 'going'} counts={counts} asking={asking} onOpen={onOpen} onUndo={undo} onOver={over} />
    </View>
  );
  const panelPart = bare ? (
    <Text style={styles.quiet}>{t('workspace.sidebar.no_sessions')}</Text>
  ) : (
    <Panel
      reading={panelReading}
      onNewQuestion={!reading && chosen?.question && !talk.isAnswered(chosen.key, chosen.question.id) ? readOn : null}
      heard={view.heard}
      listening={view.listening}
      details={view.details}
      sessions={view.sessions}
      asking={asking}
      chosen={chosen}
      subagent={subagent ? { chosen: subagent, reading: view.subagentReading } : null}
      several={several}
      now={now}
      way={turn.way}
      onChoose={choose}
      onSession={showSession}
      onSubagent={chooseSubagent}
      onLeave={leave}
      onOpen={onOpen}
      onLater={putOff}
    />
  );
  const mapPart = (room: number) => (
    <MachineMap
      machines={view.machines}
      sessions={view.sessions}
      asking={asking}
      chosen={chosenKey}
      now={now}
      width={room}
      query={query}
      onQuery={setQuery}
      open={open}
      onFold={fold}
      onChoose={choose}
      subagent={subagent?.id ?? null}
      onSubagent={chooseSubagent}
      onSession={showSession}
    />
  );

  return (
    <View testID="home" accessibilityLabel={t('command_center.name')} style={surface.session} onLayout={(event) => setMeasured(event.nativeEvent.layout.width)} {...onTouches}>
      {beside ? (
        <>
          <View style={styles.top}>{talkPart}</View>
          <View style={styles.beside}>
            <FormScrollView style={styles.fill} contentContainerStyle={styles.part} keyboardShouldPersistTaps="handled">
              {mapPart(width - PANEL_WIDTH - 3 * space.section)}
              {footer}
            </FormScrollView>
            <View testID="center-side" style={styles.side}>
              <FormScrollView scrollViewRef={side} contentContainerStyle={styles.part} keyboardShouldPersistTaps="handled">
                {panelPart}
              </FormScrollView>
            </View>
          </View>
        </>
      ) : (
        <FormScrollView scrollViewRef={page} onContentSizeChange={resized} onScrollBeginDrag={taken} onScrollEndDrag={rests} onMomentumScrollEnd={rests} contentContainerStyle={styles.column} keyboardShouldPersistTaps="handled">
          {talkPart}
          {panelPart}
          {mapPart(Math.min(width, COLUMN_MOST) - 2 * space.section)}
          {footer}
        </FormScrollView>
      )}
      {asksWho ? (
        <RecipientSheet
          sessions={sessions}
          places={known}
          several={several}
          chosen={chosenKey}
          place={place}
          onSession={(session) => {
            setAsksWho(false);
            choose(session);
          }}
          onPlace={(at) => {
            setAsksWho(false);
            talk.setPlace(at);
          }}
          onForm={() => {
            setAsksWho(false);
            onForm();
          }}
          onClose={() => setAsksWho(false)}
        />
      ) : null}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    column: { padding: space.section, gap: space.section, maxWidth: COLUMN_MOST, width: '100%', alignSelf: 'center' },
    talk: { gap: space.gap },
    question: { color: colors.fg, fontSize: type.title * 1.25, fontWeight: '600' },
    quiet: { color: colors.muted, fontSize: type.tab },
    top: { padding: space.section, paddingBottom: space.gap },
    beside: { flex: 1, flexDirection: 'row', gap: space.section, paddingHorizontal: space.section },
    fill: { flex: 1 },
    side: { width: PANEL_WIDTH },
    part: { gap: space.section, paddingTop: space.gap, paddingBottom: space.section },
  }),
);
