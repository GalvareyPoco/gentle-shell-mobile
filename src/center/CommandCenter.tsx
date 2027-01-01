import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Keyboard, StyleSheet, Text, View, type GestureResponderEvent, type ScrollView, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { NEW_CHAT } from '../conversation/chatWork';
import { DraftOffer } from '../conversation/ui/DraftOffer';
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
import { Button } from '../ui/common';
import { FormScrollView } from '../ui/FormScrollView';
import { useKeyboardLift } from '../ui/keyboard';
import { useAttention, useCenter, useLetters, useTalk } from './context';
import { useDestination, useUnread } from './destination';
import { useSessionDetails, useSubagentDetails, type PanelDetails } from './details';
import { Field, TalkLine } from './Field';
import { useHeard, type Heard } from './heard';
import { useNames } from './live/names';
import type { Message } from './live/traffic';
import { MachineMap } from './MachineMap';
import type { Pressed } from './map/MapCard';
import { useOnScreen } from './onScreen';
import { Panel } from './Panel';
import { CenterSheet } from './phone/CenterSheet';
import { LastLine } from './phone/LastLine';
import { COLUMN_MOST, PhoneCenter } from './phone/PhoneCenter';
import { SaidSheet } from './phone/SaidSheet';
import { WriteCard } from './phone/WriteCard';
import { usePress } from './press';
import { RecipientSheet } from './RecipientSheet';
import { centerSessions, forYou, mapBeside, PANEL_WIDTH, places, totals, type CenterSession, type Place } from './rules';
import type { Reading } from './SessionPanel';
import { askedOf, at, fieldsOf, laidOut, type Recipient, type SessionRef } from './talk';
import { withWholeTexts } from './told';
import { turned, type Turn } from './turn';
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

type Touches = Record<'onTouchStart' | 'onTouchEnd' | 'onTouchCancel', () => void>;

const only = (touches: Touches) => {
  const alone = (run: () => void) => (event: GestureResponderEvent) => {
    event.stopPropagation();
    run();
  };
  return { onTouchStart: alone(touches.onTouchStart), onTouchEnd: alone(touches.onTouchEnd), onTouchCancel: alone(touches.onTouchCancel) };
};

const aboutSizes = ({ card, question }: PanelDetails, heard: Heard | null) => [card?.asked, card?.said, card?.steps.length, question?.context.length, heard?.said].map((part) => (typeof part === 'string' ? part.length : part));

export function CommandCenter({ onOpen, onForm, width: guess, footer, covered = false }: CommandCenterProps) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const names = useWorkspaceNamesHere();
  const remembered = useRememberedHere();
  const { attention, destination } = useCenter();
  const { finished, later } = useAttention();
  const { letters, scene } = useLetters();
  const { ties } = scene;
  const now = useNow(TICK_MS);
  const reduced = useReducedMotion();
  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const { style: overKeyboard, ref: frame, onLayout: onFrame } = useKeyboardLift({ animate: { padding: bottom } });
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? guess;
  const phone = !mapBeside(width);
  const { talk, screen: drawnOn, state } = useTalk(!phone);
  const told = !phone || state.sheet ? state.chosen : null;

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
  useEffect(() => talk.advance(sessions, forYou(sessions, later)), [talk, sessions, later, state]);
  const live = useMemo(
    () => ({ machines, sessions, later, known, state, details, subagentReading, heard, listening, ties }),
    [machines, sessions, later, known, state, details, subagentReading, heard, listening, ties],
  );
  const { value: view, lift, touches } = useHeld(live);
  const several = view.machines.length > 1;
  const asking = useMemo(() => forYou(view.sessions, view.later), [view.sessions, view.later]);
  const counts = useMemo(() => totals(view.sessions), [view.sessions]);

  const talking = laidOut(view.state, drawnOn);
  const { chosen: recipient, note, sending } = talking;
  const sheet = talking.sheet !== null;
  const { dock, over: inSheet } = fieldsOf(talking, view.sessions);
  const chosen = recipient ? (view.sessions.find((session) => session.key === recipient.key) ?? null) : null;
  const chosenKey = recipient?.key ?? null;
  const draft = recipient?.draft ?? NEW_CHAT;
  const asks = askedOf(talking, view.sessions, view.details.whole);
  const shownAsk = asks === 'unopened' ? null : asks;
  const reading = shownAsk?.question ?? null;
  const standing = shownAsk?.standing;
  const asked = shownAsk?.key ?? null;
  const question = view.details.question;
  const read = view.details.whole ?? view.state.reading;
  const calls = view.heard?.asks;
  const about = useMemo(() => question && (read && calls ? withWholeTexts(question, read, calls) : question), [question, read, calls]);
  const shown = JSON.stringify([draft, asked, reading?.id, reading?.cut, !!question, about !== question, ...(phone && reading ? aboutSizes(view.details, view.heard) : [])]);
  const pressed = usePress(shown);

  const place = useDestination(destination, view.known, view.machines) ?? null;

  const [turn, setTurn] = useState<Turn>({ to: recipient, asked, way: null });
  const turns = turned(turn, recipient, asked, asking);
  if (turns !== turn) setTurn(turns);

  const bare = view.sessions.length === 0;
  const beside = !phone && !bare;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [asksWho, setAsksWho] = useState(false);
  const [saying, setSaying] = useState<{ between: Message | null } | null>(null);
  const whoNames = useNames(view.sessions);
  const lastLine = useRef<Pressed>(null);
  const placeNear = !!place && view.machines.some(({ machine, state: link }) => machine.id === place.machineId && link === 'connected');
  const unread = useUnread(destination, place, placeNear && shownHere && !asksWho && !sending.includes(NEW_CHAT) ? fleet.client(place.machineId) : undefined);
  const watched = seen && !inSheet && !asksWho && !saying;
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

  const from = useRef<Pressed>(null);
  const openSheet = useCallback(
    (to: CenterSession, pressedOn: Pressed, subagent?: SessionSubagent) => {
      Keyboard.dismiss();
      from.current = pressedOn;
      talk.open(to, subagent);
      lift();
    },
    [talk, lift],
  );
  const closeSheet = () => {
    talk.close();
    if (sheet) lift();
  };
  const wasOpen = useRef(sheet);
  useEffect(() => {
    const closes = wasOpen.current && !sheet;
    wasOpen.current = sheet;
    if (closes && phone && from.current) AccessibilityInfo.sendAccessibilityEvent(from.current, 'focus');
  }, [sheet, phone]);
  const openPanel = useCallback((to: CenterSession, subagent?: SessionSubagent) => talk.open(to, subagent), [talk]);
  const showSession = useCallback((to: CenterSession) => talk.choose(to), [talk]);
  const leavePanel = () => talk.choose(null);
  const moveSheet = (to: CenterSession, subagent?: SessionSubagent) => talk.open(to, subagent, true);
  const openSession = (to: SessionRef) => {
    closeSheet();
    onOpen(to);
  };
  const pick = (to: CenterSession | Place) => {
    from.current = null;
    setAsksWho(false);
    if ('root' in to) destination.choose(to);
    talk.pick(to);
    lift();
  };
  const onNoModel = () => {
    closeSheet();
    openVoiceModels?.();
  };
  const putOff = (session: CenterSession) => {
    talk.later(session);
    attention.putOff(session);
    if (sheet) lift();
  };
  const retry = (session: CenterSession, text: string) => talk.sendAgain(session, text);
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
  const pressCounts = (): boolean => {
    const press = pressed.take();
    if (press === 'changed') talk.say({ kind: 'refused', text: t('command_center.not_sent') });
    return press === 'yes';
  };
  const onScreen = shownAsk && { ...shownAsk, asking, more: !!question && question.number < question.of };
  const inWords = onScreen?.inWords ? onScreen : null;
  const titleOf = (to: Recipient) => view.sessions.find((other) => other.key === to.key)?.title ?? to.title;
  const send = (to: Recipient | null) => {
    if (to) void talk.send({ ...to, title: titleOf(to) });
    else if (place && unread === null) void talk.send(place);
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
    onScreen
      ? {
          question: onScreen.question,
          screen: onScreen.screen,
          standing: onScreen.standing,
          details: about,
          loading: view.details.reading,
          onOption: (value) => {
            if (pressCounts()) void talk.answer(onScreen, { value });
          },
          onConfirm: (yes) => {
            if (pressCounts()) void talk.answer(onScreen, { confirmed: yes });
          },
          onKeepWords: () => {
            if (pressed.take() !== 'again') talk.keepWords(onScreen.to.key);
          },
          onReadOn: readOn,
          onInstead:
            written
              ? () => {
                  if (pressCounts()) send(onScreen.to);
                }
              : null,
        }
      : null;
  const newQuestion = asks === 'unopened' ? readOn : null;
  const subagent = recipient?.subagent;
  const nameOf = (to: Recipient | null) => {
    if (!to) return place ? newSessionIn(t, place, several) : t('command_center.new_session');
    const session = view.sessions.find((other) => other.key === to.key);
    return to.subagent ? joined(to.subagent.name, titleOf(to)) : joined(titleOf(to), session ? placeOf(session, several) : null);
  };
  const fieldTo = (to: Recipient | null, answering: typeof onScreen) => ({
    talk,
    draft: to?.draft ?? NEW_CHAT,
    title: to && titleOf(to),
    aboutSubagent: !!to?.subagent,
    answers: !!answering,
    sending: sending.includes(to?.draft ?? NEW_CHAT),
    onSend: () => {
      if (!pressCounts()) return;
      if (answering) void talk.answerWith(answering);
      else send(to);
    },
    onNoModel,
  });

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
  const aboutNew = (
    <>
      {unread === null ? null : (
        <View style={styles.unread}>
          <Text accessibilityRole="alert" style={styles.unreadWhy}>
            {t('native.folder.read_failed', { error: unread })}
          </Text>
          <Button small label={t('native.folder.choose_another')} onPress={askWho} />
        </View>
      )}
      <DraftOffer chats={talk.chats} to={place} machines={view.machines} />
    </>
  );
  const talkPart = (
    <View style={styles.talk}>
      {bare ? (
        <Text accessibilityRole="header" style={styles.question}>
          {t('command_center.question')}
        </Text>
      ) : null}
      <Field {...fieldTo(dock, inWords)} target={nameOf(dock)} unseenBy={unseenBy} onTarget={askWho} shown={shownHere} inSight={shownHere && !asksWho && !saying} dictates />
      {dock ? null : aboutNew}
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
      onChoose={openPanel}
      onSession={showSession}
      onSubagent={openPanel}
      onLeave={leavePanel}
      onOpen={onOpen}
      onLater={putOff}
      onRetry={retry}
    />
  );
  const endRoom = { paddingBottom: space.section + bottom };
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
        contentStyle={scene.latest ? contentStyle : [contentStyle, endRoom]}
        onChoose={openPanel}
        onSubagent={openPanel}
        onSession={showSession}
        onSaid={saidOf}
      />
      {scene.latest ? <View style={[contentStyle === styles.column && styles.lastAlone, { paddingBottom: Math.max(space.gap, bottom) }]}>{lastPart}</View> : null}
    </>
  );
  const saidByQuestion = standing === 'passing' || (!!inSheet && standing === 'going');
  const talkLine = <TalkLine note={note ?? (why ? { kind: 'refused', text: why } : null)} sending={going && !saidByQuestion} asking={asking} onOpen={openSession} onUndo={undo} onOver={over} />;
  const spoken = !!note || !!why || going;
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
          under={!!inSheet || !!saying}
          still={still}
          ties={view.ties}
          names={whoNames}
          dock={
            <>
              {!inSheet && spoken ? talkLine : lastPart}
              {dock ? null : aboutNew}
              <WriteCard {...fieldTo(dock, null)} to={{ name: nameOf(dock), onPress: askWho }} unseenBy={null} shown={shownHere && !inSheet} inSight={shownHere && !inSheet && !asksWho && !saying} dictates={!inSheet} />
            </>
          }
          footer={footer}
          onChoose={openSheet}
          onSaid={saidOf}
        />
      </Animated.View>
      {inSheet && chosen ? (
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
              <WriteCard {...fieldTo(inSheet, inWords)} to={null} unseenBy={unseenBy} shown={shownHere} inSight={shownHere && !asksWho} dictates />
            </>
          }
          scrollViewRef={side}
          touches={only(onTouches)}
          onSession={moveSheet}
          onSubagent={moveSheet}
          onOpen={openSession}
          onLater={putOff}
          onRetry={retry}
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
                  <FormScrollView scrollViewRef={side} contentContainerStyle={[styles.part, endRoom]} keyboardShouldPersistTaps="handled">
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
          onSession={pick}
          onPlace={pick}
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
    unread: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
    unreadWhy: { flexShrink: 1, color: colors.danger, fontSize: type.tab },
    quiet: { color: colors.muted, fontSize: type.tab },
    top: { padding: space.section, paddingBottom: space.gap },
    beside: { flex: 1, flexDirection: 'row', gap: space.section, paddingHorizontal: space.section },
    fill: { flex: 1 },
    side: { width: PANEL_WIDTH },
    part: { gap: space.section, paddingTop: space.gap, paddingBottom: space.section },
  }),
);
