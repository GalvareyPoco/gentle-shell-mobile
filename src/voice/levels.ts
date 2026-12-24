export const LEVEL_HISTORY = 64;

export interface LevelSource {
  get(): readonly number[];
  subscribe(listener: () => void): () => void;
}

export class VoiceLevels implements LevelSource {
  private history: readonly number[] = [];
  private readonly listeners = new Set<() => void>();

  get = (): readonly number[] => this.history;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  push(level: number): void {
    if (!Number.isFinite(level)) return;
    this.history = [...this.history, clamp(level)].slice(-LEVEL_HISTORY);
    this.tell();
  }

  reset(): void {
    this.history = [];
    this.tell();
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

function clamp(level: number): number {
  return Math.min(1, Math.max(0, level));
}
