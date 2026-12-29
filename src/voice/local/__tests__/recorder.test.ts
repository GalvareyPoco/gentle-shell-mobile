import type { GentleRecorderModule } from '../../../../modules/gentle-recorder';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';
import { dictationRecorder } from '../recorder';
import { deferred, flush } from '../../../testing/voice/local/fakes';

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

it('cleans leftovers when asked at the start, never again once a recording may be in use', async () => {
  const cleaning = deferred<void>();
  const { log, recorder } = setup(() => cleaning.promise);
  const cleaned = recorder.clean();
  const started = recorder.start();
  await flush();
  expect(log).toEqual(['clean']);
  cleaning.resolve();
  await Promise.all([cleaned, started]);
  await recorder.clean();
  expect(log).toEqual(['clean', 'start']);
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

describe('the microphone permission', () => {
  fakeTimeHere();
  const GRANTED = { granted: true, canAskAgain: true };
  const NOT_YET = { granted: false, canAskAgain: true };

  function permissions(parts: Pick<GentleRecorderModule, 'getPermission' | 'requestPermission'>) {
    const requestPermission = jest.fn(parts.requestPermission);
    return { requestPermission, recorder: dictationRecorder({ ...parts, requestPermission } as unknown as GentleRecorderModule, () => undefined) };
  }

  it('is not asked again once granted', async () => {
    const { recorder, requestPermission } = permissions({ getPermission: async () => GRANTED, requestPermission: async () => GRANTED });
    expect(await recorder.permission()).toBe(true);
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it.each([true, false])('is asked when not granted yet, answering %s', async (granted) => {
    const { recorder, requestPermission } = permissions({ getPermission: async () => NOT_YET, requestPermission: async () => ({ granted, canAskAgain: granted }) });
    expect(await recorder.permission()).toBe(granted);
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it('is denied when the module fails', async () => {
    const { recorder } = permissions({ getPermission: async () => NOT_YET, requestPermission: () => Promise.reject(new Error('no activity')) });
    expect(await recorder.permission()).toBe(false);
  });

  it('gives up on a status that never comes, but never on the person', async () => {
    const answer = deferred<typeof GRANTED>();
    const { recorder, requestPermission } = permissions({ getPermission: () => new Promise(() => undefined), requestPermission: () => answer.promise });
    const settled = jest.fn();
    void recorder.permission().then(settled);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(requestPermission).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(600_000);
    expect(settled).not.toHaveBeenCalled();
    answer.resolve(GRANTED);
    await flush();
    expect(settled).toHaveBeenCalledWith(true);
  });
});
