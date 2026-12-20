// One sign-in helper on a machine over the relay. Answers go out once in `login_input` and are
// never kept, logged or stored.

import { t } from '../i18n';
import type { Capabilities } from '../relay/capabilities';
import { systemClock, type Clock } from '../relay/clock';
import type { RelayMessage } from '../relay/protocol';
import { parseLoginMessage, type AuthPrompt, type ProviderInfo } from './model';

export interface LoginPort {
  readonly capabilities: Capabilities;
  send(message: RelayMessage): void;
  subscribe(listener: (message: RelayMessage) => void): () => void;
  onState?(listener: (state: string) => void): () => void;
}

export interface Flow {
  seq: number;
  providerId: string;
  provider: string;
  log: string[];
  authUrl: { url: string; instructions: string | null } | null;
  device: { code: string; uri: string } | null;
  prompt: { id: number; prompt: AuthPrompt } | null;
  finished: { ok: true } | { ok: false; error: string } | null;
}

export interface LoginState {
  phase: 'opening' | 'open' | 'closed' | 'unoffered';
  providers: ProviderInfo[];
  error: string | null;
  flow: Flow | null;
  dropped: boolean;
  stopping: boolean;
  retryable: boolean;
  startsIn: number | null;
}

export const CANCEL_DRAIN_MS = 3000;

export const OPEN_LIMIT_MS = 10000;

/** In English (the tests' reference); shown in the active language (`native.providers.open_timed_out`). */
export const OPEN_TIMED_OUT = `The sign-in helper on the machine did not start within ${OPEN_LIMIT_MS / 1000} seconds, so it was stopped. Try again to start a new one.`;

export const MIN_HELPER_GAP_MS = 1000;

const MAX_WAIT_MS = 30000;

export function helperBackoffMs(cancels: number): number {
  if (cancels <= 3) return 0;
  return Math.min(2000 * 2 ** (cancels - 4), MAX_WAIT_MS);
}

let helpers = 0;

interface HelperLimit {
  lastOpenAt: number | null;
  cancels: number;
}

/** Every machine's limit, by machine id, for the app's life: a new visit of the screen keeps it. */
const limits = new Map<string, HelperLimit>();

function limitOf(machineId: string | undefined): HelperLimit {
  if (machineId === undefined) return { lastOpenAt: null, cancels: 0 };
  let limit = limits.get(machineId);
  if (!limit) {
    limit = { lastOpenAt: null, cancels: 0 };
    limits.set(machineId, limit);
  }
  return limit;
}

export function resetHelperLimits(): void {
  limits.clear();
}

export interface LoginSessionOptions {
  machineId?: string;
}

export class LoginSession {
  private helperId = `gn-login-${++helpers}`;
  private state: LoginState;
  private readonly listeners = new Set<() => void>();
  private stopMessages: (() => void) | null = null;
  private stopState: (() => void) | null = null;
  private closed = false;
  private closeSent = false;
  private hostClosed = false;
  private flows = 0;
  private drainTimer: unknown = null;
  private openTimer: unknown = null;
  private startTimer: unknown = null;
  private openSent = false;
  private abandoned = false;
  private readonly limit: HelperLimit;

  constructor(
    private readonly port: LoginPort,
    private readonly clock: Clock = systemClock,
    options: LoginSessionOptions = {},
  ) {
    this.limit = limitOf(options.machineId);
    this.state = { phase: port.capabilities.login ? 'opening' : 'unoffered', providers: [], error: null, flow: null, dropped: false, stopping: false, retryable: false, startsIn: null };
  }

  get id(): string {
    return this.helperId;
  }

  snapshot = (): LoginState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  open(): void {
    if (this.state.phase !== 'opening' || this.stopMessages) return;
    this.stopMessages = this.port.subscribe((message) => this.receive(message));
    this.stopState = this.port.onState?.((state) => state !== 'connected' && this.drop()) ?? null;
    if (this.waitMs(helperBackoffMs(this.limit.cancels)) > 0) this.scheduleOpen(helperBackoffMs(this.limit.cancels));
    else this.sendOpen();
  }

  private waitMs(backoff: number): number {
    const now = this.clock.now();
    if (this.limit.lastOpenAt !== null && this.limit.lastOpenAt > now) this.limit.lastOpenAt = now;
    const last = this.limit.lastOpenAt;
    const wait = last === null ? backoff : last + Math.max(MIN_HELPER_GAP_MS, backoff) - now;
    return Math.min(Math.max(0, wait), MAX_WAIT_MS);
  }

  retry(): void {
    if (this.closed || !this.state.retryable) return;
    this.helperId = `gn-login-${++helpers}`;
    this.hostClosed = false;
    this.abandoned = false;
    this.openSent = false;
    this.set({ phase: 'opening', error: null, retryable: false, flow: null });
    this.scheduleOpen(0);
  }

  private sendOpen(): boolean {
    this.limit.lastOpenAt = this.clock.now();
    if (!this.trySend({ type: 'login_open', id: this.helperId })) return false;
    this.openSent = true;
    this.clearOpen();
    this.openTimer = this.clock.setTimeout(() => this.openTimedOut(), OPEN_LIMIT_MS);
    return true;
  }

  private scheduleOpen(backoff: number): void {
    this.startTimer = null;
    if (this.closed) return;
    const wait = this.waitMs(backoff);
    if (wait > 0) {
      this.set({ startsIn: wait });
      this.startTimer = this.clock.setTimeout(() => this.scheduleOpen(backoff), wait);
      return;
    }
    this.set({ startsIn: null });
    if (!this.sendOpen()) this.set({ phase: 'closed', stopping: false });
  }

  private openTimedOut(): void {
    this.openTimer = null;
    if (this.closed || this.state.phase !== 'opening') return;
    this.abandoned = true;
    this.trySend({ type: 'login_close', id: this.helperId });
    this.set({ phase: 'closed', stopping: false, startsIn: null, flow: null, error: t('native.providers.open_timed_out', { seconds: OPEN_LIMIT_MS / 1000 }), retryable: true });
  }

  private clearOpen(): void {
    if (this.openTimer !== null) this.clock.clearTimeout(this.openTimer);
    this.openTimer = null;
  }

  private clearTimers(): void {
    this.clearDrain();
    this.clearOpen();
    if (this.startTimer !== null) this.clock.clearTimeout(this.startTimer);
    this.startTimer = null;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    this.sendClose();
    this.unsubscribe();
    this.set({ phase: this.state.phase === 'unoffered' ? 'unoffered' : 'closed', startsIn: null });
  }

  private drop(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    this.unsubscribe();
    if (this.state.phase === 'unoffered') return;
    this.set({ phase: 'closed', flow: null, dropped: true, stopping: false, startsIn: null, retryable: false, error: t('native.providers.connection_dropped') });
  }

  private sendClose(): void {
    if (this.closeSent || !this.openSent || (this.state.phase !== 'opening' && this.state.phase !== 'open')) return;
    this.closeSent = true;
    this.trySend({ type: 'login_close', id: this.id });
  }

  private unsubscribe(): void {
    this.stopMessages?.();
    this.stopMessages = null;
    this.stopState?.();
    this.stopState = null;
  }

  begin(provider: ProviderInfo, oauth: boolean): void {
    if (this.state.stopping || this.state.flow) return;
    if (!this.input({ type: 'login', provider: provider.id, authType: oauth ? 'oauth' : 'api_key' })) return;
    this.set({ flow: { seq: ++this.flows, providerId: provider.id, provider: provider.name, log: [], authUrl: null, device: null, prompt: null, finished: null } });
  }

  /**
   * The answer to prompt `prompt` of flow `flow`, in one `login_input`, only while that prompt of
   * that flow is the one shown; kept nowhere.
   */
  answer(flow: number, prompt: number, value: string): void {
    const current = this.state.flow;
    if (!current?.prompt || current.seq !== flow || current.prompt.id !== prompt) return;
    this.set({ flow: { ...current, prompt: null } });
    // An answer that can't go out ends the flow, saying so (never the answer itself).
    if (!this.input({ type: 'response', id: prompt, value })) {
      this.set({ flow: { ...current, prompt: null, finished: { ok: false, error: t('native.providers.answer_not_sent') } }, error: null });
    }
  }

  cancel(): void {
    const flow = this.state.flow;
    if (flow && !flow.finished && this.state.phase === 'open') {
      if (flow.prompt) this.input({ type: 'cancel_prompt', id: flow.prompt.id });
      if (this.input({ type: 'cancel' })) {
        this.limit.cancels += 1;
        this.set({ flow: null, stopping: true });
        this.drainTimer = this.clock.setTimeout(() => this.replaceHelper(), CANCEL_DRAIN_MS);
        return;
      }
    }
    this.set({ flow: null });
  }

  private clearDrain(): void {
    if (this.drainTimer !== null) this.clock.clearTimeout(this.drainTimer);
    this.drainTimer = null;
  }

  private replaceHelper(): void {
    this.clearDrain();
    if (this.closed || !this.state.stopping || this.state.phase !== 'open') return;
    this.trySend({ type: 'login_close', id: this.helperId });
    this.helperId = `gn-login-${++helpers}`;
    this.hostClosed = false;
    this.openSent = false;
    this.set({ phase: 'opening', error: null, flow: null });
    this.scheduleOpen(helperBackoffMs(this.limit.cancels));
  }

  logout(provider: ProviderInfo): void {
    if (!this.state.providers.some((p) => p.id === provider.id && p.configured && p.source === 'stored')) return;
    this.input({ type: 'logout', provider: provider.id });
  }

  private input(request: RelayMessage): boolean {
    if (this.state.phase !== 'open') return false;
    return this.trySend({ type: 'login_input', id: this.id, request });
  }

  private trySend(message: RelayMessage): boolean {
    try {
      this.port.send(message);
      return true;
    } catch {
      // Never the message itself: it may carry an answer.
      this.set({ error: t('native.providers.machine_not_connected') });
      return false;
    }
  }

  private receive(message: RelayMessage): void {
    if (message.id !== this.helperId || this.closed || this.abandoned) return;
    switch (message.type) {
      case 'login_opened':
        if (this.state.phase !== 'opening' || this.hostClosed || !this.openSent) return;
        this.clearOpen();
        this.set({ phase: 'open', error: null, stopping: false });
        this.input({ type: 'list' });
        return;
      case 'login_closed':
        this.hostClosed = true;
        this.clearDrain();
        this.clearOpen();
        this.set({ phase: 'closed', stopping: false, error: this.state.error ?? t('providers.error.helper_stopped') });
        return;
      case 'error': {
        // The relay's refusal never repeats what it carried.
        const error = typeof message.message === 'string' ? message.message : t('native.providers.refused');
        if (this.state.phase === 'opening') {
          this.clearOpen();
          this.set({ phase: 'closed', stopping: false });
        }
        const flow = this.state.flow;
        if (flow && !flow.finished) {
          this.set({ flow: { ...flow, prompt: null, finished: { ok: false, error } }, error });
          this.sendClose();
          this.closed = true;
          this.unsubscribe();
          this.set({ phase: 'closed' });
          return;
        }
        this.set({ error });
        return;
      }
      case 'login_message':
        return this.handle(message.message);
      default:
    }
  }

  private handle(raw: unknown): void {
    const message = parseLoginMessage(raw);
    if (!message) return;
    const flow = this.state.flow && !this.state.flow.finished ? this.state.flow : null;
    if (this.state.stopping) {
      if (message.type === 'error' || message.type === 'done') this.replaceHelper();
      return;
    }
    switch (message.type) {
      case 'ready':
        return;
      case 'providers':
        return this.set({ providers: message.providers });
      case 'prompt':
        if (flow) this.set({ flow: { ...flow, prompt: { id: message.id, prompt: message.prompt } } });
        return;
      case 'prompt_dismissed':
        if (flow?.prompt?.id === message.id) this.set({ flow: { ...flow, prompt: null } });
        return;
      case 'event': {
        if (!flow) return;
        const e = message.event;
        if (e.type === 'auth_url') this.set({ flow: { ...flow, authUrl: { url: e.url, instructions: e.instructions } } });
        else if (e.type === 'device_code') this.set({ flow: { ...flow, device: { code: e.userCode, uri: e.verificationUri } } });
        else if (e.type === 'info' || e.type === 'progress') this.set({ flow: { ...flow, log: [...flow.log, e.message] } });
        return;
      }
      case 'done': {
        if (flow && (message.provider === null || message.provider === flow.providerId)) {
          this.limit.cancels = 0;
          this.set({ flow: { ...flow, prompt: null, finished: { ok: true } } });
        }
        this.input({ type: 'list' });
        return;
      }
      case 'error':
        if (flow) {
          this.limit.cancels = 0;
          this.set({ flow: { ...flow, prompt: null, finished: { ok: false, error: message.message } } });
        } else this.set({ error: message.message });
        return;
    }
  }

  private set(patch: Partial<LoginState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}
