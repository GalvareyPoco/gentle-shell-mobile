export type SpeechEngine = 'whisper' | 'parakeet' | 'tinyasr';

export interface ModelFile {
  file: string;
  bytes: number;
  sha256: string;
}

export interface SpeechModel extends ModelFile {
  id: string;
  name: string;
  engine: SpeechEngine;
  url: string;
  unpacked?: ModelFile;
  languages: 'multilingual' | readonly string[];
  license: 'MIT' | 'CC-BY-4.0' | 'Apache-2.0';
}

const WHISPER = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1';
const PARAKEET = 'https://huggingface.co/ggml-org/parakeet-GGUF/resolve/35156454d1a39de06863303dd209fd2bed6ee079';
const TINYASR = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239';

const whisper = (id: string, name: string, file: string, bytes: number, sha256: string): SpeechModel => ({
  id,
  name,
  engine: 'whisper',
  file,
  url: `${WHISPER}/${file}`,
  bytes,
  sha256,
  languages: 'multilingual',
  license: 'MIT',
});

export const SPEECH_MODELS: readonly SpeechModel[] = [
  {
    id: 'tinyasr',
    name: 'TinyASR',
    engine: 'tinyasr',
    file: 'en-es-it-pt.tzf.gz',
    url: `${TINYASR}/models/en-es-it-pt.tzf.gz`,
    bytes: 32201841,
    sha256: '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20',
    unpacked: {
      file: 'en-es-it-pt.tzf',
      bytes: 36923569,
      sha256: '93d31b5893148bc52012611ad0075fd84d1b51eee5b32bac8fca39fa1c8afdf3',
    },
    languages: ['en', 'es', 'it', 'pt'],
    license: 'Apache-2.0',
  },
  whisper('whisper-tiny', 'Whisper Tiny', 'ggml-tiny-q8_0.bin', 43537433, 'c2085835d3f50733e2ff6e4b41ae8a2b8d8110461e18821b09a15c40c42d1cca'),
  whisper('whisper-base', 'Whisper Base', 'ggml-base-q5_1.bin', 59707625, '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'),
  whisper('whisper-small', 'Whisper Small', 'ggml-small-q5_1.bin', 190085487, 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb'),
  {
    id: 'parakeet-tdt-v3',
    name: 'Parakeet TDT 0.6B v3',
    engine: 'parakeet',
    file: 'ggml-parakeet-tdt-0.6b-v3-q4_0.bin',
    url: `${PARAKEET}/ggml-parakeet-tdt-0.6b-v3-q4_0.bin`,
    bytes: 355615679,
    sha256: 'aa7fe2f5fb47d863ca23e8b1d490632d63a2599f515268b6d6bd656158dad45e',
    languages: [
      'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'hr', 'hu', 'it',
      'lt', 'lv', 'mt', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'uk',
    ],
    license: 'CC-BY-4.0',
  },
  whisper(
    'whisper-large-v3-turbo',
    'Whisper Large v3 Turbo',
    'ggml-large-v3-turbo-q5_0.bin',
    574041195,
    '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
  ),
];

export function installedFile(model: SpeechModel): ModelFile {
  return model.unpacked ?? model;
}

export interface ModelSource {
  repository: string;
  revision: string;
  page: string;
}

export function sourceOf({ url }: SpeechModel): ModelSource {
  const [owner, name, , revision] = url.slice('https://huggingface.co/'.length).split('/');
  return { repository: `${owner}/${name}`, revision: revision!, page: url.replace('/resolve/', '/blob/') };
}

export function speaks(model: SpeechModel, language: string): boolean {
  if (model.languages === 'multilingual') return true;
  const [primary = ''] = language.toLowerCase().split(/[-_]/);
  return model.languages.includes(primary);
}
