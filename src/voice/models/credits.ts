import type { SpeechEngine } from './catalog';

export const ENGINE_AUTHOR: Record<SpeechEngine, string> = { whisper: 'OpenAI', parakeet: 'NVIDIA' };

export const ENGINE_ORIGINAL: Record<SpeechEngine, string> = {
  whisper: 'https://github.com/openai/whisper',
  parakeet: 'https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3',
};

export const MODEL_CREDITS = [
  { name: 'Whisper', author: ENGINE_AUTHOR.whisper, license: 'MIT', source: ENGINE_ORIGINAL.whisper },
  { name: 'Parakeet TDT 0.6B v3', author: ENGINE_AUTHOR.parakeet, license: 'CC-BY-4.0', source: `${ENGINE_ORIGINAL.parakeet} · https://creativecommons.org/licenses/by/4.0/` },
] as const;
