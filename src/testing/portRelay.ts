import type { ConversationRelay } from '../conversation/relayPort';
import type { ConnectionState } from '../relay/client';
import { RelayRequestError } from '../relay/client';
import type { RelayMessage, SessionEntry } from '../relay/protocol';

export interface Deferred {
  resolve(message: RelayMessage): void;
  reject(error: Error): void;
}

export class PortRelay implements ConversationRelay {
  state: ConnectionState = 'connected';
  capabilities = { restartIfIdle: true };
  sessions: SessionEntry[] = [];
  readonly restarts: { session: string; cwd: string; resume: string; answer: { resolve(): void; reject(error: Error): void } }[] = [];
  readonly sent: RelayMessage[] = [];
  readonly attaches: { session: string; historyPaging: boolean; answer: Deferred }[] = [];
  readonly detaches: string[] = [];
  readonly requests: { session: string; command: Record<string, unknown>; timeout: boolean; answer: Deferred }[] = [];
  readonly desktops: { session: string; payload: string; answer: Deferred }[] = [];
  private stateListeners = new Set<(state: ConnectionState) => void>();
  private listeners = new Set<(message: RelayMessage) => void>();

  onState(listener: (state: ConnectionState) => void) {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }
  subscribe(listener: (message: RelayMessage) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  get listening(): number {
    return this.listeners.size + this.stateListeners.size;
  }
  attach(session: string, options: { historyPaging?: boolean } = {}): Promise<RelayMessage> {
    if (this.state !== 'connected') return Promise.reject(new RelayRequestError('not connected', 'not-connected'));
    return new Promise((resolve, reject) => this.attaches.push({ session, historyPaging: options.historyPaging === true, answer: { resolve, reject } }));
  }
  detach(session: string): Promise<RelayMessage> {
    this.detaches.push(session);
    return Promise.resolve({ type: 'detached', session });
  }
  send(message: RelayMessage): void {
    if (this.state !== 'connected') throw new RelayRequestError('not connected', 'not-connected');
    this.sent.push(message);
  }
  request(session: string, command: Record<string, unknown>, options: { timeout?: boolean } = {}): Promise<RelayMessage> {
    return new Promise((resolve, reject) => this.requests.push({ session, command, timeout: options.timeout !== false, answer: { resolve, reject } }));
  }
  restart(session: string, cwd: string, resume: string): Promise<void> {
    return new Promise((resolve, reject) => this.restarts.push({ session, cwd, resume, answer: { resolve, reject } }));
  }
  desktop(session: string, payload: string): Promise<RelayMessage> {
    if (this.state !== 'connected') return Promise.reject(new RelayRequestError('not connected', 'not-connected'));
    return new Promise((resolve, reject) => this.desktops.push({ session, payload, answer: { resolve, reject } }));
  }

  deliver(message: RelayMessage): void {
    if (message.type === 'snapshot') {
      const pending = this.attaches.find((a) => a.session === message.session);
      pending?.answer.resolve(message);
    }
    for (const listener of [...this.listeners]) listener(message);
  }
  setState(state: ConnectionState): void {
    this.state = state;
    for (const listener of [...this.stateListeners]) listener(state);
  }
}
