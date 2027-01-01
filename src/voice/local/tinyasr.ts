import { loadTinyAsr, type TinyAsrTranscription } from '../../../modules/gentle-tinyasr';
import { SPEECH_MODELS } from '../models/catalog';
import { plainPath } from '../plainPath';
import type { SpeechContext, TranscriptResult } from './transcriber';

export function hasTinyAsr(): boolean {
  return loadTinyAsr() !== null;
}

function languagesToTry(modelId: string, first: string | undefined): string[] {
  const spoken = SPEECH_MODELS.find(({ id }) => id === modelId)?.languages ?? [];
  if (spoken === 'multilingual') return first ? [first] : [];
  return [...spoken.filter((language) => language === first), ...spoken.filter((language) => language !== first)];
}

function transcript(answer: TinyAsrTranscription): TranscriptResult {
  return answer.stopped ? { result: '', isAborted: true } : { result: answer.text, isAborted: false };
}

export async function loadTinyAsrModel(modelId: string, path: string): Promise<SpeechContext> {
  const native = loadTinyAsr();
  if (!native) throw new Error('no-tinyasr-module');
  const context = await native.load(plainPath(path));
  return {
    transcribe: (audioUri, { language }) => ({
      promise: native.transcribe(context, plainPath(audioUri), languagesToTry(modelId, language)).then(transcript),
      stop: () => native.stop(context),
    }),
    release: () => native.release(context),
  };
}
