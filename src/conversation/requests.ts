import { t } from '../i18n';
import { RelayRequestError } from '../relay/client';
import type { Clock, TimerHandle } from '../relay/clock';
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
import { whenLive, WRITE_LIVE_LIMIT_MS, type LiveSource, type WriteCancel } from './liveWait';
import type { ConversationRelay } from './relayPort';
import { recordAnswer, resolveQuestion, setQuestionState } from './transcript';
import type { AnswerPayload, TranscriptState } from './types';

export const RUN_START_LIMIT_MS = 5000;

export interface CommandWriteOptions {
  cancel?: WriteCancel;
  timeout?: boolean;
  onSent?: () => void;
}

export interface SessionRequestsOptions {
  relay: Pick<ConversationRelay, 'request' | 'desktop' | 'send'>;
  session: string;
  clock: Clock;
  answerTimeoutMs: number;
  desktopTimeoutMs: number;
  chat: LiveSource & { readonly view: { readonly restarting: boolean } };
  change(edit: (transcript: TranscriptState) => TranscriptState): void;
  settled(): void;
}

interface Waiting {
  end(error: Error | null, data?: unknown): void;
}

export class SessionRequests {
  private readonly answers = new Map<string, Waiting>();
  private readonly desktops = new Map<string, Waiting>();
  private desktopSeq = 0;
  private underWay = 0;
  private runDue: TimerHandle | null = null;
  private runsBegun = 0;

  constructor(private readonly options: SessionRequestsOptions) {}

  get busy(): boolean {
    return this.underWay > 0 || this.answers.size > 0 || this.desktops.size > 0 || this.runDue !== null;
  }

  async command(command: Record<string, unknown>, options?: { timeout?: boolean }): Promise<RelayMessage> {
    const { relay, session, chat } = this.options;
    if (chat.view.restarting) throw notShown();
    const { runsBegun } = this;
    this.underWay++;
    try {
      const record = recordOf(await (options ? relay.request(session, command, options) : relay.request(session, command)));
      if (record.success === false) throw new RelayRequestError(String(record.error ?? 'the agent refused the command'), 'host');
      if ((record.data as { disposition?: unknown } | undefined)?.disposition === 'started' && chat.view.status !== 'idle' && runsBegun === this.runsBegun) this.awaitRun();
      return record;
    } finally {
      this.underWay--;
      this.options.settled();
    }
  }

  commandWrite(command: Record<string, unknown>, { cancel, timeout, onSent }: CommandWriteOptions = {}): Promise<RelayMessage> {
    return this.onceLive(() => {
      const sent = timeout === false ? this.command(command, { timeout: false }) : this.command(command);
      onSent?.();
      return sent;
    }, cancel);
  }

  desktop(method: DesktopMethod, params: Record<string, unknown>): Promise<unknown> {
    return this.toDesktop((requestId) => desktopPayload(requestId, method, params));
  }

  desktopWrite(method: DesktopWriteMethod, params: Record<string, unknown>, cancel?: WriteCancel): Promise<unknown> {
    try {
      checkDesktopMethod(method, 'writes');
    } catch (error) {
      return Promise.reject(error);
    }
    return this.onceLive(() => this.desktop(method, params), cancel);
  }

  configWrite(capability: ConfigWriteCapability, params: Record<string, unknown>): Promise<unknown> {
    return this.toDesktop((requestId) => configWritePayload(capability, requestId, params), forgetConfigWritePayload);
  }

  answer(questionId: string, payload: AnswerPayload): Promise<void> {
    const { relay, session, chat, change, answerTimeoutMs } = this.options;
    if (chat.view.restarting) return Promise.reject(notShown());
    this.answers.get(questionId)?.end(new RelayRequestError(t('native.conversation.answered_again'), 'closed'));
    change((transcript) => setQuestionState(transcript, questionId, { state: 'sending', error: '' }));
    return new Promise<void>((resolve, reject) => {
      const waiting = this.wait(this.answers, questionId, answerTimeoutMs, (error) => {
        change((transcript) => (error ? setQuestionState(transcript, questionId, { state: 'open', error: error.message }) : recordAnswer(transcript, questionId)));
        if (error) reject(error);
        else resolve();
      });
      try {
        relay.send({ type: 'answer', session, id: questionId, ...payload });
      } catch (error) {
        waiting.end(asError(error));
      }
    });
  }

  receive(message: RelayMessage): boolean {
    if (message.type === 'event') {
      const answer = desktopAnswer(message.record);
      const waiting = answer && this.desktops.get(answer.requestId);
      if (!waiting) return false;
      if (answer.ok) waiting.end(null, answer.data);
      else waiting.end(new DesktopRequestError(answer.message, answer.code));
      return true;
    }
    if (message.type === 'resolved') {
      const id = String(message.id ?? '');
      this.answers.get(id)?.end(null);
      this.options.change((transcript) => resolveQuestion(transcript, id));
      return true;
    }
    if (message.type !== 'error' || typeof message.id !== 'string') return false;
    this.answers.get(message.id)?.end(new RelayRequestError(String(message.message ?? 'refused'), 'host'));
    return true;
  }

  runBegan(): void {
    this.runsBegun++;
    this.forgetRun();
  }

  forgetRun(): void {
    if (this.runDue !== null) this.options.clock.clearTimeout(this.runDue);
    this.runDue = null;
  }

  close(why: string): void {
    this.forgetRun();
    for (const waiting of this.answers.values()) waiting.end(new RelayRequestError(why, 'closed'));
    for (const waiting of [...this.desktops.values()]) waiting.end(new RelayRequestError(why, 'closed'));
  }

  private onceLive<T>(send: () => Promise<T>, cancel?: WriteCancel): Promise<T> {
    return whenLive(this.options.chat, send, { clock: this.options.clock, limitMs: WRITE_LIVE_LIMIT_MS, cancels: [cancel] });
  }

  private toDesktop(build: (requestId: string) => string, sent?: (payload: string) => void): Promise<unknown> {
    const { relay, session, chat, desktopTimeoutMs } = this.options;
    const requestId = `gn-desktop-${++this.desktopSeq}`;
    let payload: string;
    try {
      payload = build(requestId);
    } catch (error) {
      return Promise.reject(error);
    }
    const answered = new Promise<unknown>((resolve, reject) => {
      if (chat.view.restarting) return reject(notShown());
      const waiting = this.wait(this.desktops, requestId, desktopTimeoutMs, (error, data) => (error ? reject(error) : resolve(data)));
      relay.desktop(session, payload).then(
        (response) => {
          const record = recordOf(response);
          if (record.success === false) waiting.end(new RelayRequestError(String(record.error ?? t('native.relay.host_refused')), 'host'));
        },
        (error: unknown) => waiting.end(asError(error)),
      );
    });
    sent?.(payload);
    return answered;
  }

  private wait(all: Map<string, Waiting>, id: string, limitMs: number, ended: Waiting['end']): Waiting {
    const { clock, settled } = this.options;
    const timer = clock.setTimeout(() => waiting.end(new RelayRequestError(t('native.relay.timed_out'), 'timeout')), limitMs);
    const waiting: Waiting = {
      end: (error, data) => {
        if (all.get(id) !== waiting) return;
        all.delete(id);
        clock.clearTimeout(timer);
        ended(error, data);
        settled();
      },
    };
    all.set(id, waiting);
    return waiting;
  }

  private awaitRun(): void {
    this.forgetRun();
    this.runDue = this.options.clock.setTimeout(() => {
      this.runDue = null;
      this.options.settled();
    }, RUN_START_LIMIT_MS);
  }
}

export function notShown(): RelayRequestError {
  return new RelayRequestError(t('phone.ui.switching'), 'not-connected');
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

const recordOf = ({ record }: RelayMessage): RelayMessage => (record && typeof record === 'object' ? record : {}) as RelayMessage;
