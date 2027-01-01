import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useT } from '../../i18n';
import { composerBar, statusIcons, type ChipKind } from '../../controls/chips';
import { composerControls } from '../../controls/ComposerControls';
import { ControlSheet } from '../../controls/ControlSheet';
import { ReviewConfirm } from '../../controls/ReviewConfirm';
import { StatusIcons } from '../../controls/StatusIcons';
import { TODO_BAND, TodoIsland } from '../../controls/TodoIsland';
import { modelWithoutImages } from '../../controls/controls';
import { useSessionControls } from '../../controls/useSessionControls';
import { card, colors, radius, space, type } from '../../theme';
import { Notice } from '../../ui/common';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { Copyable, HeldText } from '../../ui/Copyable';
import { SignInContext } from '../../shell/SignInContext';
import { useCovered } from '../../ui/covers';
import { useBackFolds } from '../../ui/useBackClose';
import { useKeyboardLift } from '../../ui/keyboard';
import { Spinner } from '../../ui/motion';
import { useFramedColumn } from '../../ui/Reading';
import { activityOf } from '../activity';
import { chatKey, type ChatWorks, type Visit } from '../chatWork';
import { saveIn, sendWithFiles, type AttachedFile } from '../files';
import { retainConversation } from '../follow';
import { systemClock } from '../../relay/clock';
import type { ConversationRelay } from '../relayPort';
import { retryOf } from '../retries';
import { planProgress, selectPlan } from '../plan';
import { liveRun, liveTitle } from '../steps';
import { selectSurfaces, SurfaceSends } from '../surfaces';
import type { AnswerPayload } from '../types';
import { ActivityLine, QueueRows, TINY } from './ActivityLine';
import { appChats } from './appChats';
import { Composer, type ComposerInput, type Taken } from './Composer';
import type { ComposerDraft } from './composer/draft';
import { FailureNotice, messageToRetry } from './FailureNotice';
import { Header, type ConversationState } from './Header';
import { Expanded, ExpandedContext, HidesChatContext, ThoughtClock, ThoughtClockContext, TurnContext, useConversation, useDraftsLoaded, useLiveSession, usePromptQueue, useRelayState, useScreenFocused } from './hooks';
import type { PickedImage } from './images';
import { QuestionDialog } from './QuestionDialog';
import { ImageFetchContext, ImageFetches } from './RefImage';
import { SurfaceBoard, SurfacesContext } from './SurfaceStep';
import { TranscriptList } from './TranscriptList';
import { useStyle } from '../../theme/appearance';
import { LINE_ROOM, TodoAbove, TodoChip, TodoDrawer, todoFolds, TodoNotices, TodoOver, TodoRing } from './TodoViews';
import { setBrief } from './todoBriefs';
import { themed, useTheme } from '../../theme/store';

export interface ConversationViewProps {
  relay: ConversationRelay;
  sessionId: string;
  title: string;
  machineName: string;
  cwd?: string;
  sessionError?: string;
  machineId?: string;
  chats?: ChatWorks<PickedImage>;
  underTabStrip?: boolean;
  tabKey?: string;
  onBack: () => void;
  onCloseTab?: () => void;
  covered?: boolean;
  obscured?: boolean;
}

export function ConversationView({ relay, sessionId, title, machineName, sessionError, machineId, chats, underTabStrip = false, tabKey, onBack, onCloseTab, covered = false, obscured = false }: ConversationViewProps) {
  useTheme();
  const t = useT();
  const { session, view } = useConversation(relay, sessionId);
  const connection = useRelayState(relay);
  const live = useLiveSession(relay, sessionId);
  const [works] = useState(() => chats ?? appChats());
  const draftsLoaded = useDraftsLoaded(works);
  const work = works.chat(chatKey(relay.host ? `${relay.host}:${relay.port ?? ''}` : machineName, sessionId));
  const visit = useRef<Visit | null>(null);
  useEffect(() => {
    const here = work.enter();
    visit.current = here;
    return here.leave;
  }, [work]);
  const left = () => visit.current?.left === true;
  const focused = useScreenFocused();
  const [hiders, setHiders] = useState(0);
  const hide = useCallback(() => {
    setHiders((n) => n + 1);
    return () => setHiders((n) => n - 1);
  }, []);
  const shown = focused && !covered && hiders === 0;
  const sheetOver = useCovered();
  const inFront = shown && !obscured && !sheetOver;
  const [expanded] = useState(() => new Expanded());
  const [thoughts] = useState(() => new ThoughtClock());
  const { transcript, status } = view;
  const { agent, questions } = transcript;
  const { controls, state: controlsState } = useSessionControls(session, view, live);
  const openSignIn = useContext(SignInContext);
  const signIn = openSignIn && machineId && relay.capabilities?.login ? (provider: string) => openSignIn(machineId, provider) : undefined;
  const loadModels = useCallback(() => controls.loadModels(), [controls]);
  const nextModel = useMemo(() => ({ route: live?.nextModel, working: agent.working || live?.state === 'working' }), [live?.nextModel, live?.state, agent.working]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bar = useMemo(() => composerBar(controlsState, agent, nextModel), [controlsState, agent, nextModel, t]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const icons = useMemo(() => statusIcons(controlsState), [controlsState, t]);
  const [sheet, setSheet] = useState<ChipKind | null>(null);
  const input = useRef<ComposerInput | null>(null);
  const composerDraft = useRef<ComposerDraft | null>(null);
  const refocus = useRef(false);
  const openSheet = useCallback((kind: ChipKind) => {
    refocus.current ||= Keyboard.isVisible();
    Keyboard.dismiss();
    setSheet(kind);
  }, []);
  const closeSheet = useCallback(() => {
    setSheet(null);
    if (refocus.current) input.current?.focus();
    refocus.current = false;
  }, []);
  const offered = sheet && (sheet === 'model' ? bar.model : sheet === 'effort' ? bar.effort : sheet === 'context' ? bar.context : sheet === 'usage' ? bar.cost : icons.some((i) => i.kind === sheet));
  const shownSheet = offered ? sheet : null;
  const pieces = useMemo(() => composerControls(bar, openSheet), [bar, openSheet]);

  const ended = status === 'ended';
  const offline = connection !== 'connected';
  const waits = questions.some((q) => q.state !== 'answered');
  const working = agent.working && !ended;
  const state: ConversationState = ended
    ? 'ended'
    : status === 'reconnecting'
      ? 'reconnecting'
      : !transcript.loaded
        ? 'loading'
        : live?.state === 'error' || sessionError
          ? 'error'
          : waits
            ? 'needs'
            : working
              ? 'working'
              : 'open';

  const bottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const { style: lift, ref: frameRef, onLayout: onFrameLayout } = useKeyboardLift({ animate: { padding: bottom } });

  const [board] = useState(() => new SurfaceBoard());
  const sends = useMemo(() => new SurfaceSends((text) => session.runExtensionCommand(text)), [session]);
  const surfaces = useMemo(() => selectSurfaces(transcript.items), [transcript.items]);
  const ask = useCallback((text: string) => {
    composerDraft.current?.insert(text);
    input.current?.focus();
  }, []);
  const surfacesValue = useMemo(() => ({ board, sends, ask: ended ? undefined : ask }), [board, sends, ask, ended]);
  useLayoutEffect(() => {
    board.set(surfaces);
    sends.versions(new Map(surfaces.map((s) => [s.id, s.version])));
  }, [board, sends, surfaces]);
  useEffect(() => {
    const offOutcome = session.onSurfaceOutcome((outcome) => sends.outcome(outcome));
    const offView = session.subscribe((now) => {
      if (now.status !== 'live') sends.detached();
    });
    return () => {
      offOutcome();
      offView();
      sends.dispose();
    };
  }, [session, sends]);

  const turn = useMemo(() => ({ startedAt: agent.startedAt, waits }), [agent.startedAt, waits]);
  const { todoStyle, hideThinking } = useStyle();
  const activity = useMemo(() => {
    const run = liveRun(transcript.items, !hideThinking, working);
    const now = run && liveTitle(transcript.items, run, !hideThinking);
    return activityOf(transcript.items, now && 'step' in now ? now.step : null);
  }, [transcript.items, hideThinking, working]);
  const plan = useMemo(() => selectPlan(transcript.items), [transcript.items]);
  const planned = (plan?.length ?? 0) > 0;
  const look = todoStyle === 'panel' ? 'island' : todoStyle;
  const [todoOpen, setTodoOpen] = useState(false);
  const toggleTodo = useCallback(() => setTodoOpen((now) => !now), []);
  const foldable = useMemo(() => todoFolds(look, transcript.items), [look, transcript.items]);
  useBackFolds(() => setTodoOpen(false), inFront && !ended && todoOpen && foldable);
  useBackFolds(() => controls.dismissReview(), inFront && !ended && !!controlsState.reviewConfirm);
  useEffect(() => {
    if (!tabKey) return;
    if (!plan?.length) return setBrief(tabKey, null);
    const { done, total, blocked } = planProgress(plan);
    setBrief(tabKey, { done, total, blocked });
  }, [tabKey, plan]);
  const pendingFor = useMemo(() => (machineId ? { machineId, sessionId } : undefined), [machineId, sessionId]);
  const retryable = useMemo(() => messageToRetry(transcript.items), [transcript.items]);
  const queue = usePromptQueue(session, work, draftsLoaded);

  const [asksSendNow, setAsksSendNow] = useState(false);
  const cancelsQuestion = waits && working && !queue.stopping && queue.rows.length > 0;
  if (asksSendNow && !cancelsQuestion) setAsksSendNow(false);

  const post = async (message: string, images: readonly PickedImage[]): Promise<Taken> => {
    const release = retainConversation(relay, session);
    try {
      if (!message.startsWith('!') || images.length) {
        await session.send(message, [...images]);
        return {};
      }
      const { taken, ended } = session.shell(message);
      await taken.catch((error: unknown) => {
        if (left()) throw error;
      });
      return { ended };
    } finally {
      release();
    }
  };
  const send = async (text: string, images: readonly PickedImage[], files: readonly AttachedFile[] = []): Promise<Taken | void> => {
    if (!files.length) return post(text, images);
    if (text.startsWith('!')) throw new Error(t('session.submit.shell_attachments'));
    await sendWithFiles(text, files, { save: saveIn(session, machineName), send: (message) => post(message, images), left, clock: systemClock, more: images.length > 0 });
  };
  const reload = async () => {
    const release = retainConversation(relay, session);
    try {
      await session.restart();
    } finally {
      release();
    }
  };

  const answer = (id: string, payload: AnswerPayload) => {
    session.answer(id, payload).catch(() => undefined);
  };

  const reading = useFramedColumn();
  const windowSize = useWindowDimensions();
  const [paneWidth, setPaneWidth] = useState<number | null>(null);
  const collapse = (paneWidth ?? windowSize.width) < TINY;

  const images = useMemo(() => new ImageFetches((ref) => session.fetchImage(ref)), [session]);

  return (
    <ExpandedContext.Provider value={expanded}>
      <ThoughtClockContext.Provider value={thoughts}>
        <TurnContext.Provider value={turn}>
          <SurfacesContext.Provider value={surfacesValue}>
            <View ref={frameRef} onLayout={onFrameLayout} style={styles.frame}>
            <Animated.View testID="conversation-column" style={[styles.screen, lift]}>
              {underTabStrip ? null : <Header title={title} machineName={machineName} state={state} onBack={onBack} />}
              {status === 'reconnecting' && !ended ? (
                <View style={[styles.banner, reading]}>
                  <Notice bad icon="off">{t('native.conversation.reconnecting', { machine: machineName })}</Notice>
                </View>
              ) : null}
              {sessionError && !ended ? (
                <View style={[styles.banner, reading]}>
                  <FailureNotice
                    key={`${sessionError}/${retryable?.key ?? ''}`}
                    why={sessionError}
                    message={working || waits ? null : (retryable?.text ?? null)}
                    once={retryOf(relay, sessionId)}
                    disabled={offline || !transcript.loaded || view.restarting}
                    onRetry={async (message) => void (await post(message, []))}
                  />
                </View>
              ) : null}
              <View style={styles.body}>
                {planned && !ended && (look === 'island' || look === 'line') ? <View testID="todo-band" style={{ height: look === 'line' ? LINE_ROOM : TODO_BAND, flexShrink: 0 }} /> : null}
                {transcript.loaded ? (
                  <HidesChatContext.Provider value={hide}>
                    <ImageFetchContext.Provider value={images}>
                      <TranscriptList
                        items={transcript.items}
                        working={working}
                        empty={ended ? undefined : t('native.conversation.empty')}
                        history={view.history}
                        onOlder={() => session.loadOlder()}
                        onRetryHistory={() => session.retryHistory()}
                      />
                    </ImageFetchContext.Provider>
                  </HidesChatContext.Provider>
                ) : ended ? null : (
                  <View style={reading}>
                    <Loading />
                  </View>
                )}
                {!ended && look === 'island' ? <TodoIsland items={transcript.items} inFront={inFront} /> : null}
                {!ended ? <TodoOver look={look} items={transcript.items} open={todoOpen} onToggle={toggleTodo} /> : null}
                {!ended ? <TodoNotices items={transcript.items} /> : null}
              </View>
              {ended ? (
                <View style={reading}>
                  <Ended reason={view.endedReason} log={view.endedLog} />
                </View>
              ) : (
                <View testID="composer-column" style={[styles.column, reading]}>
                  {waits ? (
                    <View testID="question-place" style={[styles.dialog, styles.give]}>
                      <QuestionDialog questions={questions} onAnswer={answer} pendingFor={pendingFor} inFront={inFront} />
                    </View>
                  ) : null}
                  {controlsState.reviewConfirm ? (
                    <View style={styles.dialog}>
                      <ReviewConfirm
                        confirmation={controlsState.reviewConfirm}
                        onAnswer={(approved) => {
                          const c = controlsState.reviewConfirm;
                          if (approved && c) void controls.setReview(c.enabled, c.scope, c.token).catch(() => undefined);
                          else controls.dismissReview();
                        }}
                      />
                    </View>
                  ) : controlsState.reviewError ? (
                    <Pressable accessibilityRole="alert" accessibilityHint={t('native.conversation.tap_dismiss')} onPress={() => controls.dismissReview()} style={styles.dialog}>
                      <Notice bad icon="error">
                        {controlsState.reviewError}
                      </Notice>
                    </Pressable>
                  ) : null}
                  {controlsState.modelError && shownSheet !== 'model' ? (
                    <Pressable accessibilityRole="alert" accessibilityHint={t('native.conversation.tap_dismiss')} onPress={() => controls.dismissModelError()} style={styles.dialog}>
                      <Notice bad icon="error">
                        {controlsState.modelError}
                      </Notice>
                    </Pressable>
                  ) : null}
                  <TodoAbove look={look} items={transcript.items} open={todoOpen} onToggle={toggleTodo} working={working} />
                  {queue.gone ? (
                    <Pressable accessibilityHint={t('native.conversation.tap_dismiss')} onPress={queue.dismissGone} style={styles.dialog}>
                      <Notice>{t('session.activity.queued_gone')}</Notice>
                    </Pressable>
                  ) : null}
                  <View testID="queue-lines" style={styles.lines} onLayout={(e) => setPaneWidth(e.nativeEvent.layout.width)}>
                    <QueueRows queue={queue.rows} disabled={queue.stopping || offline || queue.editing} collapse={collapse} onEdit={(i) => void queue.edit(i).then((back) => back && input.current?.focus())} />
                    <ActivityLine
                      working={working}
                      waits={waits}
                      stopping={queue.stopping}
                      startedAt={agent.startedAt}
                      phase={activity.phase}
                      tool={activity.tool}
                      queued={queue.rows.length}
                      collapse={collapse}
                      status={
                        look === 'drawer' ? (
                          <View style={styles.status}>
                            <TodoRing items={transcript.items} open={todoOpen} onToggle={toggleTodo} />
                            <StatusIcons icons={icons} onOpen={openSheet} />
                          </View>
                        ) : (
                          <StatusIcons icons={icons} onOpen={openSheet} />
                        )
                      }
                      onSendNow={() => (waits ? setAsksSendNow(true) : void queue.sendNow())}
                    />
                  </View>
                  {view.restarting ? (
                    <View style={styles.dialog}>
                      <Notice>{t('native.composer.reloading')}</Notice>
                    </View>
                  ) : null}
                  <Composer
                    key={work.key}
                    work={work}
                    disabled={offline || !transcript.loaded || !draftsLoaded || view.restarting}
                    working={working}
                    onSend={send}
                    onReload={reload}
                    canReload={relay.capabilities?.restartIfIdle === true}
                    onStop={queue.stop}
                    onCloseTab={onCloseTab}
                    commands={controlsState.commands}
                    onWantCommands={() => controls.loadCommands()}
                    controls={pieces}
                    unseenBy={modelWithoutImages(controlsState.models, controlsState.model ?? agent.model)}
                    onWantModels={loadModels}
                    onChangeModel={() => openSheet('model')}
                    holding={queue.editing}
                    inputRef={input}
                    draftRef={composerDraft}
                    shown={shown}
                    inSight={inFront}
                    dictationHome={work}
                    todoChip={look === 'chip' ? <TodoChip items={transcript.items} open={todoOpen} onToggle={toggleTodo} /> : undefined}
                    behind={look === 'drawer' ? <TodoDrawer items={transcript.items} open={todoOpen} onToggle={toggleTodo} /> : undefined}
                  />
                </View>
              )}
              {asksSendNow ? (
                <ConfirmSheet
                  title={t('native.conversation.send_now_title')}
                  body={t('native.conversation.send_now_cancels')}
                  confirm={t('session.activity.send_now')}
                  onConfirm={() => {
                    setAsksSendNow(false);
                    void queue.sendNow();
                  }}
                  onCancel={() => setAsksSendNow(false)}
                />
              ) : null}
              {shownSheet && !ended ? <ControlSheet kind={shownSheet} controls={controls} state={controlsState} agent={agent} lastUsage={transcript.lastUsage} next={nextModel} runsOn={live?.agent} onSignIn={signIn} onClose={closeSheet} /> : null}
            </Animated.View>
            </View>
          </SurfacesContext.Provider>
        </TurnContext.Provider>
      </ThoughtClockContext.Provider>
    </ExpandedContext.Provider>
  );
}

function Loading() {
  useTheme();
  const t = useT();
  return (
    <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={t('native.conversation.loading_label')}>
      <View style={styles.loadingLine}>
        <Spinner color={colors.muted} size={14} />
        <Text style={styles.loadingText}>{t('native.conversation.loading')}</Text>
      </View>
      {[0.9, 0.6, 0.75].map((w, i) => (
        <View key={i} style={[styles.skeleton, { width: `${w * 100}%` }]} />
      ))}
    </View>
  );
}

function Ended({ reason, log }: { reason: string | null; log: readonly string[] }) {
  useTheme();
  const t = useT();
  const text = reason ? reason.charAt(0).toUpperCase() + reason.slice(1) : '';
  return (
    <View style={styles.ended} accessibilityRole="summary">
      <Text style={styles.endedTitle}>{t('phone.ui.ended_title')}</Text>
      {text ? <Text style={styles.endedText}>{text}</Text> : null}
      {log.length ? (
        <Copyable text={log.join('\n')} mono>
          <HeldText testID="ended-log" style={styles.endedLog}>
            {log.join('\n')}
          </HeldText>
        </Copyable>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  frame: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.panel },
  banner: { paddingTop: space.gap },
  body: { flex: 1, flexDirection: 'column' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0 },
  column: { gap: 6, flexShrink: 1 },
  dialog: { paddingHorizontal: 12, paddingTop: 6 },
  give: { flexShrink: 1, minHeight: 0 },
  lines: { paddingHorizontal: 12 },
  loading: { padding: space.section, gap: space.inset },
  loadingLine: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  loadingText: { color: colors.muted, fontSize: type.tab },
  skeleton: { height: 14, borderRadius: radius.small, backgroundColor: colors.surface },
  ended: { ...card(), margin: 12, padding: space.inset, gap: 4 },
  endedTitle: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  endedText: { color: colors.muted, fontSize: type.tab },
  endedLog: { color: colors.muted, fontFamily: type.monoFamily, fontSize: 11 },
}));
