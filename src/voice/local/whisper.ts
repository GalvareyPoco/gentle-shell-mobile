import { TurboModuleRegistry } from 'react-native';

import { plainPath } from '../plainPath';
import type { SpeechContext } from './transcriber';

interface WhisperRn {
  initWhisper(options: { filePath: string }): Promise<SpeechContext>;
  initParakeet(options: { filePath: string }): Promise<SpeechContext>;
}

export function hasWhisper(): boolean {
  try {
    return !!TurboModuleRegistry.get('RNWhisper');
  } catch {
    return false;
  }
}

async function loadWith(init: keyof WhisperRn, path: string): Promise<SpeechContext> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const whisperRn = require('whisper.rn/index') as WhisperRn;
  const context = await whisperRn[init]({ filePath: plainPath(path) });
  return {
    transcribe: (audioUri, options) => context.transcribe(plainPath(audioUri), options),
    release: () => context.release(),
  };
}

export const loadWhisper = (path: string): Promise<SpeechContext> => loadWith('initWhisper', path);

export const loadParakeet = (path: string): Promise<SpeechContext> => loadWith('initParakeet', path);
