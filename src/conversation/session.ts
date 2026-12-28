import { t } from '../i18n';
import { ALREADY_ATTACHED, RelayRequestError } from '../relay/client';
import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import { notDone } from '../relay/errors';
import {
  checkDesktopMethod,
  configWritePayload,
  desktopAnswer,
  desktopPayload,
  DesktopRequestError,
  forgetConfigWritePayload,
  type ConfigWriteCapability,
  type DesktopMethod,
  type DesktopWriteMethod,
} from '../relay/desktop';
import type { RelayMessage } from '../relay/protocol';
import { LinkDownError, whenLive, WRITE_LIVE_LIMIT_MS, type WriteCancel } from './liveWait';
import type { ConversationRelay } from './relayPort';
import { QueuedPhotos } from './queuedPhotos';
import { serverPath } from './files';
import { adjacentBefore, compactionAt, earlierOf, fetchCommand, fillChunk, initialChunk, olderFetch, parsePage, wholePage, withPageBefore, type Earlier, type Fetch, type Page } from './history';
import { surfaceOutcome, type SurfaceOutcome } from './surfaces';
import {
  addCommandOutput,
  addNotice,
  applyRecord,
  emptyTranscript,
  finishShell,
  loadSnapshot,
  recordAnswer,
  rejectShell,
  resolveQuestion,
  keepShell,
  setQuestionState,
  shellOutput,
  startShell,
  userOf,
  windowOf,
  type ToolOrigin,
} from './transcript';
import type { AnswerPayload, CommandOutputItem, Item, NoticeTone, OutgoingImage, QueuedMessage, ToolItem, TranscriptState } from './types';

export type ConversationStatus = 'idle' | 'attaching' | 'live' | 'reconnecting' | 'ended';

export interface HistoryView {
  older: boolean;
  status: 'loading' | 'retry' | null;
}

export interface ConversationView {
  status: ConversationStatus;
  endedReason: string | null;
  endedLog: readonly string[];
  transcript: TranscriptState;
  history: HistoryView;
  restarting: boolean;
}

export interface ConversationSessionOptions {
  relay: ConversationRelay;
  session: string;
  photos?: QueuedPhotos;
  clock?: Clock;
  answerTimeoutMs?: number;
  desktopTimeoutMs?: number;
}

export const DEFAULT_ANSWER_TIMEOUT_MS = 15000;
export const DEFAULT_DESKTOP_TIMEOUT_MS = 30000;

const RECORD_TOO_LARGE = 'session record exceeds the relay line limit';
const IMAGE_GONE = 'that image is no longer here';
export const OUTPUT_GRACE_MS = 1500;
export const RUN_START_LIMIT_MS = 5000;
export const SHELL_ATTACHMENTS = 'Shell commands cannot carry attachments. Remove them or drop the leading !.';
const SHELL_FAILED: RelayMessage = Object.freeze({ type: 'response', command: 'bash', success: false });
const NO_HISTORY: HistoryView = { older: false, status: null };
const NO_LOG: readonly string[] = Object.freeze([]);
const AGENT_STOPPED = "the session's agent stopped";
const RESTART_CHANGED = 'folder or conversation changed';
export const STDERR_MAX_LINES = 12;
export const STDERR_MAX_LINE_CHARS = 240;

interface Capture {
  id: number;
  command: string;
  notices: CommandOutputItem['notices'];
  replied: number | null;
}

interface PendingAnswer {
  payload: AnswerPayload;
  resolve(): void;
  reject(error: Error): void;
  timer: TimerHandle;
}

interface PendingDesktop {
  resolve(data: unknown): void;
  reject(error: Error): void;
  timer: TimerHandle;
}

export class ConversationSession {
  readonly session: string;
  readonly photos: QueuedPhotos;
  private readonly relay: ConversationRelay;
  readonly clock: Clock;
  private readonly answerTimeoutMs: number;
  private _view: ConversationView = { status: 'idle', endedReason: null, endedLog: NO_LOG, transcript: emptyTranscript(), history: NO_HISTORY, restarting: false };
  private readonly listeners = new Set<(view: ConversationView) => void>();
  private readonly outcomeListeners = new Set<(outcome: SurfaceOutcome) => void>();
  private readonly answers = new Map<string, PendingAnswer>();
  private readonly desktopTimeoutMs: number;
  private readonly desktops = new Map<string, PendingDesktop>();
  private desktopSeq = 0;
  private unsubscribe: (() => void)[] = [];
  private started = false;
  private suspended = false;
  private awayAt: number | null = null;
  private reattached = false;
  private haveSnapshot = false;
  private snapshotted = false;
  private attachment = 0;
  private dropped = false;
  private capture: Capture | null = null;
  private captureSeq = 0;
  private activeShell: string | null = null;
  private pages: Page[] = [];
  private projected = 0;
  private origins = new Map<string, ToolOrigin>();
  private retryFetch: Fetch | null = null;
  private historyEpoch = 0;
  private earlier: Earlier | null = null;
  private unpaged = false;
  private lookingBack = false;
  private runDue: TimerHandle | null = null;
  private runsBegun = 0;
  private startsAt: string | null = null;
  private underWay = 0;
  private sessionFile: string | null = null;
  private restarted: { settled: boolean } | null = null;
  private endStop: (() => void) | null = null;

  constructor(options: ConversationSessionOptions) {
    this.relay = options.relay;
    this.session = options.session;
    this.photos = options.photos ?? new QueuedPhotos();
    this.clock = options.clock ?? systemClock;
    this.answerTimeoutMs = options.answerTimeoutMs ?? DEFAULT_ANSWER_TIMEOUT_MS;
    this.desktopTimeoutMs = options.desktopTimeoutMs ?? DEFAULT_DESKTOP_TIMEOUT_MS;
  }

  get view(): ConversationView {
    return this._view;
  }

  subscribe(listener: (view: ConversationView) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onSurfaceOutcome(listener: (outcome: SurfaceOutcome) => void): () => void {
    this.outcomeListeners.add(listener);
    return () => void this.outcomeListeners.delete(listener);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.unsubscribe = [this.relay.subscribe((message) => this.receive(message)), this.relay.onState((state) => this.connection(state))];
    if (this.relay.state === 'connected') this.attachFresh();
    else this.update({ status: 'reconnecting' });
  }

  suspend(): void {
    if (!this.started || this.suspended || this._view.status === 'ended') return;
    this.suspended = true;
    this.awayAt ??= this.clock.now();
    const attached = this._view.status === 'live' || this._view.status === 'attaching';
    this.detachNow();
    if (attached && this.relay.state === 'connected') this.relay.detach(this.session).catch(() => undefined);
    this.update({ status: 'reconnecting' });
  }

  resume(): void {
    if (!this.started || !this.suspended) return;
    this.suspended = false;
    if (this._view.status === 'ended') return;
    if (this.relay.state === 'connected') this.attachFresh();
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.awayAt ??= this.clock.now();
    const suspended = this.suspended;
    this.suspended = false;
    this.endRunDue();
    this.attachment++;
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    for (const [id, pending] of this.answers) this.settleAnswer(id, pending, new RelayRequestError(t('native.conversation.stopped_error'), 'closed'));
    for (const id of [...this.desktops.keys()]) this.settleDesktop(id, new RelayRequestError(t('native.conversation.stopped_error'), 'closed'));
    if (this.relay.state === 'connected' && !suspended && this._view.status !== 'ended') this.relay.detach(this.session).catch(() => undefined);
    this.restarted = null;
    this.update({ status: 'idle', restarting: false });
  }

  send(text: string, images?: OutgoingImage[]): Promise<RelayMessage> {
    const typed = text.trim();
    if (typed.startsWith('!') && images?.length) return Promise.reject(new Error(t('session.submit.shell_attachments')));
    if (typed.startsWith('!')) return this.runShell(typed.slice(1)).catch(() => SHELL_FAILED);
    if (this.endStop) return Promise.reject(new RelayRequestError(t('native.composer.stopping'), 'unsupported'));
    return this.promptAs(text, images, this._view.transcript.agent.working);
  }

  shell(line: string): { taken: Promise<void>; ended: Promise<RelayMessage> } {
    let ended!: Promise<RelayMessage>;
    const taken = new Promise<void>((resolve, reject) => {
      const settle = () => void this.clock.setTimeout(resolve, 0);
      const behind = () => void this.command({ type: 'get_state' }).then(settle, settle);
      const ran = this.runShell(line.trim().slice(1), behind);
      ran.then(
        () => resolve(),
        (error: unknown) => (notDone(error) || error instanceof LinkDownError ? reject(error) : resolve()),
      );
      ended = ran.catch(() => SHELL_FAILED);
    });
    return { taken, ended };
  }

  private runShell(rest: string, onSent?: () => void): Promise<RelayMessage> {
    const exclude = rest.startsWith('!');
    const command = (exclude ? rest.slice(1) : rest).trim();
    if (!command) return Promise.resolve(SHELL_FAILED);
    const started = startShell(this._view.transcript, command);
    this.activeShell = started.key;
    this.setTranscript(started.state);
    const key = started.key;
    const sent = this.commandWrite({ type: 'bash', command, excludeFromContext: exclude }, { timeout: false, onSent });
    sent.then(
      (record) => {
        if (this.activeShell === key) this.activeShell = null;
        const data = (record.data ?? {}) as { exitCode?: unknown; output?: unknown };
        const code = typeof data.exitCode === 'number' ? data.exitCode : null;
        this.setTranscript(finishShell(this._view.transcript, key, code, typeof data.output === 'string' ? data.output : null));
      },
      (error: unknown) => {
        if (this.activeShell === key) this.activeShell = null;
        this.setTranscript(rejectShell(this._view.transcript, key, error instanceof Error ? error.message : String(error)));
      },
    );
    return sent;
  }

  prompt(text: string, images?: readonly OutgoingImage[]): Promise<RelayMessage> {
    return this.promptAs(text, images, false);
  }

  private promptAs(text: string, images: readonly OutgoingImage[] | undefined, steer: boolean): Promise<RelayMessage> {
    const command = withImages({ type: 'prompt', message: text }, images);
    if (steer) command.streamingBehavior = 'steer';
    let capture: number | null = null;
    if (text.trimStart().startsWith('/')) {
      if (this.capture) this.finishCapture(this.capture.id);
      capture = ++this.captureSeq;
      this.capture = { id: capture, command: text.trim(), notices: [], replied: null };
    }
    const sent = steer ? this.queueing(command, text, images ?? []) : this.command(command);
    if (capture != null) {
      const id = capture;
      sent.then(
        (record) => this.commandReplied(id, (record.data as { disposition?: unknown } | undefined)?.disposition === 'handled'),
        () => this.commandReplied(id, false),
      );
    }
    return sent;
  }

  async runExtensionCommand(text: string): Promise<void> {
    const record = await this.command({ type: 'prompt', message: text });
    const disposition = (record.data as { disposition?: unknown } | undefined)?.disposition;
    if (disposition !== 'handled') throw new Error(`${t('session.state.desktop.not_handled_prefix')} ${text} (disposition ${JSON.stringify(disposition ?? null)}). ${t('session.state.desktop.not_handled_suffix')}`);
  }

  requeue(message: QueuedMessage): Promise<RelayMessage> {
    const command = withImages({ type: message.kind === 'steering' ? 'steer' : 'follow_up', message: message.text }, message.images);
    return message.images ? this.queueing(command, message.text, message.images) : this.command(command);
  }

  private queueing(command: Record<string, unknown>, text: string, images: readonly OutgoingImage[]): Promise<RelayMessage> {
    const forget = this.photos.add(text, images);
    const sent = this.command(command);
    sent.then(
      (record) => {
        if ((record.data as { disposition?: unknown } | undefined)?.disposition === 'handled') forget();
      },
      (error: unknown) => {
        if (notDone(error)) forget();
      },
    );
    return sent;
  }

  abort(): Promise<RelayMessage> {
    const sent = this.command({ type: 'abort' });
    this.endStop?.();
    const cancelled = new Set<string>();
    const off = this.subscribe(() => cancel());
    const end = () => {
      off();
      if (this.endStop === end) this.endStop = null;
    };
    const cancel = () => {
      if (this._view.status !== 'live' || !this._view.transcript.agent.working) return end();
      const open = this._view.transcript.questions.filter(({ id, state }) => state === 'open' && !cancelled.has(id));
      for (const { id } of open) cancelled.add(id);
      for (const { id } of open) this.answer(id, { cancelled: true }).catch(() => undefined);
    };
    this.endStop = end;
    cancel();
    sent.then(end, (error: unknown) => void (notDone(error) && end()));
    return sent;
  }

  async saveFile(name: string, data: string): Promise<string> {
    const record = await this.commandWrite({ type: 'save_file', name, data }, { timeout: false });
    const path = serverPath((record.data as { path?: unknown } | undefined)?.path);
    if (path === null) throw new RelayRequestError(t('native.composer.file_no_path', { name }), 'host');
    return path;
  }

  async restart(): Promise<void> {
    const { relay, session } = this;
    if (!relay.restart || !relay.capabilities?.restartIfIdle) throw new RelayRequestError(t('native.composer.reload_unsupported'), 'unsupported');
    if (this._view.restarting || this._view.status !== 'live') throw notShown();
    const { agent, questions } = this._view.transcript;
    if (agent.working || questions.length || this.activeShell !== null) throw new RelayRequestError(t('phone.ui.busy'), 'unsupported');
    const cwd = relay.sessions?.find((entry) => entry.id === session)?.cwd;
    if (!cwd || !this.sessionFile) throw notReloaded(t('native.composer.reload_no_place'));
    const attachment = this.attachment;
    const restarted = { settled: false };
    this.restarted = restarted;
    this.update({ restarting: true });
    let failure: Error | null = null;
    let unchanged = false;
    try {
      await relay.restart(session, cwd, this.sessionFile);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      failure = notDone(error) ? notReloaded(why) : new RelayRequestError(t('native.composer.reload_unsure'), 'timeout');
      unchanged = notDone(error) && !why.includes(RESTART_CHANGED) && this.attachment === attachment;
    }
    if (this.restarted === restarted) {
      restarted.settled = true;
      if (!unchanged && this.haveSnapshot && (failure || this.attachment === attachment)) this.reload();
      if (this.haveSnapshot) {
        this.restarted = null;
        this.update({ restarting: false });
      }
    }
    if (failure) throw failure;
    await this.shownAgain();
  }

  private shownAgain(): Promise<void> {
    return new Promise((resolve, reject) => {
      const check = () => {
        if (this._view.restarting) return;
        off();
        if (this._view.status === 'ended') reject(new RelayRequestError(this._view.endedReason ?? t('native.conversation.stopped_error'), 'closed'));
        else resolve();
      };
      const off = this.subscribe(check);
      check();
    });
  }

  async fetchImage(ref: string): Promise<{ mimeType: string; data: string } | null> {
    try {
      const record = await this.command({ type: 'get_image', ref });
      const data = (record.data ?? {}) as { data?: unknown; mimeType?: unknown };
      if (typeof data.data !== 'string') return null;
      return { mimeType: typeof data.mimeType === 'string' ? data.mimeType : '', data: data.data };
    } catch (error) {
      if (error instanceof Error && error.message.includes(IMAGE_GONE)) return null;
      throw error;
    }
  }

  loadOlder(): void {
    if (this._view.history.status != null || this._view.status !== 'live') return;
    const oldest = this.pages[0];
    const fetch = oldest ? olderFetch(oldest) : null;
    if (fetch) return this.fetchHistory(fetch, false);
    if (!this.hasOlder()) return;
    if (this.earlier?.before != null) return this.fetchHistory({ kind: 'earlier', before: this.earlier.before }, false);
    this.lookingBack = true;
    this.setHistory({ older: true, status: 'loading' });
    this.lookBack();
  }

  private lookBack(): void {
    if (!this.lookingBack || this.unpaged || this._view.status !== 'live') return;
    if (this.underWay || this.answers.size || this.desktops.size || this.runDue !== null || this._view.transcript.agent.working) return;
    this.reload();
  }

  private hasOlder(): boolean {
    const oldest = this.pages[0];
    if (!oldest) return false;
    if (oldest.bounds.before != null) return true;
    if (this.earlier) return this.earlier.before !== null;
    const compaction = compactionAt(oldest.messages);
    return compaction !== null && compaction !== this.startsAt;
  }

  retryHistory(): void {
    const fetch = this.retryFetch;
    if (!fetch || this._view.status !== 'live') return;
    this.fetchHistory(fetch, fetch.kind === 'chunk' && this.pages.length === 1 && fetch.page === this.pages[0]);
  }

  answer(questionId: string, payload: AnswerPayload): Promise<void> {
    if (this._view.restarting) return Promise.reject(notShown());
    const known = this.answers.get(questionId);
    if (known) this.settleAnswer(questionId, known, new RelayRequestError(t('native.conversation.answered_again'), 'closed'));
    this.setTranscript(setQuestionState(this._view.transcript, questionId, { state: 'sending', error: '' }));
    return new Promise<void>((resolve, reject) => {
      const pending: PendingAnswer = {
        payload,
        resolve,
        reject,
        timer: this.clock.setTimeout(
          () => this.settleAnswer(questionId, pending, new RelayRequestError(t('native.relay.timed_out'), 'timeout')),
          this.answerTimeoutMs,
        ),
      };
      this.answers.set(questionId, pending);
      try {
        this.relay.send({ type: 'answer', session: this.session, id: questionId, ...payload });
      } catch (error) {
        this.settleAnswer(questionId, pending, error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private settleAnswer(id: string, pending: PendingAnswer, error: Error | null): void {
    if (this.answers.get(id) !== pending) return;
    this.answers.delete(id);
    this.clock.clearTimeout(pending.timer);
    if (error) {
      this.setTranscript(setQuestionState(this._view.transcript, id, { state: 'open', error: error.message }));
      pending.reject(error);
    } else {
      this.setTranscript(recordAnswer(this._view.transcript, id));
      pending.resolve();
    }
    this.lookBack();
  }

  private commandReplied(id: number, handled: boolean): void {
    const capture = this.capture;
    if (!capture || capture.id !== id) return;
    if (!handled) {
      this.capture = null;
      return;
    }
    capture.replied ??= this.clock.now();
    this.clock.setTimeout(() => this.finishCapture(id), OUTPUT_GRACE_MS);
  }

  private finishCapture(id: number): void {
    const capture = this.capture;
    if (!capture || capture.id !== id) return;
    this.capture = null;
    if (capture.notices.length) this.setTranscript(addCommandOutput(this._view.transcript, capture.command, capture.notices));
  }

  private notify(record: Record<string, unknown>): void {
    const message = typeof record.message === 'string' ? record.message : '';
    const tone: NoticeTone = record.notifyType === 'error' ? 'bad' : record.notifyType === 'warning' ? 'warn' : 'info';
    const capture = this.capture;
    if (capture && (capture.replied == null || this.clock.now() - capture.replied < OUTPUT_GRACE_MS)) {
      capture.notices.push({ tone, text: message });
      return;
    }
    if (tone === 'bad') this.setTranscript(addNotice(this._view.transcript, 'bad', message));
  }

  private installHistory(snapshot: RelayMessage, transcript: TranscriptState): TranscriptState {
    this.historyEpoch++;
    this.retryFetch = null;
    const kept = this.earlier;
    this.earlier = null;
    const page = wholePage(snapshot) ?? parsePage(snapshot);
    if (!page || page.bounds.after != null) {
      this.pages = [];
      this.projected = 0;
      this.origins = new Map();
      this.unpaged = false;
      return transcript;
    }
    this.pages = [page];
    const window = windowOf(page.messages, true, page.bounds.start);
    this.projected = window.items.length;
    this.origins = window.origins;
    if (!this.unpaged) return transcript;
    const found = earlierOf(snapshot);
    if (!found) {
      this.startsAt = compactionAt(page.messages);
      this.unpaged = false;
      return transcript;
    }
    if (!kept || kept.file !== found.file || kept.start !== found.start) {
      this.earlier = found;
      return transcript;
    }
    this.earlier = kept;
    return this.withPages(transcript);
  }

  private withPages(transcript: TranscriptState): TranscriptState {
    const earlier = this.earlier?.messages ?? [];
    const window = windowOf([...earlier, ...this.pages.flatMap((p) => p.messages)], true, this.pages[0].bounds.start - earlier.length);
    const items = keepShown(transcript.items.slice(0, this.projected), this.origins, window.items, window.origins);
    const next = { ...transcript, items: [...items, ...transcript.items.slice(this.projected)] };
    this.projected = items.length;
    this.origins = window.origins;
    return next;
  }

  private fetchHistory(fetch: Fetch, initial: boolean): void {
    const epoch = ++this.historyEpoch;
    this.retryFetch = null;
    this.setHistory({ older: this._view.history.older, status: 'loading' });
    const failed = () => {
      this.retryFetch = fetch;
      this.setHistory({ older: this._view.history.older, status: 'retry' });
    };
    const doneEarlier = (earlier: Earlier | null) => {
      if (epoch !== this.historyEpoch || this._view.status !== 'live') return;
      if (!earlier) return failed();
      this.earlier = earlier;
      const shown = this.projected;
      this.setTranscript(this.withPages(this._view.transcript));
      if (this.projected === shown && earlier.before !== null) return this.fetchHistory({ kind: 'earlier', before: earlier.before }, false);
      this.setHistory({ older: this.hasOlder(), status: null });
    };
    const done = (page: Page | null) => {
      if (epoch !== this.historyEpoch || this._view.status !== 'live') return;
      if (!page) return failed();
      if (fetch.kind === 'page' && page.fragment) {
        this.fetchHistory({ kind: 'chunk', page, offset: page.fragment.last ?? 0 }, false);
        return;
      }
      this.pages = initial ? [page] : [page, ...this.pages];
      this.setTranscript(this.withPages(this._view.transcript));
      this.setHistory({ older: this.hasOlder(), status: null });
    };
    this.command(fetchCommand(fetch)).then(
      (record) => {
        if (fetch.kind === 'earlier') return doneEarlier(this.earlier && withPageBefore(this.earlier, record.data));
        if (fetch.kind === 'chunk') return done(fillChunk(fetch.page, record.data, fetch.offset));
        const page = parsePage(record.data);
        const edge = this.pages[0];
        done(page && edge && adjacentBefore(edge, page) ? page : null);
      },
      () => done(null),
    );
  }

  private setHistory(history: HistoryView): void {
    const now = this._view.history;
    if (now.older !== history.older || now.status !== history.status) this.update({ history });
  }

  desktopRequest(method: DesktopMethod, params: Record<string, unknown> = {}): Promise<unknown> {
    try {
      checkDesktopMethod(method);
    } catch (error) {
      return Promise.reject(error);
    }
    const requestId = `gn-desktop-${++this.desktopSeq}`;
    return this.sendDesktop(requestId, desktopPayload(requestId, method, params));
  }

  desktopWrite(method: DesktopWriteMethod, params: Record<string, unknown> = {}, options: { cancel?: WriteCancel } = {}): Promise<unknown> {
    try {
      checkDesktopMethod(method, 'writes');
    } catch (error) {
      return Promise.reject(error);
    }
    return whenLive(this, () => this.desktopRequest(method, params), { clock: this.clock, limitMs: WRITE_LIVE_LIMIT_MS, cancels: [options.cancel] });
  }

  desktopConfigWrite(capability: ConfigWriteCapability, params: Record<string, unknown>): Promise<unknown> {
    const requestId = `gn-desktop-${++this.desktopSeq}`;
    let payload: string;
    try {
      payload = configWritePayload(capability, requestId, params);
    } catch (error) {
      return Promise.reject(error);
    }
    const sent = this.sendDesktop(requestId, payload);
    forgetConfigWritePayload(payload);
    return sent;
  }

  commandWrite(command: Record<string, unknown>, options: { cancel?: WriteCancel; timeout?: boolean; onSent?: () => void } = {}): Promise<RelayMessage> {
    const send = () => {
      const sent = options.timeout === false ? this.command(command, { timeout: false }) : this.command(command);
      options.onSent?.();
      return sent;
    };
    return whenLive(this, send, { clock: this.clock, limitMs: WRITE_LIVE_LIMIT_MS, cancels: [options.cancel] });
  }

  private sendDesktop(requestId: string, payload: string): Promise<unknown> {
    if (this._view.restarting) return Promise.reject(notShown());
    return new Promise<unknown>((resolve, reject) => {
      this.desktops.set(requestId, {
        resolve,
        reject,
        timer: this.clock.setTimeout(
          () => this.settleDesktop(requestId, new RelayRequestError(t('native.relay.timed_out'), 'timeout')),
          this.desktopTimeoutMs,
        ),
      });
      this.relay.desktop(this.session, payload).then(
        (response) => {
          const record = (response.record && typeof response.record === 'object' ? response.record : {}) as RelayMessage;
          if (record.success === false) this.settleDesktop(requestId, new RelayRequestError(String(record.error ?? t('native.relay.host_refused')), 'host'));
        },
        (error: unknown) => this.settleDesktop(requestId, error instanceof Error ? error : new Error(String(error))),
      );
    });
  }

  private settleDesktop(requestId: string, error: Error | null, data?: unknown): void {
    const pending = this.desktops.get(requestId);
    if (!pending) return;
    this.desktops.delete(requestId);
    this.clock.clearTimeout(pending.timer);
    if (error) pending.reject(error);
    else pending.resolve(data);
    this.lookBack();
  }

  private endRunDue(): void {
    if (this.runDue !== null) this.clock.clearTimeout(this.runDue);
    this.runDue = null;
  }

  private awaitRun(): void {
    this.endRunDue();
    this.runDue = this.clock.setTimeout(() => {
      this.runDue = null;
      this.lookBack();
    }, RUN_START_LIMIT_MS);
  }

  async command(command: Record<string, unknown>, options?: { timeout?: boolean }): Promise<RelayMessage> {
    if (this._view.restarting) throw notShown();
    const { runsBegun } = this;
    this.underWay++;
    try {
      const response = await (options ? this.relay.request(this.session, command, options) : this.relay.request(this.session, command));
      const record = (response.record && typeof response.record === 'object' ? response.record : {}) as RelayMessage;
      if (record.success === false) throw new RelayRequestError(String(record.error ?? 'the agent refused the command'), 'host');
      if ((record.data as { disposition?: unknown } | undefined)?.disposition === 'started' && this.started && runsBegun === this.runsBegun) this.awaitRun();
      return record;
    } finally {
      this.underWay--;
      this.lookBack();
    }
  }

  private attachFresh(): void {
    this.snapshotted = false;
    this.attach();
  }

  private attach(): void {
    const attachment = ++this.attachment;
    this.haveSnapshot = false;
    this.historyEpoch++;
    if (this.lookingBack) this.unpaged = true;
    this.update({ status: 'attaching' });
    this.relay.attach(this.session, { historyPaging: !this.unpaged }).then(
      () => {
        if (attachment === this.attachment) this.reattached = false;
      },
      (error: unknown) => {
        if (attachment !== this.attachment || !this.started) return;
        if (!(error instanceof RelayRequestError) || error.kind !== 'host') return;
        if (error.message === ALREADY_ATTACHED && !this.reattached) {
          this.reattached = true;
          this.relay.detach(this.session).catch(() => undefined);
          this.attach();
          return;
        }
        this.end(refusal(error.message), stopDetails(error.reply ?? {}).stderr);
      },
    );
  }

  private turnSince(): number | null {
    const { working, startedAt } = this._view.transcript.agent;
    const entry = this.relay.sessions?.find(({ id }) => id === this.session);
    const since = entry?.state === 'working' ? Number(entry.since) : NaN;
    const listed = since > 0 && since <= this.clock.now() ? since : null;
    const sameTurn = working && startedAt !== null && (this.awayAt === null || listed === null || listed <= this.awayAt);
    return sameTurn ? startedAt : listed;
  }

  private detachNow(): void {
    this.attachment++;
    this.haveSnapshot = false;
    this.historyEpoch++;
    for (const [id, pending] of this.answers) this.settleAnswer(id, pending, new RelayRequestError(t('native.conversation.detached'), 'closed'));
    for (const id of [...this.desktops.keys()]) this.settleDesktop(id, new RelayRequestError(t('native.conversation.detached'), 'closed'));
  }

  private resync(): void {
    this.dropped = true;
    if (!this.haveSnapshot) return;
    this.relay.detach(this.session).catch(() => undefined);
    this.attach();
  }

  reload(): void {
    if (!this.started || this.suspended || !this.haveSnapshot || this.relay.state !== 'connected') return;
    this.relay.detach(this.session).catch(() => undefined);
    this.attach();
  }

  private end(reason: string, log: readonly string[] = NO_LOG): void {
    this.attachment++;
    this.haveSnapshot = false;
    this.historyEpoch++;
    this.restarted = null;
    this.update({ status: 'ended', endedReason: reason, endedLog: log.length ? log : NO_LOG, restarting: false });
  }

  private connection(state: string): void {
    if (!this.started || this.suspended || this._view.status === 'ended') return;
    if (state === 'connected') this.attachFresh();
    else {
      this.attachment++;
      this.haveSnapshot = false;
      this.awayAt ??= this.clock.now();
      this.update({ status: 'reconnecting' });
    }
  }

  private receive(message: RelayMessage): void {
    if (!this.started || this.suspended || message.session !== this.session || this._view.status === 'ended') return;
    switch (message.type) {
      case 'snapshot': {
        if (this._view.status !== 'attaching' && this._view.status !== 'live') return;
        const running = this._view.status === 'live' ? this.activeShell : null;
        this.haveSnapshot = true;
        this.snapshotted = true;
        this.endRunDue();
        let transcript = loadSnapshot(message, { now: this.clock.now(), previous: this._view.transcript, since: this.turnSince() });
        this.awayAt = null;
        if (this.dropped) {
          this.dropped = false;
          transcript = addNotice(transcript, 'warn', t('session.events.record_dropped'));
        }
        if (!transcript.agent.working) this.photos.clear();
        const file = (message.state as { sessionFile?: unknown } | undefined)?.sessionFile;
        this.sessionFile = typeof file === 'string' && file ? file : null;
        const lookingBack = this.lookingBack && this.unpaged;
        this.lookingBack = false;
        transcript = this.installHistory(message, transcript);
        if (running !== null) transcript = keepShell(this._view.transcript, transcript, running);
        if (this.restarted?.settled) this.restarted = null;
        this.update({ status: 'live', transcript, history: { older: this.hasOlder(), status: null }, restarting: this.restarted !== null });
        const chunk = this.pages[0] ? initialChunk(this.pages[0]) : null;
        if (chunk) this.fetchHistory(chunk, true);
        else if (lookingBack) this.loadOlder();
        return;
      }
      case 'event': {
        const desktop = desktopAnswer(message.record);
        if (desktop && this.desktops.has(desktop.requestId)) {
          if (desktop.ok) this.settleDesktop(desktop.requestId, null, desktop.data);
          else this.settleDesktop(desktop.requestId, new DesktopRequestError(desktop.message, desktop.code));
          return;
        }
        const outcome = surfaceOutcome(message.record);
        if (outcome) {
          for (const listener of [...this.outcomeListeners]) listener(outcome);
          return;
        }
        if (!this.haveSnapshot) return;
        const record = (message.record ?? {}) as Record<string, unknown>;
        if (record.type === 'extension_ui_request' && record.method === 'notify') this.notify(record);
        else if (record.type === 'bash_execution_update') {
          if (this.activeShell && typeof record.delta === 'string') this.setTranscript(shellOutput(this._view.transcript, this.activeShell, record.delta));
        } else {
          this.trackPhotos(record);
          if (record.type === 'agent_start') {
            this.runsBegun++;
            this.endRunDue();
          }
          this.setTranscript(applyRecord(this._view.transcript, record, this.clock.now()));
          this.lookBack();
        }
        return;
      }
      case 'resolved': {
        const id = String(message.id ?? '');
        const pending = this.answers.get(id);
        if (pending) this.settleAnswer(id, pending, null);
        this.setTranscript(resolveQuestion(this._view.transcript, id));
        return;
      }
      case 'detached':
        if (!this.haveSnapshot && !this.snapshotted && message.reason === AGENT_STOPPED) {
          const { exitCode, stderr } = stopDetails(message);
          this.end(exitCode == null ? t('native.session.agent_stopped') : t('native.session.agent_exited', { code: exitCode }), stderr);
        } else if (this.haveSnapshot) this.attach();
        return;
      case 'error': {
        const text = String(message.message ?? 'refused');
        const id = typeof message.id === 'string' ? message.id : null;
        if (id != null) {
          const pending = this.answers.get(id);
          if (pending) this.settleAnswer(id, pending, new RelayRequestError(text, 'host'));
        } else if (text === RECORD_TOO_LARGE) {
          this.resync();
        } else {
          this.end(refusal(text), stopDetails(message).stderr);
        }
        return;
      }
      default:
        return;
    }
  }

  private trackPhotos(record: Record<string, unknown>): void {
    if (record.type === 'agent_settled') this.photos.settle();
    if (record.type === 'agent_start') this.photos.begin();
    if (record.type !== 'message_start') return;
    const user = userOf((record.message ?? {}) as Record<string, unknown>);
    if (user) this.photos.delivered(user);
  }

  private setTranscript(transcript: TranscriptState): void {
    if (transcript !== this._view.transcript) this.update({ transcript });
  }

  private update(patch: Partial<ConversationView>): void {
    const next = { ...this._view, ...patch };
    if (next.status !== 'ended') {
      next.endedReason = null;
      next.endedLog = NO_LOG;
    }
    if (
      next.status === this._view.status &&
      next.endedReason === this._view.endedReason &&
      next.endedLog === this._view.endedLog &&
      next.transcript === this._view.transcript &&
      next.history === this._view.history &&
      next.restarting === this._view.restarting
    )
      return;
    this._view = next;
    for (const listener of [...this.listeners]) listener(next);
  }
}

function keepShown(shown: readonly Item[], shownOrigins: ReadonlyMap<string, ToolOrigin>, built: readonly Item[], builtOrigins: ReadonlyMap<string, ToolOrigin>): Item[] {
  const byCall = new Map<string, ToolItem>();
  const byResult = new Map<number, ToolItem>();
  for (const item of shown) {
    if (item.kind !== 'tool') continue;
    const origin = shownOrigins.get(item.key);
    if (!origin || origin.callId !== item.callId) continue;
    if (origin.call !== null) byCall.set(origin.call, item);
    else if (origin.result !== null) byResult.set(origin.result, item);
  }
  return built.map((item) => {
    if (item.kind !== 'tool') return item;
    const origin = builtOrigins.get(item.key);
    if (!origin) return item;
    const same = origin.call !== null ? byCall.get(origin.call) : undefined;
    if (same && same.callId === item.callId) return { ...same, key: item.key };
    const alone = origin.result !== null ? byResult.get(origin.result) : undefined;
    if (alone && alone.callId === item.callId) return { ...alone, key: item.key, name: item.name || alone.name, args: item.args };
    return item;
  });
}

function notShown(): RelayRequestError {
  return new RelayRequestError(t('phone.ui.switching'), 'not-connected');
}

function notReloaded(error: string): RelayRequestError {
  return new RelayRequestError(t('phone.ui.reload_failed', { error }), 'unsupported');
}

function refusal(reason: string): string {
  return t('native.session.refused', { reason });
}

function stopDetails(message: Record<string, unknown>): { exitCode: number | null; stderr: string[] } {
  const code = message.exitCode;
  const exitCode = typeof code === 'number' && Number.isInteger(code) && code >= -(2 ** 31) && code < 2 ** 31 ? code : null;
  const stderr: string[] = [];
  if (Array.isArray(message.stderr)) {
    for (const raw of message.stderr as unknown[]) {
      if (typeof raw !== 'string') continue;
      const line = raw.replace(/[\r\n]+$/, '');
      if (!line.trim()) continue;
      const chars = Array.from(line);
      stderr.push(chars.length > STDERR_MAX_LINE_CHARS ? `${chars.slice(0, STDERR_MAX_LINE_CHARS - 1).join('')}…` : line);
      if (stderr.length > STDERR_MAX_LINES) stderr.shift();
    }
  }
  return { exitCode, stderr };
}

function withImages(command: Record<string, unknown>, images?: readonly OutgoingImage[]): Record<string, unknown> {
  if (images?.length) command.images = images.map(({ type, mimeType, data }) => ({ type, mimeType, data }));
  return command;
}
