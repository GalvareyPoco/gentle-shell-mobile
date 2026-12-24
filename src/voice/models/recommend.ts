import { SPEECH_MODELS, speaks, type SpeechModel } from './catalog';

export interface Hardware {
  totalMemory: number | null;
  cores: number | null;
  arch: 'arm64' | 'x86_64' | 'other';
  lowRam: boolean;
}

export type ModelFit = 'good' | 'heavy' | 'unsupported' | 'no-space';

export type RecommendationReason =
  | 'low-memory'
  | 'modest-memory'
  | 'medium-memory'
  | 'fast-phone'
  | 'few-cores'
  | 'language'
  | 'unknown-memory'
  | 'not-arm64'
  | 'limited-space'
  | 'no-space';

export interface Recommendation {
  model: SpeechModel | null;
  reason: RecommendationReason;
  fits: Readonly<Record<string, ModelFit>>;
}

const GIB = 1024 ** 3;

const HEURISTICS = {
  spareBytes: 200_000_000,
  baseFromGib: 2.5,
  smallFromGib: 4.5,
  parakeetFromGib: 6.5,
  parakeetCores: 6,
  turboFromGib: 7,
} as const;

const TINY = 'whisper-tiny';
const BASE = 'whisper-base';
const SMALL = 'whisper-small';
const PARAKEET = 'parakeet-tdt-v3';
const TURBO = 'whisper-large-v3-turbo';

export function requiredBytes(model: SpeechModel): number {
  return model.bytes + HEURISTICS.spareBytes;
}

function hasSpace(model: SpeechModel, freeBytes: number | null, installedIds: readonly string[]): boolean {
  return installedIds.includes(model.id) || freeBytes === null || freeBytes >= requiredBytes(model);
}

function runsWell({ id }: SpeechModel, { totalMemory, cores, arch, lowRam }: Hardware): boolean {
  if (id === TINY) return true;
  if (lowRam) return false;
  if (id === BASE) return totalMemory === null || totalMemory >= HEURISTICS.baseFromGib * GIB;
  if (totalMemory === null || arch !== 'arm64') return false;
  if (id === SMALL) return totalMemory >= HEURISTICS.smallFromGib * GIB;
  if (id === PARAKEET) return totalMemory >= HEURISTICS.parakeetFromGib * GIB && (cores ?? 0) >= HEURISTICS.parakeetCores;
  return id === TURBO && totalMemory >= HEURISTICS.turboFromGib * GIB;
}

export function modelFit(
  model: SpeechModel,
  hardware: Hardware,
  language: string,
  freeBytes: number | null,
  installedIds: readonly string[],
): ModelFit {
  if (!speaks(model, language)) return 'unsupported';
  if (!hasSpace(model, freeBytes, installedIds)) return 'no-space';
  return runsWell(model, hardware) ? 'good' : 'heavy';
}

function pickForHardware(
  { totalMemory, cores, arch, lowRam }: Hardware,
  speaksParakeet: boolean,
): { id: string; reason: RecommendationReason } {
  if (lowRam || (totalMemory !== null && totalMemory < HEURISTICS.baseFromGib * GIB)) return { id: TINY, reason: 'low-memory' };
  if (totalMemory === null) return { id: BASE, reason: 'unknown-memory' };
  if (arch !== 'arm64') return { id: BASE, reason: 'not-arm64' };
  if (totalMemory < HEURISTICS.smallFromGib * GIB) return { id: BASE, reason: 'modest-memory' };
  if (totalMemory < HEURISTICS.parakeetFromGib * GIB) return { id: SMALL, reason: 'medium-memory' };
  if ((cores ?? 0) < HEURISTICS.parakeetCores) return { id: SMALL, reason: 'few-cores' };
  if (!speaksParakeet) return { id: SMALL, reason: 'language' };
  return { id: PARAKEET, reason: 'fast-phone' };
}

export function recommendModel(
  hardware: Hardware,
  language: string,
  freeBytes: number | null,
  installedIds: readonly string[],
): Recommendation {
  const fits = Object.fromEntries(
    SPEECH_MODELS.map((model) => [model.id, modelFit(model, hardware, language, freeBytes, installedIds)]),
  );
  const parakeet = SPEECH_MODELS.find((model) => model.id === PARAKEET);
  const { id, reason } = pickForHardware(hardware, !!parakeet && speaks(parakeet, language));
  const wanted = SPEECH_MODELS.find((model) => model.id === id);
  if (wanted && hasSpace(wanted, freeBytes, installedIds)) return { model: wanted, reason, fits };
  const [smaller] = SPEECH_MODELS.filter(
    (model) =>
      !!wanted && model.bytes < wanted.bytes && speaks(model, language) && hasSpace(model, freeBytes, installedIds),
  ).sort((a, b) => b.bytes - a.bytes);
  return smaller ? { model: smaller, reason: 'limited-space', fits } : { model: null, reason: 'no-space', fits };
}
