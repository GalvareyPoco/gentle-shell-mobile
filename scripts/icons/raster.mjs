export function rgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not a #rrggbb color: ${hex}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mix(a, b, t) {
  return a.map((v, i) => v + (b[i] - v) * t);
}

export function luminance(c) {
  const lin = (v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = c.map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const WHITE = [255, 255, 255];
export const BLACK = [0, 0, 0];

export function along(stops, t) {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [o1, c1] = stops[i];
    const [o0, c0] = stops[i - 1];
    if (t <= o1) return mix(c0, c1, (t - o0) / (o1 - o0 || 1));
  }
  return stops[stops.length - 1][1];
}

export class Canvas {
  constructor(width, height = width) {
    this.width = width;
    this.height = height;
    // Straight (not premultiplied) RGBA, as floats.
    this.data = new Float64Array(width * height * 4);
  }

  over(x, y, color, alpha) {
    if (alpha <= 0 || x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    const a = Math.min(1, alpha);
    const below = this.data[i + 3];
    const out = a + below * (1 - a);
    if (out <= 0) return;
    for (let k = 0; k < 3; k++) this.data[i + k] = (color[k] * a + this.data[i + k] * below * (1 - a)) / out;
    this.data[i + 3] = out;
  }

  /** Every pixel through `shader(u, v)` (0–1 across and down, at the pixel's center) → `[color, alpha]` or null. */
  shade(shader) {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const hit = shader((x + 0.5) / this.width, (y + 0.5) / this.height);
        if (hit) this.over(x, y, hit[0], hit[1]);
      }
    }
  }

  /** The rectangle [x0, x1) × [y0, y1) in pixels, each pixel painted by how much of it the rectangle covers. */
  rect(x0, y0, x1, y1, color, alpha = 1) {
    const left = Math.max(0, Math.floor(x0));
    const right = Math.min(this.width, Math.ceil(x1));
    const top = Math.max(0, Math.floor(y0));
    const bottom = Math.min(this.height, Math.ceil(y1));
    for (let y = top; y < bottom; y++) {
      const cy = Math.min(y + 1, y1) - Math.max(y, y0);
      if (cy <= 0) continue;
      for (let x = left; x < right; x++) {
        const cx = Math.min(x + 1, x1) - Math.max(x, x0);
        if (cx > 0) this.over(x, y, color, alpha * cx * cy);
      }
    }
  }

  roundMask(inset, radius) {
    const { width: w, height: h } = this;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const dx = Math.max(inset + radius - px, px - (w - inset - radius), 0);
        const dy = Math.max(inset + radius - py, py - (h - inset - radius), 0);
        const outside = Math.hypot(dx, dy) - radius;
        const edge = Math.max(inset - px, px - (w - inset), inset - py, py - (h - inset));
        const keep = Math.min(1, Math.max(0, 0.5 - Math.max(outside, edge)));
        this.data[(y * w + x) * 4 + 3] *= keep;
      }
    }
  }

  draw(other) {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const i = (y * this.width + x) * 4;
        this.over(x, y, [other.data[i], other.data[i + 1], other.data[i + 2]], other.data[i + 3]);
      }
    }
  }

  bytes(channels, matte = BLACK) {
    const out = new Uint8Array(this.width * this.height * channels);
    for (let p = 0; p < this.width * this.height; p++) {
      const a = this.data[p * 4 + 3];
      for (let k = 0; k < 3; k++) {
        const v = channels === 3 ? this.data[p * 4 + k] * a + matte[k] * (1 - a) : this.data[p * 4 + k];
        out[p * channels + k] = Math.round(Math.min(255, Math.max(0, v)));
      }
      if (channels === 4) out[p * 4 + 3] = Math.round(Math.min(1, Math.max(0, a)) * 255);
    }
    return out;
  }
}
