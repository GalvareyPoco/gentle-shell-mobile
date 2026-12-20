import { BLACK, WHITE, mix, rgb } from './raster.mjs';

export const GRID = 20;

export class Grid {
  constructor(n = GRID) {
    this.n = n;
    this.cells = new Array(n * n).fill(null);
  }

  set(x, y, color, a = 1) {
    if (x < 0 || y < 0 || x >= this.n || y >= this.n) return;
    this.cells[y * this.n + x] = color === null ? null : { c: color, a };
  }

  get(x, y) {
    return x < 0 || y < 0 || x >= this.n || y >= this.n ? null : this.cells[y * this.n + x];
  }

  fill(inside, color, a = 1) {
    for (let y = 0; y < this.n; y++) for (let x = 0; x < this.n; x++) if (inside(x + 0.5, y + 0.5)) this.set(x, y, color, a);
  }

  circle(cx, cy, r, color, a) {
    this.fill((x, y) => Math.hypot(x - cx, y - cy) <= r, color, a);
  }

  ellipse(cx, cy, rx, ry, color, deg = 0, a = 1, clip = () => true) {
    const t = (deg * Math.PI) / 180;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    this.fill(
      (x, y) => {
        const dx = x - cx;
        const dy = y - cy;
        const u = dx * c + dy * s;
        const v = -dx * s + dy * c;
        return (u / rx) ** 2 + (v / ry) ** 2 <= 1 && clip(x, y);
      },
      color,
      a,
    );
  }

  rect(x0, y0, x1, y1, color, a) {
    this.fill((x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1, color, a);
  }

  poly(points, color, a) {
    this.fill((x, y) => {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }, color, a);
  }

  /** A stroke `w` cells wide (as a distance from the segment). */
  line(x0, y0, x1, y1, color, w = 0.5, a = 1) {
    this.fill((x, y) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) <= w;
    }, color, a);
  }

  blossom(cx, cy, r, petal, heart, turn = -90) {
    const angles = [0, 1, 2, 3, 4].map((k) => ((turn + k * 72) * Math.PI) / 180);
    angles.forEach((t, k) => this.ellipse(cx + Math.cos(t) * r * 0.58, cy + Math.sin(t) * r * 0.58, r * 0.5, r * 0.4, petal, turn + k * 72));
    for (const t of angles) {
      const [nx, ny] = [cx + Math.cos(t) * r * 1.04, cy + Math.sin(t) * r * 1.04];
      this.clear((x, y) => Math.hypot(x - nx, y - ny) <= r * 0.17);
      const between = t + Math.PI / 5;
      const crease = mix(petal, BLACK, 0.18);
      for (let d = r * 0.3; d <= r * 0.8; d += 0.25) {
        const [x, y] = [Math.floor(cx + Math.cos(between) * d), Math.floor(cy + Math.sin(between) * d)];
        if (this.get(x, y)) this.set(x, y, crease);
      }
    }
    this.circle(cx, cy, r * 0.26, heart);
  }

  clear(inside) {
    this.fill(inside, null);
  }
}

/** A point `along` the axis at `deg` from (cx, cy) and `across` it. */
const frame = (cx, cy, deg) => {
  const t = (deg * Math.PI) / 180;
  return (along, across) => [cx + Math.cos(t) * along - Math.sin(t) * across, cy + Math.sin(t) * along + Math.cos(t) * across];
};

function panda(g, hood, rose) {
  const white = rgb('#fdfbf5');
  const black = rgb('#1c191a');
  g.ellipse(10, 20.6, 9.2, 4.6, hood[1]);
  g.ellipse(10, 20.8, 6.5, 3.2, hood[0]);
  g.circle(4.9, 4.6, 2.5, black);
  g.circle(15.1, 4.6, 2.5, black);
  g.ellipse(10, 10.2, 7.3, 6.4, white);
  for (const [x, y] of [[6, 9], [7, 9], [5, 10], [6, 10], [7, 10], [5, 11], [6, 11]]) {
    g.set(x, y, black);
    g.set(19 - x, y, black);
  }
  g.set(6, 10, white);
  g.set(13, 10, white);
  g.rect(9, 13, 10.9, 13.9, black);
  if (rose) {
    g.circle(14.3, 18.2, 1.3, rose[0]);
    g.set(14, 18, rose[1]);
  }
}

/**
 * Each scene's emblem: `draw(grid, colors)` with the theme's `accent`, `text`, `bg` and `sky` (top
 * to bottom) as `[r, g, b]`.
 */
export const EMBLEMS = {
  aurora(g, { accent, bg }) {
    const purple = rgb('#8a6cf0');
    for (let x = 0; x < GRID; x++) {
      const mid = 7.5 + 2.4 * Math.sin(x * 0.42 + 0.6);
      for (let y = 0; y < GRID; y++) {
        const d = y + 0.5 - mid;
        if (d >= -1.5 && d <= 1.6) g.set(x, y, accent);
        else if (d >= -3.6 && d < -1.5) g.set(x, y, mix(accent, purple, 0.65), 0.85);
        else if (d > 1.6 && d <= 2.6) g.set(x, y, mix(accent, bg, 0.45), 0.8);
      }
    }
    for (const [x, y] of [[2, 1], [16, 1], [17, 12], [3, 12]]) g.set(x, y, WHITE);
    g.poly([[0, 20], [0, 16], [4, 13], [7.5, 15.6], [11.5, 12.2], [15.5, 15.6], [18, 14], [20, 15], [20, 20]], mix(bg, BLACK, 0.5));
  },

  petals(g, { accent }) {
    g.blossom(10, 10, 8.2, accent, mix(accent, rgb('#c2386e'), 0.6));
    for (const [x, y] of [[10, 7], [12, 9], [11, 12], [8, 12], [7, 9]]) g.set(x, y, rgb('#ffe08a'));
    g.ellipse(2.5, 17, 1.3, 0.8, mix(accent, WHITE, 0.25), 30);
    g.ellipse(17.5, 2.5, 1.3, 0.8, mix(accent, WHITE, 0.25), -30);
  },

  moonlit(g, { accent }) {
    g.circle(9.5, 10.5, 7.4, accent);
    g.clear((x, y) => Math.hypot(x - 13.4, y - 8.2) <= 6.4);
    g.circle(6.2, 13.6, 0.9, mix(accent, BLACK, 0.2));
    g.set(4, 9, mix(accent, BLACK, 0.2));
    for (const [x, y] of [[15, 15], [16, 3]]) {
      g.set(x, y, WHITE);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.set(x + dx, y + dy, mix(accent, WHITE, 0.5), 0.75);
    }
  },

  'koi-pond'(g, { accent }) {
    const at = frame(9.8, 10.6, -35);
    const white = rgb('#f6f1e8');
    const fin = mix(white, accent, 0.25);
    g.ellipse(...at(-2.6, 3.4), 1.6, 0.8, fin, -35 + 60);
    g.ellipse(...at(-2.6, -3.4), 1.6, 0.8, fin, -35 - 60);
    g.poly([at(4.6, 0), at(9, 2.9), at(7.6, 0), at(9, -2.9)], fin);
    g.ellipse(9.8, 10.6, 6.6, 2.9, white, -35);
    g.ellipse(...at(-1.4, 0.4), 2, 1.9, accent, -35);
    g.ellipse(...at(2.6, -0.4), 1.7, 1.6, accent, -35);
    g.ellipse(...at(-5.1, 0), 1, 1.1, accent, -35);
    const [ex1, ey1] = at(-4.8, 1.3);
    const [ex2, ey2] = at(-4.8, -1.3);
    g.set(Math.floor(ex1), Math.floor(ey1), rgb('#1c191a'));
    g.set(Math.floor(ex2), Math.floor(ey2), rgb('#1c191a'));
  },

  'sakura-dusk'(g, { accent }) {
    g.circle(15.4, 15.2, 4, rgb('#f6a96b'));
    const bark = rgb('#3a2430');
    g.line(0.5, 19, 11.5, 8.5, bark, 0.8);
    g.line(5.5, 14, 4.5, 9, bark, 0.5);
    g.blossom(12.4, 7.2, 6.2, accent, rgb('#ffe08a'));
    g.blossom(4.8, 8.6, 3.8, mix(accent, WHITE, 0.25), rgb('#ffe08a'), -60);
  },

  'neon-rain'(g, { accent, text }) {
    const rain = rgb('#7fb0ff');
    for (const [x, y] of [[2, 1], [6, 0], [15, 1], [18, 3], [1, 12], [18, 13], [3, 17], [16, 17]]) {
      g.set(x, y, rain, 0.85);
      g.set(x, y + 1, rain, 0.85);
    }
    g.ellipse(10, 10, 8.4, 6.6, accent, 0, 1, (_x, y) => y <= 10);
    for (const x of [4, 8, 11, 15]) g.set(x, 9, null);
    g.set(10, 3, accent);
    const rib = mix(accent, BLACK, 0.35);
    for (const x of [6, 13]) for (let y = 5; y < 9; y++) g.set(x, y, rib);
    for (let y = 10; y < 17; y++) g.set(10, y, text);
    g.set(9, 17, text);
    g.set(8, 17, text);
    g.set(8, 16, text);
  },

  jellyfish(g, { accent }) {
    const arm = mix(accent, WHITE, 0.15);
    for (const [base, phase] of [[5.2, 0], [8.4, 1.4], [11.6, 2.6], [14.8, 3.8]]) {
      for (let y = 9; y < 19.5; y++) {
        const x = base + 0.9 * Math.sin(y * 0.85 + phase);
        g.set(Math.floor(x), y, arm, 0.9);
      }
    }
    g.ellipse(10, 9, 7.6, 6.4, mix(accent, WHITE, 0.1), 0, 1, (_x, y) => y <= 9.4);
    g.ellipse(10, 9, 4.6, 3.6, mix(accent, WHITE, 0.45), 0, 1, (_x, y) => y <= 9.4);
    for (let x = 3; x < 17; x++) g.set(x, 9, x % 2 ? accent : mix(accent, BLACK, 0.2));
  },

  'lantern-night'(g, { accent }) {
    const frameColor = rgb('#5a2a14');
    for (let y = 0; y < 3; y++) g.set(10, y, rgb('#c9b59a'));
    g.ellipse(10, 10, 6.6, 6.8, accent, 0, 1, (_x, y) => y >= 3.6 && y <= 16.4);
    g.ellipse(10, 10, 3.6, 4.4, mix(accent, rgb('#fff2c8'), 0.55));
    for (const y of [5, 8, 11, 14]) for (let x = 3; x < 17; x++) if (g.get(x, y)) g.set(x, y, mix(accent, frameColor, 0.35));
    g.rect(6.5, 2.4, 13.5, 3.9, frameColor);
    g.rect(6.5, 16, 13.5, 17.6, frameColor);
    for (let y = 18; y < 20; y++) g.set(10, y, rgb('#d0402a'));
  },

  fireflies(g, { accent }) {
    const grass = rgb('#2f6a3a');
    for (const [x, top, lean] of [[1, 14, 1], [3, 15.5, -1], [5, 13.5, 1.5], [8, 16, 1], [11, 14.5, -1.2], [14, 15.5, 1], [16, 13.5, -1], [18.5, 15, 1]]) g.line(x, 20, x + lean, top, grass, 0.45);
    for (const [x, y] of [[6, 6], [14.5, 4.5], [11, 10.5], [4.5, 12], [16.5, 11.5]]) {
      g.circle(x, y, 2.1, accent, 0.35);
      g.circle(x, y, 1.1, mix(accent, WHITE, 0.3), 0.9);
      g.set(Math.floor(x), Math.floor(y), mix(accent, WHITE, 0.75));
    }
  },

  'snow-cabin'(g, { accent }) {
    const snow = rgb('#eef3fb');
    const wood = rgb('#7a4a2a');
    g.rect(0, 18, 20, 20, snow);
    g.rect(13.6, 4.4, 15.6, 9, wood);
    g.rect(13.2, 3.4, 16, 4.4, snow);
    g.rect(4, 10, 16, 18, wood);
    for (const y of [12, 15]) for (let x = 4; x < 16; x++) g.set(x, y, mix(wood, BLACK, 0.25));
    g.poly([[1.6, 10.8], [10, 3.6], [18.4, 10.8]], snow);
    g.line(2, 11, 18, 11, mix(snow, rgb('#8ea3c0'), 0.5), 0.4);
    g.rect(8, 12.2, 12, 15.8, accent);
    g.set(9, 13, mix(accent, WHITE, 0.5));
    g.line(10, 12.2, 10, 15.8, mix(wood, BLACK, 0.4), 0.3);
    for (const [x, y] of [[2, 2], [17, 1], [1, 7], [19, 14], [3, 15]]) g.set(x, y, snow, 0.9);
  },

  'star-voyage'(g, { accent }) {
    const at = frame(9.4, 10.6, -45);
    g.ellipse(...at(-6.6, 0), 1.8, 1.3, rgb('#ffb347'), -45);
    g.ellipse(...at(-6.2, 0), 1, 0.7, rgb('#fff0b0'), -45);
    g.poly([at(-3.6, 1.5), at(-6, 3.6), at(-5.2, 1.3)], accent);
    g.poly([at(-3.6, -1.5), at(-6, -3.6), at(-5.2, -1.3)], accent);
    g.ellipse(9.4, 10.6, 6, 2.3, rgb('#dfe4f5'), -45);
    g.ellipse(...at(4.2, 0), 1.9, 2.3, accent, -45, 1, (x, y) => {
      const [tx, ty] = at(3.4, 0);
      return (x - tx) * Math.cos(-Math.PI / 4) + (y - ty) * Math.sin(-Math.PI / 4) >= 0 && Math.hypot(x - 9.4, y - 10.6) <= 6.2;
    });
    g.circle(...at(0.8, 0), 1.25, rgb('#4fe3ff'));
    for (const [x, y] of [[2, 3], [16, 16], [5, 17], [17, 7]]) g.set(x, y, WHITE);
  },

  'honu-lagoon'(g, { accent }) {
    const skin = rgb('#9fdcb0');
    const shell = mix(accent, rgb('#1f4a3a'), 0.55);
    g.ellipse(5.2, 7.4, 3.2, 1.2, skin, -35);
    g.ellipse(14.8, 7.4, 3.2, 1.2, skin, 35);
    g.ellipse(6.4, 15.4, 2, 1, skin, 35);
    g.ellipse(13.6, 15.4, 2, 1, skin, -35);
    g.circle(10, 3.7, 1.9, skin);
    g.set(9, 3, rgb('#1c191a'));
    g.set(10, 3, rgb('#1c191a'));
    g.line(10, 16, 10, 18, skin, 0.45);
    g.ellipse(10, 10.6, 4.8, 5.8, shell);
    g.ellipse(10, 10.6, 2.2, 2.8, accent);
    for (const [x, y] of [[8, 6], [11, 6], [7, 9], [12, 9], [7, 12], [12, 12], [8, 15], [11, 15]]) g.set(x, y, accent);
  },

  'cloud-drift'(g, { accent }) {
    g.circle(15, 5.6, 3, rgb('#ffd86b'));
    const cloud = WHITE;
    g.circle(6.6, 12.2, 3.6, cloud);
    g.circle(10.8, 9.6, 4.6, cloud);
    g.circle(14.8, 12.4, 3.4, cloud);
    g.rect(6, 12, 15.5, 15.6, cloud);
    for (let x = 0; x < GRID; x++) for (const y of [15]) if (g.get(x, y)) g.set(x, y, mix(cloud, accent, 0.22));
  },

  rosefall(g, { accent }) {
    const leaf = rgb('#4f8a3c');
    g.line(10, 12, 10, 19.6, leaf, 0.5);
    g.ellipse(12.8, 16.2, 2.2, 1, leaf, -35);
    g.ellipse(7.4, 15.2, 1.8, 0.9, leaf, 35);
    g.circle(10, 7.8, 5, accent);
    g.poly([[5.6, 10.4], [10, 13.2], [14.4, 10.4], [10, 11.4]], leaf);
    const deep = mix(accent, BLACK, 0.38);
    g.ellipse(10, 7.4, 2.8, 2.1, deep, 0, 1, (x, y) => Math.hypot(x - 10, y - 7.4) >= 1.5);
    g.set(10, 7, deep);
    g.set(9, 4, mix(accent, WHITE, 0.4));
    g.set(12, 4, mix(accent, WHITE, 0.4));
    g.ellipse(3.2, 4.4, 1.1, 0.7, accent, 30);
    g.ellipse(16.8, 15.4, 1.1, 0.7, accent, -30);
  },

  'heavy-rain-forest'(g, { accent }) {
    const rain = rgb('#a8d8e8');
    for (const [x, y] of [[1, 1], [5, 3], [17, 0], [19, 4], [12, 2], [2, 10], [18, 10]]) {
      g.set(x, y, rain, 0.85);
      g.set(x, y + 1, rain, 0.85);
    }
    const trunk = rgb('#5a3a24');
    const far = mix(accent, rgb('#0a2a20'), 0.55);
    g.rect(14, 16.5, 15.2, 19.6, trunk);
    for (const [top, half, base] of [[6.5, 3, 11], [9, 3.6, 14], [11.5, 4.2, 17]]) g.poly([[14.6, top], [14.6 - half, base], [14.6 + half, base]], far);
    g.rect(6.4, 17, 7.6, 19.8, trunk);
    const near = mix(accent, rgb('#0a2a20'), 0.25);
    for (const [top, half, base] of [[2.5, 3.4, 8.5], [5.5, 4.2, 12.5], [9, 5, 17]]) g.poly([[7, top], [7 - half, base], [7 + half, base]], near);
  },

  'tube-amp'(g, { accent }) {
    const glass = rgb('#cfd8e3');
    const envelope = (x, y) => (y >= 5 && y <= 16 && x >= 5.6 && x <= 14.4) || Math.hypot(x - 10, y - 5.4) <= 4.4;
    g.fill(envelope, rgb('#26303a'));
    g.fill((x, y) => envelope(x, y) && (!envelope(x - 1, y) || !envelope(x + 1, y) || !envelope(x, y - 1)), glass, 0.9);
    g.rect(7.6, 7, 12.4, 13.4, rgb('#6b6f78'));
    g.rect(8.4, 8, 11.6, 12.4, accent);
    g.line(10, 8.4, 10, 12, mix(accent, rgb('#fff0b0'), 0.7), 0.35);
    g.ellipse(10, 4.2, 2.2, 0.8, rgb('#9aa3ad'));
    g.rect(5, 16, 15, 18.6, rgb('#2b2420'));
    for (const x of [6, 8, 11, 13]) g.set(x, 19, rgb('#9aa3ad'));
  },

  'context-rain'(g, { accent, bg }) {
    const head = rgb('#f2fff8');
    for (const [x, top, length] of [[1, 2, 6], [4, 0, 9], [7, 5, 5], [10, 1, 8], [13, 3, 7], [16, 0, 6], [18, 6, 5]]) {
      for (let k = 0; k < length; k++) g.set(x, top + k, accent, 0.35 + (0.65 * k) / length);
      g.set(x, top + length, head);
    }
    for (let y = 15; y < GRID; y++) for (let x = 0; x < GRID; x++) g.set(x, y, (x + y) % 3 === 0 ? mix(accent, bg, 0.4) : accent);
  },

  'egdev-pulso'(g) {
    const red = ['#E91B35', '#B5142A', '#800C1D'].map(rgb);
    const graphite = ['#4a4c55', '#3a3c44', '#2D2E33'].map(rgb);
    g.circle(10, 7.8, 7, rgb('#b40a1e'), 0.22);
    const cube = (cx, top, w, h, colors) => {
      g.poly([[cx, top], [cx + w, top + w * 0.58], [cx, top + w * 1.16], [cx - w, top + w * 0.58]], colors[0]);
      g.poly([[cx - w, top + w * 0.58], [cx, top + w * 1.16], [cx, top + w * 1.16 + h], [cx - w, top + w * 0.58 + h]], colors[1]);
      g.poly([[cx, top + w * 1.16], [cx + w, top + w * 0.58], [cx + w, top + w * 0.58 + h], [cx, top + w * 1.16 + h]], colors[2]);
    };
    cube(4.2, 13.2, 3.2, 3, graphite);
    cube(15.8, 13.6, 3.2, 2.4, graphite);
    cube(10, 1.8, 5.2, 5.6, red);
  },

  panda(g, { accent }) {
    panda(g, [rgb('#6aa64a'), mix(accent, rgb('#55883a'), 0.5)]);
  },

  'gentle-panda'(g) {
    panda(g, [rgb('#5f86b8'), rgb('#3d5a8a')], [rgb('#ff76c3'), rgb('#c44f8f')]);
  },
};
