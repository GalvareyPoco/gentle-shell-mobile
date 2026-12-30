import type { Clock, TimerHandle } from '../../relay/clock';
import { LEAST_MS, LightQueue, TRAVEL, type Light, type Written } from './traffic';

export const FLASH = { up: 120, down: 480 };

const always = () => true;

export class Flashes {
  private readonly queue = new LightQueue();
  private readonly listeners = new Set<() => void>();
  private on = false;
  private flash: Light | null = null;
  private ends = 0;
  private last = 0;
  private timer: TimerHandle | null = null;

  constructor(private readonly clock: Clock) {}

  snapshot = (): Light | null => this.flash;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  arrivesIn = ({ since }: Light): number => Math.max(0, since + TRAVEL - this.clock.now());

  watch(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.queue.clear();
    this.move();
  }

  hear(news: readonly Written[]): void {
    if (!this.on || !news.length) return;
    const now = this.clock.now();
    for (const written of news) this.queue.add(written, now);
    this.move();
  }

  private move = (): void => {
    const was = this.flash;
    const now = this.clock.now();
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.queue.step(now, always);
    if (!this.on || now >= this.ends) this.flash = null;
    const newest = this.queue.lights.at(-1);
    if (!this.flash && newest && newest.id > this.last) {
      this.flash = newest;
      this.last = newest.id;
      this.ends = now + this.arrivesIn(newest) + FLASH.up + FLASH.down;
    }
    const due = this.queue.due(now);
    if (due !== null) this.timer = this.clock.setTimeout(this.move, Math.min(Math.max(LEAST_MS, due), this.flash ? this.ends - now : Infinity));
    if (this.flash !== was) for (const listener of [...this.listeners]) listener();
  };
}
