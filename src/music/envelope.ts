export interface MusicState {
  playing: boolean;
  volume: number;
  name: string;
  genre: string;
  mood: string;
}

export type CtlErrorCode = 'nothing_playing' | 'invalid_request' | 'unavailable';

export type CtlEnvelope =
  | { kind: 'running'; state: MusicState }
  | { kind: 'stopped' }
  | { kind: 'error'; code: CtlErrorCode; message: string }
  | { kind: 'malformed' };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function parseCtl(stdout: string): CtlEnvelope {
  let value: Json | null = null;
  for (const line of stdout.split('\n').reverse()) {
    try {
      const parsed: unknown = JSON.parse(line.trim());
      if (isObject(parsed)) {
        value = parsed;
        break;
      }
    } catch {
    }
  }
  if (!value) return { kind: 'malformed' };
  if (value.ok === false) return errorOf(value);
  if (value.ok !== true) return { kind: 'malformed' };
  if (value.running !== true) return { kind: 'stopped' };
  return { kind: 'running', state: stateOf(value) };
}

function errorOf(value: Json): CtlEnvelope {
  const error = isObject(value.error) ? value.error : {};
  const message = text(error.message) || 'gentle-stream refused the request';
  const code: CtlErrorCode = error.code === 'nothing_playing' || error.code === 'invalid_request' ? error.code : 'unavailable';
  return { kind: 'error', code, message };
}

function stateOf(value: Json): MusicState {
  const volume = typeof value.volume === 'number' && Number.isFinite(value.volume) ? Math.min(100, Math.max(0, Math.round(value.volume))) : 0;
  return { playing: value.playing === true, volume, name: text(value.name), genre: text(value.genre), mood: text(value.mood) };
}

export function details(state: MusicState): string {
  const parts = state.genre ? [state.genre] : [];
  if (state.mood) parts.push(`\u201c${state.mood}\u201d`);
  return parts.join(' · ');
}
