import type { GentleRecorderModule } from '../../../../modules/gentle-recorder';
import { dictationRecorder } from '../recorder';

function setup(clean: () => Promise<void> = async () => undefined) {
  const log: string[] = [];
  const module = {
    clean: () => (log.push('clean'), clean()),
    start: async () => void log.push('start'),
    stop: async () => ({ uri: 'file:///1.wav', durationMs: 1, peak: 1 }),
    abort: async () => void log.push('abort'),
    addListener: () => ({ remove: () => undefined }),
  } as unknown as GentleRecorderModule;
  const remove = (uri: string) => void log.push(`remove ${uri}`);
  return { log, recorder: dictationRecorder(module, remove) };
}

it('cleans leftovers once, at the first use', async () => {
  const { log, recorder } = setup();
  expect(log).toEqual([]);
  await recorder.start();
  await recorder.start();
  expect(log).toEqual(['clean', 'start', 'start']);
});

it('records even when the cleaning fails, and deletes one recording by its uri', async () => {
  const { log, recorder } = setup(async () => {
    throw new Error('no');
  });
  await recorder.start();
  recorder.discard('file:///1.wav');
  expect(log).toEqual(['clean', 'start', 'remove file:///1.wav']);
});

it('passes on the module’s levels until removed', () => {
  const listeners = new Set<(e: { level: number }) => void>();
  const module = {
    addListener: (event: string, listener: (e: { level: number }) => void) => {
      if (event === 'onLevel') listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    },
  } as unknown as GentleRecorderModule;
  const levels: number[] = [];
  const sub = dictationRecorder(module, () => undefined).onLevel((level) => levels.push(level));
  for (const listener of listeners) listener({ level: 0.3 });
  expect(levels).toEqual([0.3]);
  sub.remove();
  expect(listeners.size).toBe(0);
});
