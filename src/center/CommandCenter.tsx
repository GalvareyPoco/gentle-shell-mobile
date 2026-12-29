import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Keyboard, StyleSheet, Text, View, type GestureResponderEvent, type ScrollView, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { NEW_CHAT } from '../conversation/chatWork';
import { useNow, useScreenFocused } from '../conversation/ui/hooks';
import { useT } from '../i18n';
import { surface } from '../screens/sessionSurface';
import { OpenVoiceModelsContext } from '../shell/VoiceModelsContext';
import { useWorkspaceNamesHere } from '../shell/workspaceNames';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import type { SessionSubagent } from '../relay/protocol';
import { useRememberedHere } from '../state/workspaces';
import { colors, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { FormScrollView } from '../ui/FormScrollView';
import { useKeyboardLift } from '../ui/keyboard';
import { useAttention, useCenter, useLetters, useTalk } from './context';
import { useSessionDetails, useSubagentDetails, type PanelDetails } from './details';
import { Field, TalkLine } from './Field';
import { useHeard, type Heard } from './heard';
import { useNames } from './live/names';
import type { Message } from './live/traffic';
import { MachineMap } from './MachineMap';
import type { Pressed } from './map/MapCard';
import type { Way } from './motion';
import { useOnScreen } from './onScreen';
import { Panel } from './Panel';
import { CenterSheet } from './phone/CenterSheet';
import { LastLine } from './phone/LastLine';
import { COLUMN_MOST, PhoneCenter } from './phone/PhoneCenter';
import { SaidSheet } from './phone/SaidSheet';
import { WriteCard } from './phone/WriteCard';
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

export interface CommandCenterProps {
  onOpen(session: SessionRef): void;
  onForm(): void;
  width: number;
  footer: ReactNode;
  covered?: boolean;
}

function useHeld<T>(live: T): { value: T; lift(): void; touches: { onTouchStart(): void; onTouchEnd(): void; onTouchCancel(): void } } {
  const [held, setHeld] = useState<{ value: T } | null>(null);
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setHeld(null), HELD_MS);
    return () => clearTimeout(timer);
  }, [held]);
  const lift = useCallback(() => setHeld(null), []);
  return { value: held ? held.value : live, lift, touches: { onTouchStart: () => setHeld((now) => now ?? { value: live }), onTouchEnd: lift, onTouchCancel: lift } };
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

type Touches = Record<'onTouchStart' | 'onTouchEnd' | 'onTouchCancel', () => void>;

const only = (touches: Touches) => {
  const alone = (run: () => void) => (event: GestureResponderEvent) => {
    event.stopPropagation();
    run();
  };
  return { onTouchStart: alone(touches.onTouchStart), onTouchEnd: alone(touches.onTouchEnd), onTouchCancel: alone(touches.onTouchCancel) };
};

const aboutSizes = ({ card, question }: PanelDetails, heard: Heard | null) => [card?.asked, card?.said, card?.steps.length, question?.context.length, heard?.said].map((part) => (typeof part === 'string' ? part.length : part));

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
  const { letters, scene } = useLetters();
  const { ties } = scene;
  const now = useNow(TICK_MS);
  const reduced = useReducedMotion();
  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const { style: overKeyboard, ref: frame, onLayout: onFrame } = useKeyboardLift({ animate: { padding: bottom } });
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? guess;
  const phone = !mapBeside(width);
  const [left] = useState(() => (phone ? talk.sheetLeft() : null));
  const [sheet, setSheet] = useState(left !== null);
  const [dockTo, setDockTo] = useState<Recipient | null>(left?.recipient ?? null);
  useEffect(() => talk.keepSheet(sheet ? { recipient: dockTo } : null), [talk, sheet, dockTo]);
  const [wasPhone, setWasPhone] = useState(phone);
  if (wasPhone !== phone) {
    setWasPhone(phone);
    setSheet(phone && state.chosen !== null);
    setDockTo(null);
  }
  const read = !phone || sheet;
  const told = read ? state.chosen : null;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sessions = useMemo(() => centerSessions(machines, finished, names), [machines, finished, names, t]);
  const known = useMemo(() => places(machines, names, remembered), [machines, names, remembered]);
  const near = machines.some((view) => view.machine.id === told?.machineId && view.state === 'connected' && view.listed !== false);
  const seen = useOnScreen(covered);
  const shownHere = useScreenFocused() && !covered;
  const openVoiceModels = useContext(OpenVoiceModelsContext);
  const session = useMemo(() => sessions.find((other) => other.key === state.chosen?.key) ?? null, [sessions, state.chosen]);
  const client = state.chosen ? fleet.client(state.chosen.machineId) : undefined;
  const reach = { client, near, shown: seen };
  const details = useSessionDetails(reach, told, told && session, state.reading);
  const subagentReading = useSubagentDetails(reach, told, told && session);
  const listening = !!told && near && seen && !!session && session.state !== 'away' && !session.asleep && !state.chosen?.subagent;
  const heard = useHeard(client, told?.sessionId, told?.key ?? null, listening);
  useEffect(() => talk.advance(sessions, forYou(sessions, later), fleet), [talk, fleet, sessions, later, state]);
  const live = useMemo(
    () => ({ machines, sessions, later, known, state, details, subagentReading, heard, listening, ties }),
    [machines, sessions, later, known, state, details, subagentReading, heard, listening, ties],
  );
  const { value: view, lift, touches } = useHeld(live);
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
  const answers = read && !!reading && takesWords(reading) && standing !== 'answered' && standing !== 'next' && standing !== 'passing';
  const screen = listed && screenOf(listed);
  const asked = recipient && screen !== null ? askKey(recipient.key, screen) : null;
  const question = view.details.question;
  const asks = view.heard?.asks;
  const about = useMemo(() => question && (reading && asks ? withWholeTexts(question, reading, asks) : question), [question, reading, asks]);
  const shown = JSON.stringify([draft, asked, reading?.id, reading?.cut, !!question, about !== question, ...(phone && reading ? aboutSizes(view.details, view.heard) : [])]);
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

  const bare = view.sessions.length === 0;
  const beside = !phone && !bare;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [asksWho, setAsksWho] = useState(false);
  const [saying, setSaying] = useState<{ between: Message | null } | null>(null);
  const whoNames = useNames(view.sessions);
  const lastLine = useRef<Pressed>(null);
  const watched = seen && !(phone && sheet && chosen) && !asksWho && !saying;
  const underSheet = seen && !watched;
  useEffect(() => letters.watch(watched, underSheet), [letters, watched, underSheet]);
  useEffect(() => () => letters.watch(false), [letters]);
  const saidOf = useCallback((between: Message) => {
    Keyboard.dismiss();
    setSaying({ between });
  }, []);
  const saidAll = () => {
    Keyboard.dismiss();
    setSaying({ between: null });
  };
  const closeSaid = () => {
    setSaying(null);
    if (lastLine.current) AccessibilityInfo.sendAccessibilityEvent(lastLine.current, 'focus');
  };

  const side = useRef<ComponentRef<typeof ScrollView>>(null);

  const onTop = phone ? `${at(recipient)}${asked}` : asked;
  const last = useRef(onTop);
  useEffect(() => {
    if (last.current === onTop) return;
    last.current = onTop;
    side.current?.scrollTo?.({ y: 0, animated: false });
  }, [onTop]);

  const goOn = useCallback(
    (to: CenterSession, subagent?: SessionSubagent) => {
      talk.choose(to, fleet, subagent);
    },
    [talk, fleet],
  );
  const from = useRef<Pressed>(null);
  const openSheet = useCallback(
    (to: CenterSession, pressedOn: Pressed, subagent?: SessionSubagent) => {
      Keyboard.dismiss();
      from.current = pressedOn;
      setDockTo(talk.snapshot().chosen);
      setSheet(true);
      goOn(to, subagent);
      lift();
    },
    [talk, goOn, lift],
  );
  const closeSheet = () => {
    const { note: said } = talk.snapshot();
    talk.choose(dockTo, fleet, dockTo?.subagent);
    if (said?.kind === 'sent') talk.say(said);
    setSheet(false);
    setDockTo(null);
  };
  if (phone && sheet && !recipient && !state.chosen) setSheet(false);
  const wasOpen = useRef(left !== null);
  useEffect(() => {
    const closes = wasOpen.current && !sheet;
    wasOpen.current = sheet;
    if (!closes || !phone) return;
    if (from.current) AccessibilityInfo.sendAccessibilityEvent(from.current, 'focus');
    const { chosen: to, note: said } = talk.snapshot();
    if (to || !dockTo) return;
    talk.choose(dockTo, fleet, dockTo.subagent);
    talk.say(said);
  }, [sheet, phone, talk, fleet, dockTo]);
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
      if (was?.key === to.key && !was.subagent) return;
      goOn(to);
    },
    [talk, goOn],
  );
  const leave = () => {
    if (phone) return closeSheet();
    talk.choose(null, fleet);
  };
  const openSession = (to: SessionRef) => {
    if (phone && sheet) closeSheet();
    onOpen(to);
  };
  const pick = (to: CenterSession) => {
    if (!phone) return choose(to);
    if (chosenKey === to.key) return talk.choose(null, fleet);
    if (to.state === 'needs') return openSheet(to, null);
    talk.choose(to, fleet);
  };
  const onNoModel = () => {
    if (phone && sheet) closeSheet();
    openVoiceModels?.();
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
  const written = useSyncExternalStore(talk.subscribe, () => talk.holds(draft));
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
  const newQuestion = !reading && chosen?.question && !talk.isAnswered(chosen.key, chosen.question.id) ? readOn : null;
  const subagent = recipient?.subagent;
  const nameOf = (to: Recipient | null, session: CenterSession | null) => {
    if (!to) return place ? newSessionIn(t, place, several) : t('command_center.new_session');
    const named = session?.title ?? to.title;
    return to.subagent ? joined(to.subagent.name, named) : joined(named, session && placeOf(session, several));
  };
  const target = nameOf(recipient, chosen);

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

  const unseenBy = view.heard?.unseenBy ?? null;
  const talkPart = (
    <View style={styles.talk}>
      {bare ? (
        <Text accessibilityRole="header" style={styles.question}>
          {t('command_center.question')}
        </Text>
      ) : null}
      <Field talk={talk} draft={draft} title={title} target={target} answers={answers} aboutSubagent={!!subagent} sending={going} unseenBy={unseenBy} onTarget={askWho} onSend={send} shown={shownHere} inSight={shownHere && !asksWho && !saying} dictates onNoModel={onNoModel} />
      <TalkLine note={note ?? (why ? { kind: 'refused', text: why } : null)} sending={(going && standing !== 'passing') || standing === 'going'} counts={counts} asking={asking} onOpen={onOpen} onUndo={undo} onOver={over} />
    </View>
  );
  const panelPart = bare ? (
    <Text style={styles.quiet}>{t('workspace.sidebar.no_sessions')}</Text>
  ) : (
    <Panel
      reading={panelReading}
      onNewQuestion={newQuestion}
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
  const still = reduced || !watched;
  const lastPart = <LastLine scene={scene} names={whoNames} still={still} fresh={letters.fresh} pressed={lastLine} onPress={saidAll} />;
  const mapPart = (room: number, contentStyle: StyleProp<ViewStyle>, over?: ReactNode) => (
    <>
      <MachineMap
        machines={view.machines}
        sessions={view.sessions}
        asking={asking}
        chosen={chosenKey}
        subagent={subagent?.id ?? null}
        now={now}
        width={room}
        reduced={reduced}
        still={still}
        query={query}
        onQuery={setQuery}
        open={open}
        onFold={fold}
        ties={view.ties}
        names={whoNames}
        over={over}
        footer={footer}
        contentStyle={contentStyle}
        onChoose={choose}
        onSubagent={chooseSubagent}
        onSession={showSession}
        onSaid={saidOf}
      />
      {scene.latest ? <View style={[contentStyle === styles.column && styles.lastAlone, { paddingBottom: Math.max(space.gap, bottom) }]}>{lastPart}</View> : null}
    </>
  );
  const talkLine = <TalkLine note={note ?? (why ? { kind: 'refused', text: why } : null)} sending={going && standing !== 'passing'} asking={asking} onOpen={openSession} onUndo={undo} onOver={over} />;
  const spoken = !!note || !!why || going;
  const reads = phone && sheet && chosen !== null;
  const writing = { talk, sending: going, onSend: send, onNoModel };
  const dockRecipient = reads ? dockTo : recipient;
  const dockSession = view.sessions.find((other) => other.key === dockRecipient?.key) ?? null;
  const dockTitle = dockRecipient ? (dockSession?.title ?? dockRecipient.title) : null;
  const phonePart = (
    <>
      <Animated.View testID="center-frame" style={[styles.fill, sheet ? { paddingBottom: bottom } : overKeyboard]}>
        <PhoneCenter
          machines={view.machines}
          sessions={view.sessions}
          asking={asking}
          several={several}
          now={now}
          width={width}
          reduced={reduced}
          query={query}
          onQuery={setQuery}
          open={open}
          onFold={fold}
          chosen={chosenKey}
          subagent={subagent?.id ?? null}
          under={reads || !!saying}
          still={still}
          ties={view.ties}
          names={whoNames}
          dock={
            <>
              {!reads && spoken ? talkLine : lastPart}
              <WriteCard {...writing} draft={dockRecipient?.draft ?? NEW_CHAT} title={dockTitle} to={{ name: nameOf(dockRecipient, dockSession), onPress: askWho }} answers={false} aboutSubagent={!!dockRecipient?.subagent} unseenBy={null} shown={shownHere && !reads} inSight={shownHere && !reads && !asksWho && !saying} dictates={!reads} />
            </>
          }
          footer={footer}
          onChoose={openSheet}
          onSaid={saidOf}
        />
      </Animated.View>
      {reads ? (
        <CenterSheet
          session={chosen}
          subagent={subagent ? { chosen: subagent, reading: view.subagentReading } : null}
          reading={panelReading}
          onNewQuestion={newQuestion}
          heard={view.heard}
          listening={view.listening}
          details={view.details}
          asking={asking}
          several={several}
          now={now}
          way={turn.way}
          field={
            <>
              {spoken ? talkLine : null}
              <WriteCard {...writing} draft={draft} title={title} to={null} answers={answers} aboutSubagent={!!subagent} unseenBy={unseenBy} shown={shownHere} inSight={shownHere && !asksWho} dictates />
            </>
          }
          scrollViewRef={side}
          touches={only(onTouches)}
          onSession={showSession}
          onSubagent={chooseSubagent}
          onOpen={openSession}
          onLater={putOff}
          onClose={closeSheet}
        />
      ) : null}
    </>
  );

  return (
    <View
      ref={frame}
      testID="home"
      accessibilityLabel={t('command_center.name')}
      style={surface.session}
      onLayout={(event) => {
        setMeasured(event.nativeEvent.layout.width);
        onFrame();
      }}
      {...onTouches}
    >
      {phone ? (
        phonePart
      ) : (
        <View style={styles.fill} accessibilityElementsHidden={!!saying} importantForAccessibility={saying ? 'no-hide-descendants' : 'auto'}>
          {beside ? (
            <>
              <View style={styles.top}>{talkPart}</View>
              <View style={styles.beside}>
                <View style={styles.fill}>{mapPart(width - PANEL_WIDTH - 3 * space.section, styles.part)}</View>
                <View testID="center-side" style={styles.side}>
                  <FormScrollView scrollViewRef={side} contentContainerStyle={styles.part} keyboardShouldPersistTaps="handled">
                    {panelPart}
                  </FormScrollView>
                </View>
              </View>
            </>
          ) : (
            mapPart(
              Math.min(width, COLUMN_MOST) - 2 * space.section,
              styles.column,
              <>
                {talkPart}
                {panelPart}
              </>,
            )
          )}
        </View>
      )}
      {saying ? <SaidSheet written={scene.written} between={saying.between} names={whoNames} now={now} onClose={closeSaid} /> : null}
      {asksWho ? (
        <RecipientSheet
          sessions={sessions}
          places={known}
          several={several}
          chosen={chosenKey}
          place={place}
          onSession={(session) => {
            setAsksWho(false);
            pick(session);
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
    lastAlone: { paddingHorizontal: space.section, maxWidth: COLUMN_MOST, width: '100%', alignSelf: 'center' },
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
