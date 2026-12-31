import { fakeTimeHere } from '../../../testing/fakeTimeHere';
import { deferred, FakeSpeech, flush } from '../../../testing/voice/local/fakes';
import { ModelLoadError, Transcriber } from '../transcriber';

fakeTimeHere();

const A = { id: 'a', engine: 'whisper' as const, path: '/models/a.bin' };
const B = { id: 'b', engine: 'parakeet' as const, path: '/models/b.bin' };

function setup() {
  const speech = new FakeSpeech();
  return { speech, transcriber: new Transcriber({ load: speech.load }) };
}

it('loads once, passes Whisper the primary language and reuses the context', async () => {
  const { speech, transcriber } = setup();
  const first = transcriber.open(A);
  await first.ready;
  const text = first.transcribe('file:///1.wav', 'es-AR');
  await flush();
  expect(speech.jobs[0]).toMatchObject({ uri: 'file:///1.wav', options: { language: 'es' } });
  speech.answer(' hola');
  expect(await text).toBe('hola');
  first.end();
  await transcriber.open(A).ready;
  expect(speech.log).toEqual(['load a', 'transcribe']);
});

it('gives Parakeet no language', async () => {
  const { speech, transcriber } = setup();
  void transcriber.open(B).transcribe('file:///1.wav', 'es');
  await flush();
  expect(speech.jobs[0]!.options).toEqual({});
});

it('tells TinyASR the primary language', async () => {
  const { speech, transcriber } = setup();
  void transcriber.open({ id: 'tinyasr', engine: 'tinyasr', path: '/models/c.tzf' }).transcribe('file:///1.wav', 'pt-BR');
  await flush();
  expect(speech.jobs[0]!.options).toEqual({ language: 'pt' });
});

it('releases after 60 s idle, never while a session is open', async () => {
  const { speech, transcriber } = setup();
  const session = transcriber.open(A);
  await flush();
  await jest.advanceTimersByTimeAsync(300_000);
  expect(speech.log).toEqual(['load a']);
  session.end();
  await jest.advanceTimersByTimeAsync(59_000);
  expect(speech.log).toEqual(['load a']);
  await jest.advanceTimersByTimeAsync(1_000);
  expect(speech.log).toEqual(['load a', 'release a']);
});

it('releases the old context before loading another model', async () => {
  const { speech, transcriber } = setup();
  const first = transcriber.open(A);
  await first.ready;
  first.end();
  await transcriber.open(B).ready;
  expect(speech.log).toEqual(['load a', 'release a', 'load b']);
});

it('stops a running job, waits for it and only then releases', async () => {
  const { speech, transcriber } = setup();
  const text = transcriber.open(A).transcribe('file:///1.wav', 'en');
  await flush();
  const released = transcriber.shutdown();
  await flush();
  expect(speech.jobs[0]!.stops).toBe(1);
  expect(speech.log).toEqual(['load a', 'transcribe']);
  speech.aborted();
  await released;
  expect(await text).toBeNull();
  expect(speech.log).toEqual(['load a', 'transcribe', 'release a']);
});

it('repeats the stop, which whisper.rn loses when the job has not begun yet', async () => {
  const { speech, transcriber } = setup();
  const session = transcriber.open(A);
  const text = session.transcribe('file:///1.wav', 'en');
  await flush();
  session.end();
  await jest.advanceTimersByTimeAsync(1_000);
  expect(speech.jobs[0]!.stops).toBeGreaterThan(2);
  speech.aborted();
  expect(await text).toBeNull();
  const { stops } = speech.jobs[0]!;
  await jest.advanceTimersByTimeAsync(1_000);
  expect(speech.jobs[0]!.stops).toBe(stops);
});

it('ended while the model loads: transcribes nothing', async () => {
  const { speech, transcriber } = setup();
  const gate = deferred<void>();
  speech.loadGate = gate.promise;
  const session = transcriber.open(A);
  const text = session.transcribe('file:///1.wav', 'en');
  await flush();
  session.end();
  gate.resolve();
  expect(await text).toBeNull();
  expect(speech.jobs).toEqual([]);
});

it('evicts a model: its context goes before the work runs, and a job on it is stopped', async () => {
  const { speech, transcriber } = setup();
  const text = transcriber.open(A).transcribe('file:///1.wav', 'en');
  await flush();
  const evicted = transcriber.evict('a', async () => void speech.log.push('delete file'));
  await flush();
  expect(speech.jobs[0]!.stops).toBe(1);
  speech.aborted();
  await evicted;
  expect(await text).toBeNull();
  expect(speech.log).toEqual(['load a', 'transcribe', 'release a', 'delete file']);
});

it('evicting another model leaves the job and its context alone', async () => {
  const { speech, transcriber } = setup();
  const text = transcriber.open(A).transcribe('file:///1.wav', 'en');
  await flush();
  const evicted = transcriber.evict('b', async () => void speech.log.push('delete file'));
  await flush();
  expect(speech.jobs[0]!.stops).toBe(0);
  speech.answer('hi');
  await evicted;
  expect(await text).toBe('hi');
  expect(speech.log).toEqual(['load a', 'transcribe', 'delete file']);
});

it('unload lets a running transcription end first', async () => {
  const { speech, transcriber } = setup();
  const text = transcriber.open(A).transcribe('file:///1.wav', 'en');
  await flush();
  const unloaded = transcriber.unload();
  await flush();
  expect(speech.jobs[0]!.stops).toBe(0);
  speech.answer('hi');
  await unloaded;
  expect(await text).toBe('hi');
  expect(speech.log).toEqual(['load a', 'transcribe', 'release a']);
});

it('reports a failed load as such, and tries again next time', async () => {
  const { speech, transcriber } = setup();
  speech.loadError = new Error('bad file');
  await expect(transcriber.open(A).ready).rejects.toBeInstanceOf(ModelLoadError);
  speech.loadError = null;
  await transcriber.open(A).ready;
  expect(speech.log).toEqual(['load a', 'load a']);
});
