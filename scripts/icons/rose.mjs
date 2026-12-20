// The pixel rose braille art, copied unchanged from gentle-shell-gpui so icons build without a
// desktop checkout.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ROSE_SOURCE_COMMIT = 'd67fc27307dcfb12e8bea329f18838e029b8e557';

export const ROSE = [
  "            ⣠⣿⣿⣶⣶⣤⣤⣤⣤⣤⣤⣤⣀    ⢀⡀",
  "         ⢀⣴⣾⣿⣿⠟⠝⢙⣙⣙⣙⣙⢙⣿⣷⢿⢿⢿⢿⢿⣿⣷⣄⡀",
  "      ⣀⣠⣴⣿⣿⣿⠟⢡⣶⡿⠟⢟⡽⣿⣿⣿⣿⡟⢶⣤⣤⣄⣁⠁⠙⢿⣿⣦",
  "   ⢀⣴⣿⣿⠅⣿⣿⣿⠅⢀⣿⠏ ⢰⡏⢹⢯⡤⢖⣯⣍⠻⡍⢻⡌⢽⣷⠄ ⢿⣿⡷⢶⣤⣤",
  "⢀⣀⣴⣿⣿⣿⠟ ⠹⣿⣿  ⢻⣇ ⠘⠻⣦⣈⢙⣻⣿⣷⣾⡥⠜⢁⣼⠟⠁⢴⣿⡿⠁⢽⣿⣿⣄",
  "⢻⣿⢿⣿⣿⣟⠅  ⠘⢿⣧ ⠘⠙⢦⣀  ⠙⠳⢤  ⢀⡴⠞⠛⠝⢀⣴⣿⠟  ⢽⣿⣿⢿⡆",
  " ⣿⢝⢿⣿⣧⠁   ⢸⠍⠳⣄  ⠉⠓⠦⢄⢀⣀⣁⣤⣥⣤⣤⣶⠿⢿⡟⠁   ⣽⣿⢿⣽⡇",
  " ⢿⣟⠝⢿⣿⣷⣄  ⠝⠕⠅⠈⠂ ⢀⡤⠖⠛⠉⠉⡁⣀   ⢀⠅⢽⠇  ⢀⣽⣿⣿⣿⠏",
  " ⠈⠻⢷⣝⣝⣿⢿⢷⣤⣄    ⠴⠉⠄⢔⢴⢾⢿⢿⢿⢗⠔⠔⠄⠁ ⢁⢄⣵⣿⡿⠟⢉⢽⣷⡄",
  "    ⠈⠉⠉⢿⡛⠿⢿⣿⣶⣤⣀⡁  ⠁⠁⠙⠅⠙⠁⠁⠁ ⣀⣴⣾⢿⠿⠛⠉ ⢤⣽⣿⣿⣇",
  "       ⠈⢿⣧⡄ ⠁⠉⠛⠿⠿⢷⣶⣤⣀   ⢀⡴⠛⠉⠁ ⠁ ⢀⣴⢿⢿⣽⠟⠉⠁",
  "         ⠙⠻⣷⣥⣄⢀    ⠈⠙⢷⡄ ⠁ ⢀⢄⣴⣴⢵⠿⢟⣭⣽⠟⠁",
  "            ⢉⢙⣛⣿⠷⢤⣄⡀  ⢿⢠⠔⢓⣛⠿⠿⠷⠷⠟⠛⠉⠁",
  "            ⠈⠙⠛⠛⠓⠒⢖⠙⠷⡄⢈⡴⠟⢅⢴⣶⣤⣤⠄",
  "                   ⢷⡄⠱⢍⡤⠐⠉⠉⠉⠉",
  "                   ⠈⣷ ⠍",
  "                    ⣿⢄",
];

/** generate.py `DOTS`: braille bits 0-2 and 6 are the left column (rows 0-3), 3-5 and 7 the right. */
const DOTS = [
  [0, 0],
  [0, 1],
  [0, 2],
  [1, 0],
  [1, 1],
  [1, 2],
  [0, 3],
  [1, 3],
];

export function roseDots(lines = ROSE) {
  const dots = [];
  lines.forEach((line, row) => {
    [...line].forEach((ch, col) => {
      const bits = ch.codePointAt(0) - 0x2800;
      if (bits < 0 || bits > 0xff) return;
      DOTS.forEach(([dx, dy], bit) => {
        if ((bits >> bit) & 1) dots.push([col * 2 + dx, row * 4 + dy]);
      });
    });
  });
  return dots;
}

export function desktopRose(root) {
  const src = readFileSync(join(root, 'crates/app/src/shared/banner.rs'), 'utf8');
  const block = /const ROSE: &\[&str\] = &\[(.*?)\];/s.exec(src);
  if (!block) throw new Error('ROSE art not found in banner.rs');
  return [...block[1].matchAll(/"(.*)"/g)].map((m) => m[1]);
}
