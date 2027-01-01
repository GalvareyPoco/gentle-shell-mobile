import { t } from '../i18n';
import { ALREADY_ATTACHED, RelayRequestError } from '../relay/client';
import { systemClock, type Clock } from '../relay/clock';
import { notDone } from '../relay/errors';
import type { ConfigWriteCapability, DesktopMethod, DesktopWriteMethod } from '../relay/desktop';
import type { RelayMessage } from '../relay/protocol';
import { LinkDownError, type WriteCancel } from './liveWait';
import type { ConversationRelay } from './relayPort';
import { QueuedPhotos } from './queuedPhotos';
import { notShown, SessionRequests, type CommandWriteOptions } from './requests';
import { serverPath } from './files';
import { HistoryPaging, NO_HISTORY, type HistoryView } from './paging';
import { surfaceOutcome, type SurfaceOutcome } from './surfaces';
import {
  addCommandOutput,
  addNotice,
  applyRecord,
  emptyTranscript,
  endSteps,
  finishShell,
  loadSnapshot,
  rejectShell,
  keepShell,
  shellOutput,
  startShell,
  userOf,
} from './transcript';
import { turnBegan, turnKeeperOf } from './turns';
import type { AnswerPayload, CommandOutputItem, NoticeTone, OutgoingImage, QueuedMessage, TranscriptState } from './types';

export type ConversationStatus = 'idle' | 'attaching' | 'live' | 'reconnecting' | 'ended';

export type { HistoryView };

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
export const SHELL_ATTACHMENTS = 'Shell commands cannot carry attachments. Remove them or drop the leading !.';
const SHELL_FAILED: RelayMessage = Object.freeze({ type: 'response', command: 'bash', success: false });
const MODELS_CHANGED = 'available_models_changed';
const NO_LOG: readonly string[] = Object.freeze([]);
const AGENT_STOPPED = "the session's agent stopped";
const AGENT_FAILED = "session's agent stopped";
const RESTART_CHANGED = 'folder or conversation changed';
export const STDERR_MAX_LINES = 12;
export const STDERR_MAX_LINE_CHARS = 240;

interface Capture {
  id: number;
  command: string;
  notices: CommandOutputItem['notices'];
  replied: number | null;
}

export class ConversationSession {
  readonly session: string;
  readonly photos: QueuedPhotos;
  private readonly relay: ConversationRelay;
  readonly clock: Clock;
  private readonly requests: SessionRequests;
  private readonly paging: HistoryPaging;
  private _view: ConversationView = { status: 'idle', endedReason: null, endedLog: NO_LOG, transcript: emptyTranscript(), history: NO_HISTORY, restarting: false };
  private readonly listeners = new Set<(view: ConversationView) => void>();
  private readonly outcomeListeners = new Set<(outcome: SurfaceOutcome) => void>();
  private readonly modelsListeners = new Set<() => void>();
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
  private sessionFile: string | null = null;
  private restarted: { settled: boolean } | null = null;
  private endStop: (() => void) | null = null;
  private stopping = false;

  constructor(options: ConversationSessionOptions) {
    this.relay = options.relay;
    this.session = options.session;
    this.photos = options.photos ?? new QueuedPhotos();
    this.clock = options.clock ?? systemClock;
    this.requests = new SessionRequests({
      relay: this.relay,
      session: this.session,
      clock: this.clock,
      answerTimeoutMs: options.answerTimeoutMs ?? DEFAULT_ANSWER_TIMEOUT_MS,
      desktopTimeoutMs: options.desktopTimeoutMs ?? DEFAULT_DESKTOP_TIMEOUT_MS,
      chat: this,
      change: (edit) => this.setTranscript(edit(this._view.transcript)),
      settled: () => this.paging.settled(),
    });
    this.paging = new HistoryPaging({
      view: () => this._view,
      busy: () => this.requests.busy || this._view.transcript.agent.working,
      command: (command) => this.command(command),
      change: (part) => this.update(part),
      reload: () => this.reload(),
    });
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

  onModelsChanged(listener: () => void): () => void {
    this.modelsListeners.add(listener);
    return () => void this.modelsListeners.delete(listener);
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
    this.keepTurn(this.awayAt);
    const suspended = this.suspended;
    this.suspended = false;
    this.attachment++;
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
    this.requests.close(t('native.conversation.stopped_error'));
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
        const data = (record.data ?? {}) as { exitCode?: unknown; output?: unknown; cancelled?: unknown };
        const code = typeof data.exitCode === 'number' ? data.exitCode : null;
        this.setTranscript(finishShell(this._view.transcript, key, code, typeof data.output === 'string' ? data.output : null, data.cancelled === true));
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
    const sent = steer ? this.photos.queueing(text, images ?? [], () => this.command(command)) : this.command(command);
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
    return message.images ? this.photos.queueing(message.text, message.images, () => this.command(command)) : this.command(command);
  }

  abort(): Promise<RelayMessage> {
    const sent = this.command({ type: 'abort' });
    this.stopping = this._view.transcript.agent.working;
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
    sent.then(end, (error: unknown) => {
      if (!notDone(error)) return;
      this.stopping = false;
      end();
    });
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
    this.paging.older();
  }

  retryHistory(): void {
    this.paging.retry();
  }

  answer(questionId: string, payload: AnswerPayload): Promise<void> {
    return this.requests.answer(questionId, payload);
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

  desktopRequest(method: DesktopMethod, params: Record<string, unknown> = {}): Promise<unknown> {
    return this.requests.desktop(method, params);
  }

  desktopWrite(method: DesktopWriteMethod, params: Record<string, unknown> = {}, options: { cancel?: WriteCancel } = {}): Promise<unknown> {
    return this.requests.desktopWrite(method, params, options.cancel);
  }

  desktopConfigWrite(capability: ConfigWriteCapability, params: Record<string, unknown>): Promise<unknown> {
    return this.requests.configWrite(capability, params);
  }

  commandWrite(command: Record<string, unknown>, options: CommandWriteOptions = {}): Promise<RelayMessage> {
    return this.requests.commandWrite(command, options);
  }

  command(command: Record<string, unknown>, options?: { timeout?: boolean }): Promise<RelayMessage> {
    return this.requests.command(command, options);
  }

  private attachFresh(): void {
    this.snapshotted = false;
    this.attach();
  }

  private attach(): void {
    const attachment = ++this.attachment;
    this.haveSnapshot = false;
    this.update({ status: 'attaching' });
    this.relay.attach(this.session, this.paging.attaches()).then(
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
        this.refused(error.message, error.reply ?? {});
      },
    );
  }

  private keepTurn(awayAt: number): void {
    const { loaded, agent } = this._view.transcript;
    if (!loaded) return;
    const keeper = turnKeeperOf(this.relay, this.session);
    if (agent.working && agent.startedAt !== null && this._view.status !== 'ended') keeper.keep(this.relay, this.session, agent.startedAt, awayAt);
    else keeper.forget();
  }

  private turnSince(messages: unknown): number | null {
    const { working, startedAt } = this._view.transcript.agent;
    const left = working && startedAt !== null ? { startedAt, awayAt: this.awayAt, watched: false } : turnKeeperOf(this.relay, this.session).kept;
    const entry = this.relay.sessions?.find(({ id }) => id === this.session);
    const past = (at: number | null): number | null => (at !== null && at > 0 && at <= this.clock.now() ? at : null);
    const listed = past(entry?.state === 'waiting' || entry?.state === 'working' ? Number(entry.since) : null);
    if (left === null) return listed;
    if (left.watched || left.awayAt === null) return left.startedAt;
    const began = past(turnBegan(messages));
    const first = began ?? listed;
    return first === null || first <= left.awayAt ? left.startedAt : first;
  }

  private detachNow(): void {
    this.attachment++;
    this.haveSnapshot = false;
    this.requests.close(t('native.conversation.detached'));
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

  private refused(why: string, message: Record<string, unknown>): void {
    const { exitCode, stderr } = stopDetails(message);
    this.end(refusal(why), stderr, exitCode !== null || why.includes(AGENT_FAILED));
  }

  private end(reason: string, log: readonly string[], failed: boolean): void {
    this.attachment++;
    this.haveSnapshot = false;
    this.restarted = null;
    this.update({ status: 'ended', transcript: endSteps(this._view.transcript, !failed), endedReason: reason, endedLog: log.length ? log : NO_LOG, restarting: false });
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
    if (this.requests.receive(message)) return;
    switch (message.type) {
      case 'snapshot': {
        if (this._view.status !== 'attaching' && this._view.status !== 'live') return;
        const running = this._view.status === 'live' ? this.activeShell : null;
        this.haveSnapshot = true;
        this.snapshotted = true;
        this.requests.forgetRun();
        let transcript = loadSnapshot(message, { now: this.clock.now(), previous: this._view.transcript, since: this.turnSince(message.messages), queue: this.photos.listed });
        turnKeeperOf(this.relay, this.session).forget();
        this.awayAt = null;
        this.stopping &&= transcript.agent.working;
        if (this.dropped) {
          this.dropped = false;
          transcript = addNotice(transcript, 'warn', t('session.events.record_dropped'));
        }
        if (!transcript.agent.working) this.photos.clear();
        const file = (message.state as { sessionFile?: unknown } | undefined)?.sessionFile;
        this.sessionFile = typeof file === 'string' && file ? file : null;
        this.paging.load(message, transcript, (read, history) => {
          if (this.restarted?.settled) this.restarted = null;
          const shown = running === null ? read : keepShell(this._view.transcript, read, running);
          this.update({ status: 'live', transcript: shown, history, restarting: this.restarted !== null });
        });
        return;
      }
      case 'event': {
        const outcome = surfaceOutcome(message.record);
        if (outcome) {
          for (const listener of [...this.outcomeListeners]) listener(outcome);
          return;
        }
        const record = (message.record ?? {}) as Record<string, unknown>;
        if (record.type === MODELS_CHANGED) {
          for (const listener of [...this.modelsListeners]) listener();
          return;
        }
        if (!this.haveSnapshot) return;
        if (record.type === 'extension_ui_request' && record.method === 'notify') this.notify(record);
        else if (record.type === 'bash_execution_update') {
          if (this.activeShell && typeof record.delta === 'string') this.setTranscript(shellOutput(this._view.transcript, this.activeShell, record.delta));
        } else {
          this.trackPhotos(record);
          if (record.type === 'agent_start') this.requests.runBegan();
          const settles = record.type === 'agent_settled';
          const ends = settles || record.type === 'tool_execution_end';
          this.setTranscript(applyRecord(this._view.transcript, ends && this.stopping ? { ...record, aborted: true } : record, this.clock.now()));
          if (settles) this.stopping = false;
          this.paging.settled();
        }
        return;
      }
      case 'detached':
        if (!this.haveSnapshot && !this.snapshotted && message.reason === AGENT_STOPPED) {
          const { exitCode, stderr } = stopDetails(message);
          this.end(exitCode == null ? t('native.session.agent_stopped') : t('native.session.agent_exited', { code: exitCode }), stderr, exitCode != null);
        } else if (this.haveSnapshot) this.attach();
        return;
      case 'error': {
        const text = String(message.message ?? 'refused');
        if (text === RECORD_TOO_LARGE) this.resync();
        else this.refused(text, message);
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
    if (next.transcript.agent.queue !== this._view.transcript.agent.queue) this.photos.listed = next.transcript.agent.queue;
    this._view = next;
    for (const listener of [...this.listeners]) listener(next);
  }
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
