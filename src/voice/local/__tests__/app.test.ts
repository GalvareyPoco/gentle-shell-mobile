import { AppState } from 'react-native';

import { fakeTimeHere } from '../../../testing/fakeTimeHere';
import { SPEECH_MODELS } from '../../models/catalog';
import { appLocalVoice, cleanLeftRecordings, setAppLocalVoice } from '../app';
import { flush } from '../../../testing/voice/local/fakes';
import { fakeVoice } from '../../../testing/voice/local/voice';

fakeTimeHere();

const TINY = SPEECH_MODELS.find((model) => model.id === 'whisper-tiny')!;
const open = (path = 'models/x') => ({ id: TINY.id, engine: TINY.engine, path });

it('is not there in a build without the native modules', () => {
  setAppLocalVoice(undefined);
  expect(appLocalVoice()).toBeNull();
});

it('deletes at the start a recording left when the app was closed, and does nothing without the native modules', async () => {
  const { voice, recorder } = fakeVoice();
  recorder.files.add('file:///cache/left.wav');
  setAppLocalVoice(voice);
  await cleanLeftRecordings();
  expect([...recorder.files]).toEqual([]);
  setAppLocalVoice(null);
  await expect(cleanLeftRecordings()).resolves.toBeUndefined();
});

it('releases the context when another model is chosen, once its transcription ended', async () => {
  const { voice, speech } = fakeVoice({ installed: ['whisper-tiny', 'whisper-base'] });
  await voice.store.select('whisper-tiny');
  const text = voice.transcriber.open(open()).transcribe('file:///1.wav', 'en');
  await flush();
  await voice.store.select('whisper-base');
  await flush();
  expect(speech.log).toEqual(['load whisper-tiny', 'transcribe']);
  speech.answer('hi');
  expect(await text).toBe('hi');
  await flush();
  expect(speech.log).toEqual(['load whisper-tiny', 'transcribe', 'release whisper-tiny']);
});

it('releases the context before a model’s file is deleted', async () => {
  const { voice, speech, files } = fakeVoice({ installed: ['whisper-tiny'] });
  await voice.store.select('whisper-tiny');
  void voice.transcriber.open(open()).transcribe('file:///1.wav', 'en');
  await flush();
  const removed = voice.removeModel('whisper-tiny');
  await flush();
  expect(files.disk.size).toBe(1);
  expect(speech.jobs[0]!.stops).toBe(1);
  speech.aborted();
  await removed;
  expect(files.disk.size).toBe(0);
  expect(speech.log).toEqual(['load whisper-tiny', 'transcribe', 'release whisper-tiny']);
  expect(voice.store.get().selected).toBeNull();
});

it('stops and releases when the app goes to the background', async () => {
  const listeners: ((state: string) => void)[] = [];
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (state: string) => void) => {
    listeners.push(fn);
    return { remove: () => undefined };
  }) as unknown as typeof AppState.addEventListener);
  try {
    const { voice, speech } = fakeVoice();
    const text = voice.transcriber.open(open()).transcribe('file:///1.wav', 'en');
    await flush();
    listeners.forEach((fn) => fn('inactive'));
    expect(speech.jobs[0]!.stops).toBe(0);
    listeners.forEach((fn) => fn('background'));
    expect(speech.jobs[0]!.stops).toBe(1);
    speech.aborted();
    expect(await text).toBeNull();
    await flush();
    expect(speech.log).toEqual(['load whisper-tiny', 'transcribe', 'release whisper-tiny']);
  } finally {
    spy.mockRestore();
  }
});
