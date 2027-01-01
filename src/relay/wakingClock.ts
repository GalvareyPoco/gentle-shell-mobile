import { systemClock, type Clock, type TimerHandle } from './clock';

export type Waker = (ms: number) => void;

export interface Waking {
  keep(waker: Waker | null): void;
  woken(): void;
}

interface Timer {
  due: number;
  fn: () => void;
  handle: TimerHandle;
}

export class WakingClock implements Clock, Waking {
  private readonly timers = new Map<number, Timer>();
  private nextId = 1;
  private waker: Waker | null = null;
  private wakeAt = Infinity;

  constructor(private readonly base: Clock = systemClock) {}

  now = (): number => this.base.now();

  setTimeout = (fn: () => void, ms: number): TimerHandle => {
    const id = this.nextId++;
    this.timers.set(id, { due: this.now() + Math.max(0, ms), fn, handle: this.base.setTimeout(() => this.run(id), ms) });
    this.ask();
    return id;
  };

  clearTimeout = (id: TimerHandle): void => {
    this.take(id as number);
  };

  keep(waker: Waker | null): void {
    this.waker = waker;
    this.wakeAt = Infinity;
    this.ask();
  }

  woken(): void {
    this.wakeAt = Infinity;
    const now = this.now();
    const due = [...this.timers].filter(([, timer]) => timer.due <= now).sort(([, a], [, b]) => a.due - b.due);
    try {
      for (const [id] of due) this.run(id);
    } finally {
      this.ask();
    }
  }

  private take(id: number): Timer | undefined {
    const timer = this.timers.get(id);
    if (!timer) return undefined;
    this.timers.delete(id);
    this.base.clearTimeout(timer.handle);
    return timer;
  }

  private run(id: number): void {
    this.take(id)?.fn();
  }

  private ask(): void {
    if (!this.waker) return;
    let next = Infinity;
    for (const { due } of this.timers.values()) next = Math.min(next, due);
    if (next >= this.wakeAt) return;
    this.wakeAt = next;
    this.waker(Math.max(0, next - this.now()));
  }
}

export const appClock = new WakingClock();
