import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import { CONTROL_TIMEOUT_MS, SLOW_TIMEOUT_MS, clampVolume, sanitizeMood, type CtlOutcome, type MusicCommand, type MusicCtl } from './ctl';
import type { MusicState } from './envelope';

export const INACTIVE_POLL_MS = 2000;
/** After the user moves the volume, the player's value is ignored this long. */
export const VOLUME_SETTLE_MS = 1500;

export type MusicJob = { kind: 'starting' } | { kind: 'composing'; mood: string };

export type MusicNote = { kind: 'playing'; name: string } | { kind: 'error'; message: string } | { kind: 'waiting' };

export interface MusicView {
  available: boolean | null;
  music: MusicState | null;
  job: MusicJob | null;
  note: MusicNote | null;
  open: boolean;
  volume: number;
}

export function nextPoll(s: { available: boolean | null; foreground: boolean; open: boolean; running: boolean }): { wait: number; poll: boolean } {
  if (!s.foreground) return { wait: INACTIVE_POLL_MS, poll: false };
  if (s.available !== true) return { wait: 5000, poll: false };
  if (s.open) return { wait: 1000, poll: true };
  if (s.running) return { wait: 1500, poll: true };
  return { wait: 4000, poll: true };
}

interface Request {
  command: MusicCommand;
  timeoutMs: number;
}

export class MusicController {
  private _view: MusicView = { available: null, music: null, job: null, note: null, open: false, volume: 80 };
  private readonly listeners = new Set<() => void>();
  private foreground = true;
  private disposed = true;
  private started = false;
  private generation = 0;
  private timer: TimerHandle | null = null;
  private polling = false;
  private volumeInFlight = false;
  private volumePending: number | null = null;
  private volumeTouched: number | null = null;

  constructor(
    private readonly ctl: MusicCtl,
    private readonly clock: Clock = systemClock,
  ) {}

  get view(): MusicView {
    return this._view;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.disposed = false;
    const generation = ++this.generation;
    if (this._view.available === true) {
      this.schedule();
      return;
    }
    void this.ctl.detect().then((found) => {
      if (this.disposed || generation !== this.generation) return;
      const music = found ? this.ctl.detected : null;
      this.set({ available: found, music, volume: music ? music.volume : this._view.volume });
      if (found) this.schedule();
    });
  }

  dispose(): void {
    this.disposed = true;
    this.started = false;
    this.cancel();
  }

  setOpen(open: boolean): void {
    if (this._view.open === open) return;
    this.set({ open });
    this.reschedule();
  }

  setForeground(foreground: boolean): void {
    if (this.foreground === foreground) return;
    this.foreground = foreground;
    this.reschedule();
  }

  toggle(): void {
    this.send({ action: 'toggle' });
  }

  next(): void {
    this.send({ action: 'next' });
  }

  stop(): void {
    this.set({ note: null });
    this.send({ action: 'stop' });
  }

  startPlayer(): void {
    this.runJob({ kind: 'starting' }, [{ command: { action: 'start' }, timeoutMs: SLOW_TIMEOUT_MS }], false);
  }

  /**
   * Recompose to `text` at the next bar, starting the player first when nothing plays (`ctl mood`
   * only attaches to a running one).
   */
  submitMood(text: string): boolean {
    const mood = sanitizeMood(text);
    if (mood === null || this._view.job !== null) return false;
    const requests: Request[] = [];
    if (this._view.music === null) requests.push({ command: { action: 'start' }, timeoutMs: SLOW_TIMEOUT_MS });
    requests.push({ command: { action: 'mood', text: mood }, timeoutMs: SLOW_TIMEOUT_MS });
    this.runJob({ kind: 'composing', mood }, requests, true);
    return true;
  }

  setVolume(value: number): void {
    const percent = clampVolume(value);
    if (percent === null) return;
    this.volumeTouched = this.clock.now();
    this.volumePending = percent;
    this.set({ volume: percent });
    if (!this.volumeInFlight) this.flushVolume();
  }

  private flushVolume(): void {
    const percent = this.volumePending;
    if (percent === null || this.disposed) return;
    this.volumePending = null;
    this.volumeInFlight = true;
    void this.ctl.run({ action: 'volume', percent }, CONTROL_TIMEOUT_MS).then((outcome) => {
      if (this.disposed) return;
      this.volumeInFlight = false;
      this.volumeTouched = this.clock.now();
      if (this.volumePending !== null) this.flushVolume();
      else this.apply(outcome);
    });
  }

  private send(command: MusicCommand): void {
    void this.ctl.run(command, CONTROL_TIMEOUT_MS).then((outcome) => {
      if (!this.disposed) this.apply(outcome);
    });
  }

  private runJob(job: MusicJob, requests: Request[], noteOnSuccess: boolean): void {
    if (this._view.job !== null || this.disposed) return;
    this.set({ job, note: null });
    void (async () => {
      let last: CtlOutcome = { ok: true, state: null };
      for (const request of requests) {
        last = await this.ctl.run(request.command, request.timeoutMs);
        if (!last.ok || this.disposed) break;
      }
      if (this.disposed) return;
      let note: MusicNote | null = null;
      if (!last.ok) note = last.timeout ? { kind: 'waiting' } : { kind: 'error', message: last.message };
      else if (noteOnSuccess && last.state) note = { kind: 'playing', name: last.state.name };
      this.set({ job: null, note });
      this.send({ action: 'status' });
    })();
  }

  private apply(outcome: CtlOutcome): void {
    if (!outcome.ok) {
      const note: MusicNote = { kind: 'error', message: outcome.message };
      const before = this._view.note;
      if (before?.kind !== 'error' || before.message !== note.message) this.set({ note });
      return;
    }
    const state = outcome.state;
    if (state === null) {
      if (this._view.music !== null) this.set({ music: null });
      return;
    }
    const settling =
      this.volumeInFlight || this.volumePending !== null || (this.volumeTouched !== null && this.clock.now() - this.volumeTouched < VOLUME_SETTLE_MS);
    const patch: Partial<MusicView> = {};
    if (!settling && state.volume !== this._view.volume) patch.volume = state.volume;
    if (!sameState(this._view.music, state)) patch.music = state;
    if (Object.keys(patch).length) this.set(patch);
  }

  private schedule(): void {
    if (this.disposed || this.timer !== null || this.polling) return;
    const { wait, poll } = nextPoll({
      available: this._view.available,
      foreground: this.foreground,
      open: this._view.open,
      running: this._view.music !== null,
    });
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      if (!poll) {
        this.schedule();
        return;
      }
      this.polling = true;
      void this.ctl.run({ action: 'status' }, CONTROL_TIMEOUT_MS).then((outcome) => {
        this.polling = false;
        if (this.disposed) return;
        this.apply(outcome);
        this.schedule();
      });
    }, wait);
  }

  private reschedule(): void {
    if (!this.started || this._view.available !== true) return;
    this.cancel();
    this.schedule();
  }

  private cancel(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  private set(patch: Partial<MusicView>): void {
    this._view = { ...this._view, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}

function sameState(a: MusicState | null, b: MusicState): boolean {
  return !!a && a.playing === b.playing && a.volume === b.volume && a.name === b.name && a.genre === b.genre && a.mood === b.mood;
}
