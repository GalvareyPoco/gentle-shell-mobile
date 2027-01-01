import type { GentleLiveModule } from '../../../modules/gentle-unifiedpush';
import type { Waking } from '../../relay/wakingClock';

export interface AppWatch {
  front(): boolean;
  subscribe(listener: (front: boolean) => void): () => void;
}

export interface LiveBackgroundOptions {
  app: AppWatch;
  waking: Waking;
}

export interface LiveNeed {
  allowed: boolean;
  active: boolean;
}

export class LiveBackground {
  private allowed = false;
  private wanted = false;
  private held = false;
  private refused = false;
  private asking = false;
  private cleared = false;
  private drops = 0;
  private readonly stops: (() => void)[] = [];

  constructor(
    private readonly native: GentleLiveModule,
    private readonly options: LiveBackgroundOptions,
    private readonly repost: () => void,
  ) {
    this.stops.push(options.app.subscribe((front) => front && this.returned()));
    const sub = native.addListener?.('onLiveHold', ({ on, cleared }) => {
      if (!on) this.dropped(cleared === true);
    });
    const wakes = native.addListener?.('onLiveWake', () => options.waking.woken());
    this.stops.push(() => {
      sub?.remove();
      wakes?.remove();
    });
  }

  get away(): boolean {
    return this.held && !this.options.app.front();
  }

  need({ allowed, active }: LiveNeed): void {
    const wanted = allowed && active;
    if (wanted && !this.wanted) this.refused = false;
    this.allowed = allowed;
    this.wanted = wanted;
    this.settle();
  }

  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.need({ allowed: false, active: false });
  }

  private returned(): void {
    this.refused = false;
    if (this.cleared) {
      this.cleared = false;
      this.repost();
    }
    if (this.wanted) void this.ask(true);
  }

  private dropped(cleared: boolean): void {
    this.drops++;
    this.cleared ||= cleared;
    this.held = false;
    this.refused = this.wanted;
    this.options.waking.keep(null);
  }

  private settle(): void {
    if (this.wanted && !this.held && !this.refused && this.options.app.front()) void this.ask(true);
    else if (!this.allowed && this.held) void this.ask(false);
  }

  private async ask(on: boolean): Promise<void> {
    if (this.asking || !this.native.liveHold) return;
    this.asking = true;
    const drops = this.drops;
    const taken = await this.native.liveHold(on).catch(() => false);
    this.asking = false;
    this.held = on && taken && drops === this.drops;
    if (on && !this.held) this.refused = true;
    this.options.waking.keep(this.held ? (ms) => void this.native.liveWake?.(ms).catch(() => undefined) : null);
    this.settle();
  }
}
