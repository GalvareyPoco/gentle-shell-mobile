import type { TinyAsrTranscription } from '../../../../modules/gentle-tinyasr';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';
import { deferred, FakeRecorder, FakeSink, flush, type Deferred } from '../../../testing/voice/local/fakes';
import { SPEECH_MODELS } from '../../models/catalog';
import { loadSpeechContext } from '../engines';
import { LocalDictation } from '../localDictation';
import { ModelLoadError, Transcriber } from '../transcriber';

const mockNative = {
  load: jest.fn(),
  transcribe: jest.fn(),
  stop: jest.fn(),
  release: jest.fn(),
  unpack: jest.fn(),
};
let mockThere = true;
jest.mock('../../../../modules/gentle-tinyasr', () => ({ loadTinyAsr: () => (mockThere ? mockNative : null) }));

fakeTimeHere();

const TINYASR = SPEECH_MODELS.find(({ id }) => id === 'tinyasr')!;
const MODEL = { id: TINYASR.id, engine: TINYASR.engine, path: 'file:///Application%20Support/voice-models/en-es-it-pt.tzf' };

let heard: Deferred<TinyAsrTranscription>;
beforeEach(() => {
  mockThere = true;
  heard = deferred();
  mockNative.load.mockReset().mockResolvedValue(7);
  mockNative.transcribe.mockReset().mockImplementation(() => heard.promise);
  mockNative.stop.mockReset().mockResolvedValue(undefined);
  mockNative.release.mockReset().mockResolvedValue(undefined);
});

function setup(language = 'es-MX') {
  const recorder = new FakeRecorder();
  const sink = new FakeSink();
  const transcriber = new Transcriber({ load: loadSpeechContext });
  const dictation = new LocalDictation({
    recorder,
    transcriber,
    models: { resolveSelected: async () => ({ model: TINYASR, path: MODEL.path }) },
    language: async () => language,
    sink,
    onLevel: () => undefined,
    onNoModel: () => undefined,
  });
  const transcribing = async () => {
    dictation.toggle();
    await flush();
    dictation.toggle();
    await flush();
    expect(dictation.state).toBe('transcribing');
  };
  return { recorder, sink, transcriber, dictation, transcribing };
}

it('loads the unpacked file from a plain path and writes what it hears', async () => {
  const { sink, transcribing, recorder } = setup();
  await transcribing();
  expect(mockNative.load).toHaveBeenCalledWith('/Application Support/voice-models/en-es-it-pt.tzf');
  expect(mockNative.transcribe).toHaveBeenCalledWith(7, '/cache/1.wav', ['es', 'en', 'it', 'pt']);
  heard.resolve({ stopped: false, text: ' Hola, equipo.', language: 'es' });
  await flush();
  expect(sink.log).toContain('done Hola, equipo.');
  expect([...recorder.files]).toEqual([]);
});

it.each([
  ['en-US', ['en', 'es', 'it', 'pt']],
  ['es', ['es', 'en', 'it', 'pt']],
  ['pt_BR', ['pt', 'en', 'es', 'it']],
  ['ja-JP', ['en', 'es', 'it', 'pt']],
])('tries the dictation language %s first, then the others it speaks', async (language, order) => {
  await setup(language).transcribing();
  expect(mockNative.transcribe.mock.calls[0]![2]).toEqual(order);
});

it('says no speech when no language gave text', async () => {
  const { sink, transcribing, dictation } = setup();
  await transcribing();
  heard.resolve({ stopped: false, text: '', language: null });
  await flush();
  expect(sink.notices.at(-1)).toBe('no-speech');
  expect(dictation.state).toBe('idle');
});

it('cancelled while it transcribes, stops the engine and is no error', async () => {
  const { sink, transcribing, dictation, transcriber } = setup();
  await transcribing();
  dictation.cancel();
  expect(mockNative.stop).toHaveBeenCalledWith(7);
  heard.resolve({ stopped: true });
  await flush();
  expect(dictation.state).toBe('idle');
  expect(sink.notices.filter(Boolean)).toEqual([]);
  expect(sink.log).not.toContainEqual(expect.stringMatching(/^done/));
  await transcriber.shutdown();
  expect(mockNative.release).toHaveBeenCalledWith(7);
});

it('leaves memory after 60 s of rest', async () => {
  const { transcriber } = setup();
  const session = transcriber.open(MODEL);
  await session.ready;
  session.end();
  await jest.advanceTimersByTimeAsync(59_000);
  expect(mockNative.release).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1_000);
  expect(mockNative.release).toHaveBeenCalledTimes(1);
});

it('reports a failed load and a failed transcription as with the other engines', async () => {
  const { sink, transcribing, transcriber } = setup();
  await transcribing();
  heard.reject(new Error('ERR_ENGINE'));
  await flush();
  expect(sink.notices.at(-1)).toBe('failed');
  await transcriber.unload();
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockNative.load.mockRejectedValue(new Error('ERR_MODEL'));
  await expect(transcriber.open(MODEL).ready).rejects.toBeInstanceOf(ModelLoadError);
  mockThere = false;
  await expect(transcriber.open(MODEL).ready).rejects.toBeInstanceOf(ModelLoadError);
  warn.mockRestore();
});
