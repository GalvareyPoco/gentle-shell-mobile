import type { RelayClient } from '../relay/client';
import { systemClock, type Clock } from '../relay/clock';
import type { RelayMessage } from '../relay/protocol';
import { attachTerminal, closeTerminal, openTerminal, resizeTerminal, sendTerminalInput } from '../relay/terminals';
import { encodeInput } from './input';
import { OutputDecoder } from './output';
import { ResizeDebouncer } from './resize';

export interface TerminalSink {
  reset(): void;
  write(text: string): void;
}

export type TerminalRelay = Pick<RelayClient, 'tool' | 'notice' | 'subscribe' | 'onState' | 'state'>;

export type TerminalState = 'idle' | 'opening' | 'attaching' | 'attached' | 'detached' | 'exited' | 'closed' | 'failed';

export const LOCAL_REPLAY = 256 * 1024;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class TerminalSession {
  terminal: string | null = null;
  private readonly relay: TerminalRelay;
  private _state: TerminalState = 'idle';
  private _error: string | null = null;
  private sink: TerminalSink;
  private readonly decoder = new OutputDecoder();
  private readonly resizer: ResizeDebouncer;
  private shown = '';
  private early = new Map<string, string[]>();
  private opened: Promise<void> | null = null;
  private disposed = false;
  private readonly listeners = new Set<() => void>();
  private readonly stops: (() => void)[];

  constructor({ relay, sink, clock = systemClock }: { relay: TerminalRelay; sink: TerminalSink; clock?: Clock }) {
    this.relay = relay;
    this.sink = sink;
    this.resizer = new ResizeDebouncer(clock, (rows, cols) => {
      if (this._state !== 'attached' || !this.terminal) return;
      try {
        resizeTerminal(this.relay, this.terminal, rows, cols);
      } catch {
      }
    });
    this.stops = [relay.subscribe((m) => this.receive(m)), relay.onState((s) => this.connection(s))];
  }

  get state(): TerminalState {
    return this._state;
  }
  get error(): string | null {
    return this._error;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setSink(sink: TerminalSink): void {
    this.sink = sink;
    sink.reset();
    if (this.shown) sink.write(this.shown);
  }

  async open(cwd: string, rows: number, cols: number): Promise<void> {
    if (this._state !== 'idle') return;
    this.set('opening');
    this.opened = this.start(cwd, rows, cols);
    await this.opened;
  }

  private async start(cwd: string, rows: number, cols: number): Promise<void> {
    try {
      const terminal = await openTerminal(this.relay, cwd, rows, cols);
      if (this.disposed) {
        await closeTerminal(this.relay, terminal).catch(() => undefined);
        return;
      }
      this.terminal = terminal;
      this.resizer.sentAs({ rows, cols });
      this.set(this.relay.state === 'connected' ? 'attached' : 'detached');
      for (const chunk of this.early.get(terminal) ?? []) this.show(chunk);
    } catch (error) {
      this.fail(error);
    } finally {
      this.early.clear();
    }
  }

  async attach(terminal: string): Promise<void> {
    this.terminal = terminal;
    this.set('attaching');
    try {
      await attachTerminal(this.relay, terminal);
      if (this.state !== 'attaching') return;
      this.set('attached');
      this.resizer.sendNow();
    } catch (error) {
      if (this.state !== 'attaching') return;
      if (this.relay.state !== 'connected') this.set('detached');
      else this.fail(error);
    }
  }

  input(text: string): boolean {
    if (this._state !== 'attached' || !this.terminal || !text) return false;
    try {
      sendTerminalInput(this.relay, this.terminal, encodeInput(text));
      return true;
    } catch {
      return false;
    }
  }

  resize(rows: number, cols: number): void {
    this.resizer.size(rows, cols);
  }

  async close(): Promise<void> {
    if (this._state === 'opening') await this.opened;
    if (!this.terminal) return;
    try {
      await closeTerminal(this.relay, this.terminal);
      this.set('closed');
    } catch (error) {
      this._error = message(error);
      this.changed();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.resizer.cancel();
    for (const stop of this.stops) stop();
  }

  private receive(m: RelayMessage): void {
    const terminal = typeof m.terminal === 'string' ? m.terminal : null;
    if (!terminal) return;
    if (m.type === 'terminal_output' && typeof m.data === 'string') {
      if (terminal === this.terminal && (this._state === 'attached' || this._state === 'attaching')) this.show(m.data);
      else if (this._state === 'opening') this.early.set(terminal, [...(this.early.get(terminal) ?? []), m.data]);
    } else if (m.type === 'terminal_attached' && terminal === this.terminal && this._state === 'attaching') {
      this.decoder.reset();
      this.shown = '';
      this.sink.reset();
    } else if (m.type === 'terminal_exit' && terminal === this.terminal) {
      this.set('exited');
    }
  }

  private connection(state: string): void {
    if (state === 'connected') {
      if (this._state === 'detached' && this.terminal) void this.attach(this.terminal);
    } else if (this._state === 'attached' || this._state === 'attaching') {
      this.set('detached');
    }
  }

  private show(chunk: string): void {
    const text = this.decoder.push(chunk);
    if (!text) return;
    this.shown = (this.shown + text).slice(-LOCAL_REPLAY);
    this.sink.write(text);
  }

  private fail(error: unknown): void {
    this._error = message(error);
    this.set('failed');
  }

  private set(state: TerminalState): void {
    if (state !== 'failed') this._error = null;
    this._state = state;
    this.changed();
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
