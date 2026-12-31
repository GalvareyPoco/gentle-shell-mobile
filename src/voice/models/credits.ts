import type { TextKey } from '../../i18n';
import type { SpeechEngine } from './catalog';

export const ENGINE_AUTHOR: Record<SpeechEngine, string> = { whisper: 'OpenAI', parakeet: 'NVIDIA', tinyasr: 'Dmytro Karaush / Telegram' };

export const ENGINE_ORIGINAL: Record<SpeechEngine, string> = {
  whisper: 'https://github.com/openai/whisper',
  parakeet: 'https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3',
  tinyasr: 'https://github.com/dkaraush/tinyasr',
};

export interface ModelCredit {
  name: string;
  author: string;
  license: string;
  source: string;
  detail: TextKey;
}

export const MODEL_CREDITS: readonly ModelCredit[] = [
  { name: 'Whisper', author: ENGINE_AUTHOR.whisper, license: 'MIT', source: ENGINE_ORIGINAL.whisper, detail: 'native.settings.voice_models.credit_detail' },
  {
    name: 'Parakeet TDT 0.6B v3',
    author: ENGINE_AUTHOR.parakeet,
    license: 'CC-BY-4.0',
    source: `${ENGINE_ORIGINAL.parakeet} · https://creativecommons.org/licenses/by/4.0/`,
    detail: 'native.settings.voice_models.credit_detail',
  },
  { name: 'TinyASR', author: ENGINE_AUTHOR.tinyasr, license: 'Apache-2.0', source: ENGINE_ORIGINAL.tinyasr, detail: 'native.settings.voice_models.credit_tinyasr' },
  {
    name: 'YODAS v3',
    author: 'ESPnet',
    license: 'CC-BY-3.0',
    source: 'https://huggingface.co/datasets/espnet/yodas3 · https://creativecommons.org/licenses/by/3.0/',
    detail: 'native.settings.voice_models.credit_training',
  },
  { name: 'Silero VAD', author: 'Silero Team', license: 'MIT', source: 'https://github.com/snakers4/silero-vad', detail: 'native.settings.voice_models.credit_vad' },
];
