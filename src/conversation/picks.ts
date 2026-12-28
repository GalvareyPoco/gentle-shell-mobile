import type { AttachedFile } from './files';

export interface Picked<I> {
  images: readonly I[];
  files: readonly AttachedFile[];
  errors: readonly string[];
}

export type ReadPicked<I> = () => Promise<Picked<I>>;

export const discardPicked = ({ files }: Picked<unknown>): void => files.forEach((file) => file.remove());

export class Picks<I> {
  private reading = 0;
  private round = 0;
  private take: ((picked: Picked<I>) => void) | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly keep: (picked: Picked<I>) => void) {}

  pending = (): boolean => this.reading > 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  attach(take: (picked: Picked<I>) => void): () => void {
    this.take = take;
    return () => {
      if (this.take === take) this.take = null;
    };
  }

  cancel = (): void => {
    this.round++;
    this.count(-this.reading);
  };

  async add(read: ReadPicked<I>): Promise<void> {
    const { round } = this;
    this.count(1);
    let picked: Picked<I>;
    try {
      picked = await read();
    } catch (error) {
      picked = { images: [], files: [], errors: [error instanceof Error ? error.message : String(error)] };
    }
    if (round !== this.round) return discardPicked(picked);
    (this.take ?? this.keep)(picked);
    this.count(-1);
  }

  private count(by: number): void {
    this.reading += by;
    for (const listener of [...this.listeners]) listener();
  }
}
