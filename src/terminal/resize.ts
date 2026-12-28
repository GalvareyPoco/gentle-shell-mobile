import type { Clock, TimerHandle } from '../relay/clock';

export const RESIZE_DEBOUNCE_MS = 150;

export interface GridSize {
  rows: number;
  cols: number;
}

export const validGridSide = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 1000;
const valid = validGridSide;

export class ResizeDebouncer {
  private latest: GridSize | null = null;
  private sent: GridSize | null = null;
  private timer: TimerHandle | null = null;

  constructor(
    private readonly clock: Clock,
    private readonly send: (rows: number, cols: number) => void,
    private readonly delayMs = RESIZE_DEBOUNCE_MS,
  ) {}

  get current(): GridSize | null {
    return this.latest;
  }

  size(rows: number, cols: number): void {
    if (!valid(rows) || !valid(cols)) return;
    this.latest = { rows, cols };
    this.cancel();
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      if (this.latest && (this.latest.rows !== this.sent?.rows || this.latest.cols !== this.sent?.cols)) this.flush();
    }, this.delayMs);
  }

  sendNow(): void {
    this.cancel();
    if (this.latest) this.flush();
  }

  sentAs(size: GridSize): void {
    this.latest = size;
    this.sent = size;
  }

  cancel(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  private flush(): void {
    const size = this.latest!;
    this.sent = size;
    this.send(size.rows, size.cols);
  }
}
