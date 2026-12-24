import { TurboModuleRegistry } from 'react-native';

import type { LoadableModel, SpeechContext } from './transcriber';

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

export async function loadSpeechContext({ engine, path }: LoadableModel): Promise<SpeechContext> {
  // The package's `exports` has no "." entry, so only the subpath resolves.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { initWhisper, initParakeet } = require('whisper.rn/index') as WhisperRn;
  return engine === 'parakeet' ? initParakeet({ filePath: path }) : initWhisper({ filePath: path });
}
