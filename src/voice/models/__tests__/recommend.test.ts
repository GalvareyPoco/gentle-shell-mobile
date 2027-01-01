import { SPEECH_MODELS } from '../catalog';
import { recommendModel, requiredBytes, type Hardware } from '../recommend';

const GIB = 1024 ** 3;
const MB = 1_000_000;
const PLENTY = 64 * GIB;
const OF_0_1_7 = SPEECH_MODELS.filter((m) => m.id !== 'tinyasr');
const phone = (gib: number | null, more: Partial<Hardware> = {}): Hardware => ({
  totalMemory: gib === null ? null : gib * GIB,
  cores: 8,
  arch: 'arm64',
  lowRam: false,
  ...more,
});
const pick = (hardware: Hardware, language = 'es-MX', free: number | null = PLENTY, installed: string[] = [], offered = OF_0_1_7) => {
  const { model, reason } = recommendModel(hardware, language, free, installed, offered);
  return [model?.id ?? null, reason];
};
const bytes = (id: string) => SPEECH_MODELS.find((m) => m.id === id)?.bytes ?? NaN;

it.each([
  [2.49, 'whisper-tiny', 'low-memory'],
  [2.5, 'whisper-base', 'modest-memory'],
  [4.49, 'whisper-base', 'modest-memory'],
  [4.5, 'whisper-small', 'medium-memory'],
  [6.49, 'whisper-small', 'medium-memory'],
  [6.5, 'parakeet-tdt-v3', 'fast-phone'],
  [7.3, 'parakeet-tdt-v3', 'fast-phone'],
  [15, 'parakeet-tdt-v3', 'fast-phone'],
])('picks by reported memory: %p GiB -> %s', (gib, id, reason) => {
  expect(pick(phone(gib))).toEqual([id, reason]);
});

it('falls back when the phone or the language rules Parakeet out', () => {
  expect(pick(phone(12, { lowRam: true }))).toEqual(['whisper-tiny', 'low-memory']);
  expect(pick(phone(null, { lowRam: true }))).toEqual(['whisper-tiny', 'low-memory']);
  expect(pick(phone(12, { cores: 5 }))).toEqual(['whisper-small', 'few-cores']);
  expect(pick(phone(12, { cores: 6 }))).toEqual(['parakeet-tdt-v3', 'fast-phone']);
  expect(pick(phone(12, { cores: null }))).toEqual(['whisper-small', 'few-cores']);
  expect(pick(phone(12), 'ja-JP')).toEqual(['whisper-small', 'language']);
  expect(pick(phone(null))).toEqual(['whisper-base', 'unknown-memory']);
  expect(pick(phone(12, { arch: 'x86_64' }))).toEqual(['whisper-base', 'not-arm64']);
  expect(pick(phone(12, { arch: 'other' }))).toEqual(['whisper-base', 'not-arm64']);
});

it('steps down to the largest smaller model that fits, with 200 MB to spare', () => {
  const need = (id: string) => bytes(id) + 200 * MB;
  expect(requiredBytes(OF_0_1_7[0]!)).toBe(need('whisper-tiny'));
  expect(pick(phone(8), 'es', need('parakeet-tdt-v3'))).toEqual(['parakeet-tdt-v3', 'fast-phone']);
  expect(pick(phone(8), 'es', need('parakeet-tdt-v3') - 1)).toEqual(['whisper-small', 'limited-space']);
  expect(pick(phone(8), 'es', need('whisper-small') - 1)).toEqual(['whisper-base', 'limited-space']);
  expect(pick(phone(8), 'es', need('whisper-base') - 1)).toEqual(['whisper-tiny', 'limited-space']);
  expect(pick(phone(8), 'es', need('whisper-tiny') - 1)).toEqual([null, 'no-space']);
  expect(pick(phone(8), 'es', 0, ['parakeet-tdt-v3'])).toEqual(['parakeet-tdt-v3', 'fast-phone']);
  expect(pick(phone(8), 'es', 0, ['whisper-base'])).toEqual(['whisper-base', 'limited-space']);
  expect(pick(phone(8), 'es', null)).toEqual(['parakeet-tdt-v3', 'fast-phone']);
});

it('rates every model for the phone', () => {
  const fits = (h: Hardware, language = 'es', free: number | null = PLENTY, installed: string[] = []) =>
    OF_0_1_7.map((m) => recommendModel(h, language, free, installed, SPEECH_MODELS).fits[m.id]);
  expect(fits(phone(7))).toEqual(['good', 'good', 'good', 'good', 'good']);
  expect(fits(phone(6.9))).toEqual(['good', 'good', 'good', 'good', 'heavy']);
  expect(fits(phone(3))).toEqual(['good', 'good', 'heavy', 'heavy', 'heavy']);
  expect(fits(phone(12, { lowRam: true }))).toEqual(['good', 'heavy', 'heavy', 'heavy', 'heavy']);
  expect(fits(phone(null))).toEqual(['good', 'good', 'heavy', 'heavy', 'heavy']);
  expect(fits(phone(12, { arch: 'x86_64' }))).toEqual(['good', 'good', 'heavy', 'heavy', 'heavy']);
  expect(fits(phone(12), 'ja')).toEqual(['good', 'good', 'good', 'unsupported', 'good']);
  expect(fits(phone(12), 'ja', 0, ['whisper-small'])).toEqual(['no-space', 'no-space', 'good', 'unsupported', 'no-space']);
});

describe('with TinyASR on offer', () => {
  const now = (hardware: Hardware, language = 'es-MX', free: number | null = PLENTY, installed: string[] = []) =>
    pick(hardware, language, free, installed, [...SPEECH_MODELS]);
  const WHISPER_PHONES = [
    phone(12, { lowRam: true }),
    phone(2),
    phone(3),
    phone(5),
    phone(12, { cores: 5 }),
    phone(null),
    phone(12, { arch: 'x86_64' }),
  ];

  it.each(['en', 'es-MX', 'it', 'pt-BR'])('takes the place of every Whisper recommendation for %s', (language) => {
    for (const hardware of WHISPER_PHONES) {
      expect(pick(hardware, language)[0]).toMatch(/^whisper-/);
      expect(now(hardware, language)).toEqual(['tinyasr', 'light']);
    }
  });

  it('changes nothing for a language it does not speak', () => {
    for (const hardware of [...WHISPER_PHONES, phone(12)]) expect(now(hardware, 'ja-JP')).toEqual(pick(hardware, 'ja-JP'));
  });

  it('leaves Parakeet where Parakeet is recommended', () => {
    for (const language of ['en', 'es-MX', 'it', 'pt', 'fr']) expect(now(phone(6.5), language)).toEqual(['parakeet-tdt-v3', 'fast-phone']);
  });

  it('asks for the room of the download and the unpacked file, and leaves the Whisper that fits without it', () => {
    const need = 32_201_841 + 36_923_569 + 200 * MB;
    expect(requiredBytes(SPEECH_MODELS.find((m) => m.id === 'tinyasr')!)).toBe(need);
    expect(now(phone(8), 'es', need)).toEqual(['tinyasr', 'limited-space']);
    expect(now(phone(5), 'es', need)).toEqual(['tinyasr', 'limited-space']);
    expect(now(phone(8), 'es', need - 1)).toEqual(['whisper-base', 'limited-space']);
    expect(now(phone(8), 'es', 0)).toEqual([null, 'no-space']);
    expect(now(phone(8), 'es', 0, ['tinyasr'])).toEqual(['tinyasr', 'light']);
    expect(now(phone(5), 'es')).toEqual(['tinyasr', 'light']);
  });

  it('rates it good on any phone, except for its languages and the space', () => {
    const fit = (hardware: Hardware, language = 'es', free: number | null = PLENTY) => recommendModel(hardware, language, free, [], SPEECH_MODELS).fits.tinyasr;
    for (const hardware of [...WHISPER_PHONES, phone(12)]) expect(fit(hardware)).toBe('good');
    expect(fit(phone(12), 'ja')).toBe('unsupported');
    expect(fit(phone(12), 'es', 1000)).toBe('no-space');
  });
});
