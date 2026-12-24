import type { SpeechEngine } from '../models/catalog';
import type { TranscriptResult } from './transcriber';

const MARKER = /^\s*(?:\[[^[\]]*\]|\([^()]*\))\s*$/;

export function transcriptText({ result, segments }: TranscriptResult, engine: SpeechEngine): string {
  if (engine !== 'whisper') return result.trim();
  const texts = segments?.length ? segments.map((segment) => segment.text) : [result];
  const spoken = texts.filter((text) => !MARKER.test(text));
  return (spoken.length === texts.length ? result : spoken.join('')).trim();
}
