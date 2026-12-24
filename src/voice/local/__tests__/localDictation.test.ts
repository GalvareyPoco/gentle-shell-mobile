import { fakeTimeHere } from '../../../testing/fakeTimeHere';
import { SPEECH_MODELS } from '../../models/catalog';
import type { SelectedModel } from '../../models/store';
import { LocalDictation } from '../localDictation';
import { deferred, FakeRecorder, FakeSink, FakeSpeech, flush } from '../testing/fakes';
import { Transcriber } from '../transcriber';

fakeTimeHere();

const MODEL = SPEECH_MODELS[1]!;

function setup() {
  const recorder = new FakeRecorder();
  const speech = new FakeSpeech();
  const sink = new FakeSink();
  const levels: number[] = [];
  const asks = {
    selected: { model: MODEL, path: '/models/base.bin' } as SelectedModel | 'missing' | null,
    models: 0,
  };
  const transcriber = new Transcriber({ load: speech.load });
  const dictation = new LocalDictation({
    recorder,
    transcriber,
    models: { resolveSelected: async () => asks.selected },
    language: async () => 'es',
    sink,
    onLevel: (level) => levels.push(level),
    onNoModel: () => void asks.models++,
  });
  const listen = async () => {
    dictation.toggle();
    await flush();
    expect(dictation.state).toBe('listening');
  };
  const transcribing = async () => {
    await listen();
    dictation.toggle();
    await flush();
    expect(dictation.state).toBe('transcribing');
  };
  return { recorder, speech, sink, levels, asks, transcriber, dictation, listen, transcribing };
}
type Setup = ReturnType<typeof setup>;

const last = <T>(list: readonly T[]) => list[list.length - 1];

function nothingLeft({ recorder, dictation, sink }: Setup) {
  expect(dictation.state).toBe('idle');
  expect(recorder.capturing).toBe(false);
  expect([...recorder.files]).toEqual([]);
  expect(recorder.listeners.size).toBe(0);
  expect(recorder.levelListeners.size).toBe(0);
  expect(sink.log).toContain('idle');
}

it('records, loads meanwhile, transcribes on stop, writes once and deletes the recording', async () => {
  const s = setup();
  await s.listen();
  expect(s.speech.log).toEqual(['load whisper-base']);
  s.dictation.stop();
  await flush();
  expect([...s.recorder.files]).toEqual([s.speech.jobs[0]!.uri]);
  expect(s.speech.jobs[0]!.options).toMatchObject({ language: 'es' });
  s.speech.answer(' hola mundo');
  await flush();
  expect(s.sink.log).toEqual(['starting', 'listening', 'transcribing', 'done hola mundo', 'idle']);
  expect(last(s.sink.notices)).toBeNull();
  nothingLeft(s);
});

it('a toggle while transcribing does nothing', async () => {
  const s = setup();
  await s.transcribing();
  s.dictation.toggle();
  s.dictation.stop();
  expect(s.dictation.state).toBe('transcribing');
  s.speech.answer('ok');
  await flush();
  expect(s.sink.log).toContain('done ok');
});

it.each([
  ['nothing but a marker', '[BLANK_AUDIO]'],
  ['an empty text', '  '],
])('says no speech for %s', async (_what, text) => {
  const s = setup();
  await s.transcribing();
  s.speech.answer(text, [text]);
  await flush();
  expect(last(s.sink.notices)).toBe('no-speech');
  expect(s.sink.log).not.toContainEqual(expect.stringMatching(/^done/));
  nothingLeft(s);
});

it('says no speech for silence, without transcribing it', async () => {
  const s = setup();
  s.recorder.peak = 0.001;
  await s.listen();
  s.dictation.stop();
  await flush();
  expect(last(s.sink.notices)).toBe('no-speech');
  expect(s.speech.jobs).toEqual([]);
  nothingLeft(s);
});

it.each(['limit', 'interrupted'] as const)('transcribes what was heard when the capture ends by %s', async (reason) => {
  const s = setup();
  await s.listen();
  s.recorder.end(reason);
  await flush();
  expect(s.dictation.state).toBe('transcribing');
  s.speech.answer('heard');
  await flush();
  expect(s.sink.log).toContain('done heard');
  nothingLeft(s);
});

it('a capture that fails says so and leaves nothing', async () => {
  const s = setup();
  await s.listen();
  s.recorder.end('failed');
  await flush();
  expect(last(s.sink.notices)).toBe('capture');
  nothingLeft(s);
});

it('a capture that ends before start answers is not lost', async () => {
  const s = setup();
  const gate = deferred<void>();
  s.recorder.startGate = gate.promise;
  s.dictation.toggle();
  await flush();
  s.recorder.end('interrupted');
  gate.resolve();
  await flush();
  expect(s.dictation.state).toBe('transcribing');
});

describe.each([
  ['cancel', (s: Setup) => s.dictation.cancel()],
  ['the background', (s: Setup) => s.dictation.leave()],
] as const)('%s', (how, end) => {
  const ended = (s: Setup) => {
    nothingLeft(s);
    expect(s.sink.log).not.toContainEqual(expect.stringMatching(/^done/));
    expect(s.sink.notices).toEqual([null]);
  };

  it('while the microphone opens: closes it', async () => {
    const s = setup();
    const gate = deferred<void>();
    s.recorder.startGate = gate.promise;
    s.dictation.toggle();
    await flush();
    end(s);
    gate.resolve();
    await flush();
    expect(s.recorder.log).toEqual(['start', 'abort']);
    ended(s);
  });

  it('while the microphone opens, then a new start: waits until it is closed', async () => {
    const s = setup();
    const gate = deferred<void>();
    s.recorder.startGate = gate.promise;
    s.dictation.toggle();
    await flush();
    end(s);
    if (how === 'the background') s.dictation.enter();
    s.dictation.toggle();
    await flush();
    gate.resolve();
    await flush();
    expect(s.recorder.log).toEqual(['start', 'abort', 'start']);
    expect(s.dictation.state).toBe('listening');
  });

  it('while listening and loading the model', async () => {
    const s = setup();
    const gate = deferred<void>();
    s.speech.loadGate = gate.promise;
    await s.listen();
    end(s);
    gate.resolve();
    await flush();
    expect(s.speech.jobs).toEqual([]);
    ended(s);
  });

  it('while transcription waits for the model', async () => {
    const s = setup();
    const gate = deferred<void>();
    s.speech.loadGate = gate.promise;
    await s.transcribing();
    end(s);
    gate.resolve();
    await flush();
    expect(s.speech.jobs).toEqual([]);
    ended(s);
  });

  it('while transcribing: stops the native job and ignores its late text', async () => {
    const s = setup();
    await s.transcribing();
    end(s);
    await flush();
    expect(s.speech.jobs[0]!.stops).toBe(1);
    s.speech.answer('late');
    await flush();
    ended(s);
  });
});

describe('without a usable model', () => {
  it.each([null, 'missing'] as const)('%s: asks for one instead of the microphone', async (selected) => {
    const s = setup();
    s.asks.selected = selected;
    s.dictation.toggle();
    await flush();
    expect(s.asks.models).toBe(1);
    expect(s.sink.log).toEqual(['starting', 'idle']);
    expect(s.sink.notices).toEqual([null]);
    expect(s.recorder.asked).toBe(0);
    nothingLeft(s);
  });

  it('asks for nothing when cancelled while the choice loads', async () => {
    const s = setup();
    s.asks.selected = null;
    s.dictation.toggle();
    s.dictation.cancel();
    await flush();
    expect(s.asks.models).toBe(0);
  });
});

describe('while the permission is asked', () => {
  async function asking() {
    const s = setup();
    const answer = deferred<boolean>();
    s.recorder.answer = () => answer.promise;
    s.dictation.toggle();
    await flush();
    return { s, answer };
  }

  it('a cancel never records', async () => {
    const { s, answer } = await asking();
    s.dictation.cancel();
    answer.resolve(true);
    await flush();
    expect(s.recorder.log).toEqual([]);
    nothingLeft(s);
  });

  it.each([
    ['back before the answer', 0],
    ['back just after the answer', 500],
  ])('the background does not cancel: records once granted, %s', async (_what, late) => {
    const { s, answer } = await asking();
    s.dictation.leave();
    expect(s.dictation.state).toBe('starting');
    if (!late) s.dictation.enter();
    answer.resolve(true);
    await flush();
    if (late) {
      expect(s.recorder.log).toEqual([]);
      await jest.advanceTimersByTimeAsync(late);
      s.dictation.enter();
      await flush();
    }
    expect(s.dictation.state).toBe('listening');
    s.dictation.leave();
    await flush();
    expect(s.recorder.log).toEqual(['start', 'abort']);
  });

  it('granted in the background: gives up soon and never records', async () => {
    const { s, answer } = await asking();
    s.dictation.leave();
    answer.resolve(true);
    await flush();
    await jest.advanceTimersByTimeAsync(2_000);
    s.dictation.enter();
    await flush();
    expect(s.recorder.log).toEqual([]);
    expect(s.sink.notices).toEqual([null]);
    nothingLeft(s);
  });

  it('granted in the background with its timers paused (Android): coming back much later does not record', async () => {
    const { s, answer } = await asking();
    s.dictation.leave();
    answer.resolve(true);
    await flush();
    jest.setSystemTime(Date.now() + 600_000);
    s.dictation.enter();
    await flush();
    expect(s.recorder.log).toEqual([]);
    nothingLeft(s);
  });

  it('a denial says so', async () => {
    const { s, answer } = await asking();
    answer.resolve(false);
    await flush();
    expect(s.sink.notices).toEqual([null, 'denied']);
    expect(s.recorder.log).toEqual([]);
    nothingLeft(s);
  });
});

describe('refusals', () => {
  it.each([
    ['ERR_PERMISSION', 'denied'],
    ['ERR_BUSY', 'busy'],
    ['ERR_CAPTURE', 'capture'],
    ['ERR_OTHER', 'failed'],
  ])('recorder error %s, without aborting a capture it does not own', async (code, notice) => {
    const s = setup();
    s.recorder.startError = { code };
    s.dictation.toggle();
    await flush();
    expect(s.sink.notices).toEqual([null, notice]);
    expect(s.recorder.log).toEqual(['start']);
    nothingLeft(s);
  });

  it('a recording that cannot be read', async () => {
    const s = setup();
    await s.listen();
    s.recorder.stopError = { code: 'ERR_CAPTURE' };
    s.dictation.stop();
    await flush();
    expect(last(s.sink.notices)).toBe('capture');
    nothingLeft(s);
  });

  it('a model that does not load stops the microphone at once', async () => {
    const s = setup();
    s.speech.loadError = new Error('bad');
    s.dictation.toggle();
    await flush();
    expect(last(s.sink.notices)).toBe('voice-model-failed');
    nothingLeft(s);
  });

  it('a transcription that fails', async () => {
    const s = setup();
    await s.transcribing();
    s.speech.jobs[0]!.end.reject(new Error('oom'));
    await flush();
    expect(last(s.sink.notices)).toBe('failed');
    nothingLeft(s);
  });

  it('a transcription stopped from outside, as when its model is deleted', async () => {
    const s = setup();
    await s.transcribing();
    void s.transcriber.shutdown();
    s.speech.aborted();
    await flush();
    expect(last(s.sink.notices)).toBe('failed');
    nothingLeft(s);
  });
});

it.each([
  ['stop', (s: Setup) => s.dictation.stop()],
  ['cancel', (s: Setup) => s.dictation.cancel()],
  ['background', (s: Setup) => s.dictation.leave()],
])('passes the microphone level on while listening, and none after a %s', async (_what, finish) => {
  const s = setup();
  await s.listen();
  s.recorder.level(0.4);
  expect(s.levels).toEqual([0.4]);
  const queued = [...s.recorder.levelListeners];
  finish(s);
  s.recorder.level(0.9, queued);
  expect(s.levels).toEqual([0.4]);
  expect(s.recorder.levelListeners.size).toBe(0);
  await flush();
});
