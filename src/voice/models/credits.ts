import type { SpeechEngine } from './catalog';

export const ENGINE_AUTHOR: Record<SpeechEngine, string> = { whisper: 'OpenAI', parakeet: 'NVIDIA' };

export const MODEL_CREDITS = [
  { name: 'Whisper', author: ENGINE_AUTHOR.whisper, license: 'MIT', source: 'https://github.com/openai/whisper' },
  { name: 'Parakeet TDT 0.6B v3', author: ENGINE_AUTHOR.parakeet, license: 'CC-BY-4.0', source: 'https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3 · https://creativecommons.org/licenses/by/4.0/' },
] as const;
