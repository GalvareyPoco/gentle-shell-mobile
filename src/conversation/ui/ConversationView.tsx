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
import { Copyable, HeldText } from '../../ui/Copyable';
import { useCovered } from '../../ui/covers';
import { useKeyboardLift } from '../../ui/keyboard';
import { Spinner } from '../../ui/motion';
import { activityOf } from '../activity';
import { draftKey, type Arrived, type DraftStore } from '../drafts';
import { sendWithFiles, type AttachedFile, type SaveFile } from '../files';
import { retainConversation } from '../follow';
import { systemClock } from '../../relay/clock';
import type { ConversationRelay } from '../relayPort';
import { planProgress, selectPlan } from '../plan';
import { liveRun, liveTitle } from '../steps';
import { selectSurfaces, SurfaceSends } from '../surfaces';
import type { AnswerPayload } from '../types';
import { ActivityLine, QueueRows, TINY } from './ActivityLine';
import { appDrafts } from './appDrafts';
import { Composer, type ComposerInput } from './Composer';
import { dictated, draftOf, type ComposerDraft } from './composer/draft';
import { Header, type ConversationState } from './Header';
import { Expanded, ExpandedContext, HidesChatContext, ThoughtClock, ThoughtClockContext, TurnContext, useConversation, useDraftsLoaded, useLiveSession, usePromptQueue, useRelayState, useScreenFocused } from './hooks';
import type { PickedImage } from './images';
import { QuestionDialog } from './QuestionDialog';
import { ImageFetchContext, ImageFetches } from './RefImage';
import { SurfaceBoard, SurfacesContext } from './SurfaceStep';
import { TranscriptList } from './TranscriptList';
import { useStyle } from '../../theme/appearance';
import { LINE_ROOM, TodoAbove, TodoChip, TodoDrawer, TodoNotices, TodoOver, TodoRing } from './TodoViews';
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
  drafts?: DraftStore<PickedImage>;
  underTabStrip?: boolean;
  tabKey?: string;
  onBack: () => void;
  onCloseTab?: () => void;
  covered?: boolean;
  obscured?: boolean;
}

export function ConversationView({ relay, sessionId, title, machineName, sessionError, machineId, drafts, underTabStrip = false, tabKey, onBack, onCloseTab, covered = false, obscured = false }: ConversationViewProps) {
  useTheme();
  const t = useT();
  const { session, view } = useConversation(relay, sessionId);
  const connection = useRelayState(relay);
  const live = useLiveSession(relay, sessionId);
  const [store] = useState(() => drafts ?? appDrafts());
  const draftsLoaded = useDraftsLoaded(store);
  const machineKey = machineId ?? (relay.host ? `${relay.host}:${relay.port ?? ''}` : machineName);
  const key = draftKey(machineKey, sessionId);
  const draft = draftsLoaded ? store.get(key) : null;
  const onDraft = useCallback(
    (text: string, images: PickedImage[], files: AttachedFile[], dictated = false) => {
      if (dictated) store.dictated(key);
      store.set(key, text, images, files);
    },
    [store, key],
  );
  const onNotesSaid = useCallback(() => store.told(key), [store, key]);
  const watchArrived = useCallback((listener: (arrived: Arrived<PickedImage>) => void) => store.onArrived(key, listener), [store, key]);
  useEffect(() => () => void store.flush(), [store, key]);
  const dictationHome = useMemo(
    () => ({
      key,
      keep: (words: string) => {
        store.dictated(key);
        store.amend(key, (text) => dictated(draftOf(text), words).state.text);
        void store.flush();
      },
    }),
    [store, key],
  );
  const focused = useScreenFocused();
  const [hiders, setHiders] = useState(0);
  const hide = useCallback(() => {
    setHiders((n) => n + 1);
    return () => setHiders((n) => n - 1);
  }, []);
  const shown = focused && !covered && hiders === 0;
  const sheetOver = useCovered();
  const [expanded] = useState(() => new Expanded());
  const [thoughts] = useState(() => new ThoughtClock());
  const { transcript, status } = view;
  const { agent, questions } = transcript;
  const { controls, state: controlsState } = useSessionControls(session, view);
  const loadModels = useCallback(() => controls.loadModels(), [controls]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bar = useMemo(() => composerBar(controlsState, agent), [controlsState, agent, t]);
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

  const turn = useMemo(() => ({ startedAt: agent.startedAt }), [agent.startedAt]);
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
  useEffect(() => {
    if (!tabKey) return;
    if (!plan?.length) return setBrief(tabKey, null);
    const { done, total, blocked } = planProgress(plan);
    setBrief(tabKey, { done, total, blocked });
  }, [tabKey, plan]);
  const pendingFor = useMemo(() => (machineId ? { machineId, sessionId } : undefined), [machineId, sessionId]);
  const queue = usePromptQueue(session, store, key);

  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const save: SaveFile = async (name, data) => {
    try {
      return await session.saveFile(name, data);
    } catch (error) {
      if (error instanceof Error && /^unknown command\b/i.test(error.message)) throw new Error(t('phone.ui.files_unsupported', { machine: machineName }));
      throw error;
    }
  };
  const post = async (message: string, images: PickedImage[]): Promise<{ ended?: Promise<unknown> }> => {
    const release = retainConversation(relay, session);
    try {
      if (!message.startsWith('!') || images.length) {
        await session.send(message, images);
        return {};
      }
      const { taken, ended } = session.shell(message);
      await taken.catch((error: unknown) => {
        if (left.current) throw error;
      });
      return { ended };
    } finally {
      release();
    }
  };
  const whileKept = async <T,>(text: string, images: PickedImage[], files: AttachedFile[], work: () => Promise<T>): Promise<T> => {
    const going = store.sending(key, text);
    let done: T;
    try {
      done = await work();
    } catch (error) {
      store.notSent(key, going);
      if (left.current && !(text.startsWith('!') && store.isOpen(key))) store.giveBack(key, { text: '', images: [], notes: [error instanceof Error ? error.message : String(error)] });
      throw error;
    }
    store.sent(key, text, images, files, going);
    return done;
  };
  const send = async (text: string, images: PickedImage[], files: AttachedFile[] = []) => {
    const shell = await whileKept(text, images, files, async (): Promise<{ ended?: Promise<unknown> }> => {
      if (!files.length) return post(text, images);
      if (text.startsWith('!')) throw new Error(t('session.submit.shell_attachments'));
      await sendWithFiles(text, files, { save, send: (message) => post(message, images), left: () => left.current, clock: systemClock, more: images.length > 0 });
      return {};
    });
    for (const file of files) file.release();
    await shell.ended;
  };
  const reload = (text: string) =>
    whileKept(text, [], [], async () => {
      const release = retainConversation(relay, session);
      try {
        await session.restart();
      } finally {
        release();
      }
    });

  const answer = (id: string, payload: AnswerPayload) => {
    session.answer(id, payload).catch(() => undefined);
  };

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
                <View style={styles.banner}>
                  <Notice bad icon="off">{t('native.conversation.reconnecting', { machine: machineName })}</Notice>
                </View>
              ) : null}
              {sessionError && !ended ? (
                <View style={styles.banner}>
                  <Notice bad icon="error">
                    {sessionError}
                  </Notice>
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
                  <Loading />
                )}
                {!ended && look === 'island' ? <TodoIsland items={transcript.items} /> : null}
                {!ended ? <TodoOver look={look} items={transcript.items} open={todoOpen} onToggle={toggleTodo} /> : null}
                {!ended ? <TodoNotices items={transcript.items} /> : null}
              </View>
              {ended ? (
                <Ended reason={view.endedReason} log={view.endedLog} />
              ) : (
                <View testID="composer-column" style={styles.column}>
                  {waits ? (
                    <View testID="question-place" style={[styles.dialog, styles.give]}>
                      <QuestionDialog questions={questions} onAnswer={answer} pendingFor={pendingFor} />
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
                      onSendNow={() => void queue.sendNow()}
                    />
                  </View>
                  {view.restarting ? (
                    <View style={styles.dialog}>
                      <Notice>{t('native.composer.reloading')}</Notice>
                    </View>
                  ) : null}
                  <Composer
                    key={`${key}:${draftsLoaded}`}
                    disabled={offline || !transcript.loaded || !draftsLoaded || view.restarting}
                    working={working}
                    initialText={draft?.text}
                    initialImages={draft?.images}
                    onDraft={onDraft}
                    initialFiles={draft?.files}
                    onSend={send}
                    onReload={reload}
                    canReload={relay.capabilities?.restartIfIdle === true}
                    onStop={queue.stop}
                    onCloseTab={onCloseTab}
                    commands={controlsState.commands}
                    onWantCommands={() => controls.loadCommands()}
                    controls={pieces}
                    unseenBy={modelWithoutImages(controlsState.models, controlsState.model ?? agent.model)}
                    chat={key}
                    onWantModels={loadModels}
                    onChangeModel={() => openSheet('model')}
                    initialNotes={draft?.notes}
                    onNotesSaid={onNotesSaid}
                    picks={store.picks(key)}
                    prepend={queue.putBack}
                    onPrepend={queue.take}
                    holding={queue.editing}
                    inputRef={input}
                    draftRef={composerDraft}
                    shown={shown}
                    inSight={shown && !obscured && !sheetOver}
                    watchArrived={watchArrived}
                    dictationHome={dictationHome}
                    todoChip={look === 'chip' ? <TodoChip items={transcript.items} open={todoOpen} onToggle={toggleTodo} /> : undefined}
                    behind={look === 'drawer' ? <TodoDrawer items={transcript.items} open={todoOpen} onToggle={toggleTodo} /> : undefined}
                  />
                </View>
              )}
              {shownSheet && !ended ? <ControlSheet kind={shownSheet} controls={controls} state={controlsState} agent={agent} lastUsage={transcript.lastUsage} onClose={closeSheet} /> : null}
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
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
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
