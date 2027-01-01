import type { SpeechEngine } from '../models/catalog';
import { hasTinyAsr, loadTinyAsrModel } from './tinyasr';
import type { LoadableModel, SpeechContext, TranscribeOptions } from './transcriber';
import { hasWhisper, loadParakeet, loadWhisper } from './whisper';

interface Engine {
  isInBuild(): boolean;
  load(model: LoadableModel): Promise<SpeechContext>;
  optionsFor(language: string): TranscribeOptions;
}

export const ENGINES: Record<SpeechEngine, Engine> = {
  whisper: { isInBuild: hasWhisper, load: ({ path }) => loadWhisper(path), optionsFor: (language) => ({ language }) },
  parakeet: { isInBuild: hasWhisper, load: ({ path }) => loadParakeet(path), optionsFor: () => ({}) },
  tinyasr: { isInBuild: hasTinyAsr, load: ({ id, path }) => loadTinyAsrModel(id, path), optionsFor: (language) => ({ language }) },
};

export function loadSpeechContext(model: LoadableModel): Promise<SpeechContext> {
  return ENGINES[model.engine].load(model);
}
