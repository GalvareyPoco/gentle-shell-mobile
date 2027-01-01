import { TurboModuleRegistry } from 'react-native';

import { appLocalVoice, setAppLocalVoice } from '../app';

let mockRecorder: object | null;
let mockTinyAsr: object | null;
jest.mock('../../../../modules/gentle-recorder', () => ({ loadRecorder: () => mockRecorder }));
jest.mock('../../../../modules/gentle-tinyasr', () => ({ loadTinyAsr: () => mockTinyAsr }));

const OF_WHISPER_RN = ['whisper-tiny', 'whisper-base', 'whisper-small', 'parakeet-tdt-v3', 'whisper-large-v3-turbo'];

function offered({ recorder = true, tinyasr = true, whisper = true }) {
  mockRecorder = recorder ? { modelsDirectory: () => 'file:///models', installModel: jest.fn(), addListener: jest.fn() } : null;
  mockTinyAsr = tinyasr ? {} : null;
  jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue((whisper ? {} : null) as never);
  setAppLocalVoice(undefined);
  const voice = appLocalVoice();
  return voice && Object.keys(voice.store.get().models);
}

afterEach(() => {
  jest.restoreAllMocks();
  setAppLocalVoice(undefined);
});

it('offers every model in a build with every engine', () => {
  expect(offered({})).toEqual(['tinyasr', ...OF_WHISPER_RN]);
});

it('offers each engine’s models only in a build that has it', () => {
  expect(offered({ tinyasr: false })).toEqual(OF_WHISPER_RN);
  expect(offered({ whisper: false })).toEqual(['tinyasr']);
});

it('is not there without the recorder or any engine', () => {
  expect(offered({ recorder: false })).toBeNull();
  expect(offered({ whisper: false, tinyasr: false })).toBeNull();
});
