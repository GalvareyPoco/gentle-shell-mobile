import type { Clock, TimerHandle } from '../../relay/clock';
import { TRAVEL, type Written } from './traffic';

export const FLASH = { up: 120, down: 480 };

export interface Flash extends Written {
  since: number;
}

export class Flashes {
  private readonly listeners = new Set<() => void>();
  private on = false;
  private flash: Flash | null = null;
  private next: Flash | null = null;
  private ends = 0;
  private timer: TimerHandle | null = null;

  constructor(private readonly clock: Clock) {}

  snapshot = (): Flash | null => this.flash;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  arrivesIn = ({ since }: Flash): number => Math.max(0, since + TRAVEL - this.clock.now());

  watch(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.next = null;
    this.move();
  }

  hear(news: readonly Written[]): void {
    if (!this.on || !news.length) return;
    this.move();
    const since = this.clock.now();
    for (const written of news) {
      this.next = { ...written, since };
      if (!this.flash) this.move();
    }
  }

  private move = (): void => {
    const was = this.flash;
    const now = this.clock.now();
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (!this.on || now >= this.ends) this.flash = null;
    if (!this.flash && this.next) {
      this.flash = this.next;
      this.next = null;
      this.ends = now + this.arrivesIn(this.flash) + FLASH.up + FLASH.down;
    }
    if (this.flash) this.timer = this.clock.setTimeout(this.move, this.ends - now);
    if (this.flash !== was) for (const listener of [...this.listeners]) listener();
  };
}
