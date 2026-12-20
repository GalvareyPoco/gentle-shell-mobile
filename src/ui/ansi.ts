import { blend } from '../theme';
import type { PiTheme } from '../theme/gentlemanCute';
import { parseTheme } from '../theme/palette';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0').toUpperCase()}`;

const GENTLE: Record<string, number[]> = {
  'Gentleman-Cute': [
    0x1b1219, 0xff718f, 0xb4e7c7, 0xf2b86d, 0xa9c7ee, 0xf095c8, 0xc4daf6, 0xf6eff3,
    0x76616b, 0xff94ab, 0xc9f0d7, 0xe0c27a, 0xc0d6f3, 0xffb1dd, 0xd8e7fa, 0xffffff,
  ],
  'Gentleman-Sexy': [
    0x1b1219, 0xff718f, 0xb4e7c7, 0xf2b86d, 0xa9c7ee, 0xf43888, 0xc4daf6, 0xf6eff3,
    0x76616b, 0xff94ab, 0xc9f0d7, 0xe0c27a, 0xc49bff, 0xff4f9a, 0xd8e7fa, 0xffffff,
  ],
  Gentle: [
    0x161d2e, 0xcb7c94, 0xb7cc85, 0xdeba87, 0x7fb4ca, 0xc99ad6, 0xa3b5d6, 0xf3f6f9,
    0x8394a3, 0xe0a3b5, 0xd1e8a9, 0xe0c15a, 0x8fb8dd, 0xb99bf2, 0xc3d1e8, 0xffffff,
  ],
  Studio: [
    0x25252a, 0xe07a74, 0x7fb08a, 0xd6b46a, 0x7c9cbf, 0xa58abf, 0x7fb0a8, 0xc8c8cc,
    0x55555c, 0xeb928c, 0x98c5a2, 0xe2c68b, 0x9db7d5, 0xbda6d4, 0x9cc7bf, 0xececec,
  ],
  'Studio Light': [
    0x3a3a3f, 0xb3423a, 0x3f7d4f, 0x9a6b12, 0x3f6a9a, 0x8f6a9e, 0x3f7d8a, 0x9a9aa0,
    0x8e8e93, 0xcc5f57, 0x599a68, 0xb3872f, 0x2f5580, 0x7a5588, 0x2f6572, 0x1f1f1f,
  ],
  Clay: [
    0x333230, 0xe0786b, 0x8fb37f, 0xd9b26a, 0x9fb3c8, 0xd8a0b4, 0xa8c8bd, 0xece9e1,
    0x75726b, 0xeb968a, 0xa8c79a, 0xe4c68f, 0xbcccd9, 0xe2b6c6, 0xc2dcd0, 0xf5f2ea,
  ],
  'Clay Light': [
    0x3e3d39, 0xb0413a, 0x4f7a43, 0x94661a, 0x4a6d8c, 0xa15c74, 0x3f7d78, 0x7d7870,
    0x9a958b, 0xc9544c, 0x64945a, 0xb08124, 0x6a8aa6, 0xb8748c, 0x54938d, 0x2b2a27,
  ],
};

const BASES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const;

export function ansiTable(file: PiTheme): string[] {
  const tuned = GENTLE[file.name];
  if (tuned) return tuned.map(hex);
  const t = parseTheme(file);
  const vars = file.vars ?? {};
  const variable = (key: string, depth = 0): string | null => {
    const value = vars[key];
    if (!value || depth >= 8) return null;
    return value.startsWith('#') ? value.toUpperCase() : variable(value, depth + 1);
  };
  const [black, white] = t.light ? [blend(t.fg, t.bg, 0.1), blend(t.bg, t.fg, 0.25)] : [blend(t.bg, t.fg, 0.12), blend(t.fg, t.bg, 0.05)];
  const bright = (c: string) => (t.light ? blend(c, '#000000', 0.15) : blend(c, '#FFFFFF', 0.25));
  const red = t.danger;
  const green = t.success;
  const yellow = t.warning;
  const blue = t.syntax.function;
  const magenta = t.syntax.keyword;
  const cyan = t.syntax.operator;
  const ansi = [
    black, red, green, yellow, blue, magenta, cyan, white,
    t.faint, bright(red), bright(green), bright(yellow), bright(blue), bright(magenta), bright(cyan), t.light ? t.fg : '#FFFFFF',
  ];
  BASES.forEach((base, i) => {
    const plain = variable(base);
    if (plain) ansi[i] = plain;
    const lit = variable(`bright${base[0].toUpperCase()}${base.slice(1)}`);
    if (lit) ansi[i + 8] = lit;
  });
  const purple = variable('purple');
  if (purple) ansi[5] = purple;
  return ansi;
}

const NAMES = [...BASES, ...BASES.map((b) => `bright${b[0].toUpperCase()}${b.slice(1)}`)] as const;

export function xtermAnsi(table: readonly string[]): Record<(typeof NAMES)[number], string> {
  return Object.fromEntries(NAMES.map((name, i) => [name, table[i]])) as Record<(typeof NAMES)[number], string>;
}
