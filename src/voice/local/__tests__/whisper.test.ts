import { TurboModuleRegistry } from 'react-native';

import { hasWhisper, loadSpeechContext } from '../whisper';

const mockContext = { transcribe: jest.fn(), release: jest.fn() };
const mockInit = { initWhisper: jest.fn(async (_: unknown) => mockContext), initParakeet: jest.fn(async (_: unknown) => mockContext) };
jest.mock('whisper.rn/index', () => mockInit, { virtual: true });

afterEach(() => jest.restoreAllMocks());

it('is there only when the build has the native module', () => {
  const get = jest.spyOn(TurboModuleRegistry, 'get');
  get.mockReturnValue(null);
  expect(hasWhisper()).toBe(false);
  get.mockReturnValue({} as never);
  expect(hasWhisper()).toBe(true);
  get.mockImplementation(() => {
    throw new Error('none');
  });
  expect(hasWhisper()).toBe(false);
});

it('loads each engine with its own loader', async () => {
  expect(await loadSpeechContext({ id: 'a', engine: 'whisper', path: 'file:///a.bin' })).toBe(mockContext);
  expect(mockInit.initWhisper).toHaveBeenCalledWith({ filePath: 'file:///a.bin' });
  await loadSpeechContext({ id: 'b', engine: 'parakeet', path: 'file:///b.bin' });
  expect(mockInit.initParakeet).toHaveBeenCalledWith({ filePath: 'file:///b.bin' });
});
