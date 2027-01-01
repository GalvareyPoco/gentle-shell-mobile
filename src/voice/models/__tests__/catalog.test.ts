import { installedFile, sourceOf, SPEECH_MODELS, speaks } from '../catalog';

const WHISPER = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/';
const PARAKEET = 'https://huggingface.co/ggml-org/parakeet-GGUF/resolve/35156454d1a39de06863303dd209fd2bed6ee079/';
const TINYASR = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/';
const byId = (id: string) => SPEECH_MODELS.find((m) => m.id === id)!;

it('pins every model to a revision, a size and a SHA-256', () => {
  expect(SPEECH_MODELS.map((m) => [m.url, m.bytes, m.sha256])).toEqual([
    [`${TINYASR}models/en-es-it-pt.tzf.gz`, 32201841, '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20'],
    [`${WHISPER}ggml-tiny-q8_0.bin`, 43537433, 'c2085835d3f50733e2ff6e4b41ae8a2b8d8110461e18821b09a15c40c42d1cca'],
    [`${WHISPER}ggml-base-q5_1.bin`, 59707625, '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'],
    [`${WHISPER}ggml-small-q5_1.bin`, 190085487, 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb'],
    [`${PARAKEET}ggml-parakeet-tdt-0.6b-v3-q4_0.bin`, 355615679, 'aa7fe2f5fb47d863ca23e8b1d490632d63a2599f515268b6d6bd656158dad45e'],
    [`${WHISPER}ggml-large-v3-turbo-q5_0.bin`, 574041195, '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2'],
  ]);
  expect(new Set(SPEECH_MODELS.map((m) => m.id)).size).toBe(6);
  expect(SPEECH_MODELS.every((m) => m.url.endsWith(`/${m.file}`))).toBe(true);
});

it('shows the upstream license of each model', () => {
  expect(SPEECH_MODELS.map((m) => [m.engine, m.license])).toEqual([
    ['tinyasr', 'Apache-2.0'],
    ['whisper', 'MIT'],
    ['whisper', 'MIT'],
    ['whisper', 'MIT'],
    ['parakeet', 'CC-BY-4.0'],
    ['whisper', 'MIT'],
  ]);
});

it('matches a language tag on its primary subtag', () => {
  const [tiny, parakeet] = [byId('whisper-tiny'), byId('parakeet-tdt-v3')];
  expect(parakeet!.languages).toHaveLength(25);
  expect(speaks(parakeet!, 'es-MX')).toBe(true);
  expect(speaks(parakeet!, 'ES')).toBe(true);
  expect(speaks(parakeet!, 'ja-JP')).toBe(false);
  expect(speaks(parakeet!, 'est')).toBe(false);
  expect(speaks(tiny!, 'ja-JP')).toBe(true);
});

it('names the source of each file from the address it is downloaded from', () => {
  for (const model of SPEECH_MODELS) {
    const { repository, revision, page } = sourceOf(model);
    const path = model.engine === 'tinyasr' ? `models/${model.file}` : model.file;
    expect(model.url).toBe(`https://huggingface.co/${repository}/resolve/${revision}/${path}`);
    expect(page).toBe(`https://huggingface.co/${repository}/blob/${revision}/${path}`);
    expect(revision).toMatch(/^[0-9a-f]{40}$/);
  }
});

it('has TinyASR for English, Spanish, Italian and Portuguese only', () => {
  const tinyasr = byId('tinyasr');
  expect(tinyasr).toMatchObject({ name: 'TinyASR', languages: ['en', 'es', 'it', 'pt'] });
  expect(speaks(tinyasr, 'pt-BR')).toBe(true);
  expect(speaks(tinyasr, 'fr')).toBe(false);
});

it('tells the downloaded TinyASR file from the unpacked one, and nothing else is unpacked', () => {
  expect(installedFile(byId('tinyasr'))).toEqual({
    file: 'en-es-it-pt.tzf',
    bytes: 36923569,
    sha256: '93d31b5893148bc52012611ad0075fd84d1b51eee5b32bac8fca39fa1c8afdf3',
  });
  for (const model of SPEECH_MODELS.filter(({ id }) => id !== 'tinyasr')) {
    expect(installedFile(model)).toMatchObject({ file: model.file, bytes: model.bytes, sha256: model.sha256 });
  }
});
