import { sourceOf, SPEECH_MODELS, speaks } from '../catalog';

const WHISPER = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/';
const PARAKEET = 'https://huggingface.co/ggml-org/parakeet-GGUF/resolve/35156454d1a39de06863303dd209fd2bed6ee079/';

it('pins every model to a revision, a size and a SHA-256', () => {
  expect(SPEECH_MODELS.map((m) => [m.url, m.bytes, m.sha256])).toEqual([
    [`${WHISPER}ggml-tiny-q8_0.bin`, 43537433, 'c2085835d3f50733e2ff6e4b41ae8a2b8d8110461e18821b09a15c40c42d1cca'],
    [`${WHISPER}ggml-base-q5_1.bin`, 59707625, '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'],
    [`${WHISPER}ggml-small-q5_1.bin`, 190085487, 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb'],
    [`${PARAKEET}ggml-parakeet-tdt-0.6b-v3-q4_0.bin`, 355615679, 'aa7fe2f5fb47d863ca23e8b1d490632d63a2599f515268b6d6bd656158dad45e'],
    [`${WHISPER}ggml-large-v3-turbo-q5_0.bin`, 574041195, '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2'],
  ]);
  expect(new Set(SPEECH_MODELS.map((m) => m.id)).size).toBe(5);
  expect(SPEECH_MODELS.every((m) => m.url.endsWith(`/${m.file}`))).toBe(true);
});

it('shows the upstream license of each model', () => {
  expect(SPEECH_MODELS.map((m) => [m.engine, m.license])).toEqual([
    ['whisper', 'MIT'],
    ['whisper', 'MIT'],
    ['whisper', 'MIT'],
    ['parakeet', 'CC-BY-4.0'],
    ['whisper', 'MIT'],
  ]);
});

it('matches a language tag on its primary subtag', () => {
  const [tiny, , , parakeet] = SPEECH_MODELS;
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
    expect(model.url).toBe(`https://huggingface.co/${repository}/resolve/${revision}/${model.file}`);
    expect(page).toBe(`https://huggingface.co/${repository}/blob/${revision}/${model.file}`);
    expect(revision).toMatch(/^[0-9a-f]{40}$/);
  }
});
