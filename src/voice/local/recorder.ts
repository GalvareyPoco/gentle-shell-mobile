import type { GentleRecorderModule, Recording } from '../../../modules/gentle-recorder';

export type EndReason = 'interrupted' | 'limit' | 'failed';

export interface DictationRecorder {
  start(): Promise<void>;
  stop(): Promise<Recording>;
  abort(): Promise<void>;
  discard(uri: string): void;
  onEnded(listener: (reason: EndReason) => void): { remove(): void };
  onLevel(listener: (level: number) => void): { remove(): void };
}

export function dictationRecorder(module: GentleRecorderModule, remove: (uri: string) => void): DictationRecorder {
  let cleaned: Promise<void> | null = null;
  return {
    start: async () => {
      cleaned ??= module.clean().catch(() => undefined);
      await cleaned;
      await module.start();
    },
    stop: async () => module.stop(),
    abort: async () => module.abort(),
    discard: (uri) => {
      try {
        remove(uri);
      } catch {
      }
    },
    onEnded: (listener) => module.addListener('onEnded', ({ reason }) => listener(reason)),
    onLevel: (listener) => module.addListener('onLevel', ({ level }) => listener(level)),
  };
}
