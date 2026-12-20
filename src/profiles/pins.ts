import { t } from '../i18n';
import type { ConfigState } from '../settings/desktopConfig';

type Rec = Record<string, unknown>;

export const REPO_PIN_LABEL = '.pi/gentle-ai/profile.json';

export type PinRead = { kind: 'missing' } | { kind: 'invalid' } | { kind: 'valid'; profile: string };

export interface PinStatus {
  local: PinRead;
  repo: PinRead;
  shadowed: boolean;
}

export function pinStatus(state: ConfigState | null): PinStatus | null {
  if (!state || state.layers.length === 0 || (state.value && 'reason' in state.value)) return null;
  const value = state.value ?? {};
  const named = (source: string): string | null => {
    const of = (entry: unknown) => {
      const e = (entry ?? {}) as Rec;
      return e.source === source && typeof e.profile === 'string' ? e.profile : null;
    };
    const winner = of(value.winner);
    if (winner) return winner;
    return Array.isArray(value.stale) ? (value.stale.map(of).find((p) => p !== null) ?? null) : null;
  };
  let shadowed = false;
  const layer = (source: string): PinRead => {
    const status = state.layers.find((l) => l.source === source)?.status ?? 'missing';
    if (status === 'missing') return { kind: 'missing' };
    if (status === 'invalid') return { kind: 'invalid' };
    const profile = named(source);
    if (profile === null) {
      shadowed = true;
      return { kind: 'missing' };
    }
    return { kind: 'valid', profile };
  };
  const local = layer('local');
  const repo = layer('repo');
  return { local, repo, shadowed };
}

export const pinsName = (read: PinRead, profile: string) => read.kind === 'valid' && read.profile === profile;

export function pinWinner(pin: PinStatus | null, names: readonly string[]): string | null {
  for (const read of [pin?.local, pin?.repo]) if (read?.kind === 'valid' && names.includes(read.profile)) return read.profile;
  return null;
}

export function pinLine(pin: PinStatus | null): string {
  if (!pin) return t('profiles.scope.no_pin');
  const word = (read: PinRead) => (read.kind === 'valid' ? read.profile : read.kind === 'invalid' ? t('profiles.scope.layer_invalid') : t('profiles.scope.layer_none'));
  return `${t('profiles.scope.pin_prefix')}${word(pin.local)}${t('profiles.scope.pin_mid')}${word(pin.repo)}`;
}
