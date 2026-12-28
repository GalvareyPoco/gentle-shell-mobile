import { colors } from '../theme';

const BADGE_COLORS = ['accent', 'info', 'teal', 'success', 'champagne', 'warning', 'danger', 'purple'] as const;

function utf8(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return bytes;
}

export function badgeColorFor(name: string): (typeof BADGE_COLORS)[number] {
  let hash = 5381;
  for (const b of utf8(name)) hash = (Math.imul(hash, 33) ^ b) >>> 0;
  return BADGE_COLORS[hash % BADGE_COLORS.length];
}

export function markHue(name: string): string {
  return colors[badgeColorFor(name)];
}

export function initials(name: string, words: number): string {
  let out = name
    .split(/[^\p{L}\p{N}]/u)
    .filter(Boolean)
    .slice(0, words)
    .map((word) => [...word][0].toUpperCase())
    .join('');
  if (!out) return '·';
  if ([...out].length < words) {
    const second = [...name].filter((c) => /[\p{L}\p{N}]/u.test(c))[1];
    if (second) out += second.toLowerCase();
  }
  return out;
}
