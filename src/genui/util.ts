export const arr = <T = unknown>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export const str = (v: unknown): string =>
  v == null ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);

export const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export const textWidth = (text: string, size = 13): number => Math.ceil(text.length * size * 0.56);

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const cloneJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function listNames(names: string[], max: number): string {
  const shown = names.slice(0, max);
  const more = names.length - shown.length;
  if (!shown.length) return '';
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  if (shown.length === 1) return shown[0];
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

export const plural = (count: number, one: string, other: string): string => `${count} ${count === 1 ? one : other}`;
