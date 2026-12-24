import type { DictationEngine, DictationSink, DictationState } from './dictation';
import { usesLocalModel, type ModelStore } from './models/store';

export interface SwitchingDictationOptions {
  system: DictationEngine | null;
  local: DictationEngine;
  models: Pick<ModelStore, 'get' | 'load'>;
  sink: DictationSink;
}

/** Chooses the engine on each start, from idle; the one that started ends what it began. */
export class SwitchingDictation implements DictationEngine {
  private active: DictationEngine | null = null;
  private choosing: symbol | null = null;

  constructor(private readonly options: SwitchingDictationOptions) {}

  get state(): DictationState {
    return this.choosing ? 'starting' : (this.active?.state ?? 'idle');
  }

  toggle(): void {
    if (this.choosing) return this.cancel();
    if (this.state !== 'idle') return this.active?.toggle();
    if (this.options.models.get().loaded) this.begin();
    else void this.beginOnceLoaded();
  }

  stop(): void {
    this.active?.stop();
  }

  cancel(): void {
    if (!this.choosing) return this.active?.cancel();
    this.choosing = null;
    this.options.sink.drop();
    this.options.sink.state('idle');
  }

  release(): void {
    if (!this.choosing) return this.active?.release();
    this.choosing = null;
    this.options.sink.state('idle');
  }

  async download(): Promise<void> {
    await this.active?.download();
  }

  clearNotice(): void {
    this.active?.clearNotice();
  }

  private begin(): boolean {
    const { system, local, models } = this.options;
    this.active = usesLocalModel(models.get()) ? local : system;
    this.active?.toggle();
    return !!this.active;
  }

  private async beginOnceLoaded(): Promise<void> {
    const turn = Symbol('start');
    this.choosing = turn;
    this.options.sink.state('starting');
    await this.options.models.load();
    if (this.choosing !== turn) return;
    this.choosing = null;
    if (!this.begin()) this.options.sink.state('idle');
  }
}
