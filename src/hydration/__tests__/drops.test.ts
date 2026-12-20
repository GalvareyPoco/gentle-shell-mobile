import { between, cardRise, cardShown, CARD_IN, DROP, DROPS, dropAt, DURATION, FADE, filledRows, GLASS_COLS, GLASS_DOT, GLASS_ROWS, level, noise, splashAt, timing, waterColors } from '../drops';

/** On u32 arithmetic, written with BigInt as a second reading. */
function rustNoise(i: number, salt: number): number {
  const M = 0xffffffffn;
  let x = ((BigInt(i) * 0x9e3779b9n) & M) ^ ((BigInt(salt) * 0x85ebca6bn) & M);
  x ^= x >> 15n;
  x = (x * 0x2c1b3c6dn) & M;
  x ^= x >> 12n;
  return Number(x & 0xffffn) / 65535;
}

describe('the show’s constants (drops.rs)', () => {
  it('lasts 6 s, rains 28 drops of the desktop’s sprite, and brings the card in and out at its times', () => {
    expect(DURATION).toBe(6000);
    expect(DROPS).toBe(28);
    expect(DROP).toEqual(['...#...', '..###..', '.#####.', '.#o###.', '#o#####', '#o#####', '#######', '.#####.', '..###..']);
    expect(CARD_IN).toEqual([0.08, 0.2]);
    expect(FADE).toEqual([0.86, 0.98]);
    expect([GLASS_COLS, GLASS_ROWS, GLASS_DOT]).toEqual([13, 16, 4]);
  });

  it('draws the same pseudo-random drops as the desktop', () => {
    for (const [i, salt] of [
      [0, 1],
      [1, 2],
      [7, 3],
      [27, 5],
      [13, 4],
    ]) {
      expect(noise(i, salt)).toBe(rustNoise(i, salt));
    }
    const [start, fall] = timing(3);
    expect(start).toBeCloseTo(0.02 + 0.42 * rustNoise(3, 2), 10);
    expect(fall).toBeCloseTo(0.13 + 0.07 * rustNoise(3, 3), 10);
  });
});

describe('the glass (drops.rs `level`, `glass`)', () => {
  it('is empty at the start and full before the card fades', () => {
    expect(level(0)).toBe(0);
    expect(level(FADE[0])).toBe(1);
    expect(filledRows(0)).toBe(0);
    expect(filledRows(1)).toBe(GLASS_ROWS - 2);
  });

  it('fills as the drops land, never emptying on the way', () => {
    let last = 0;
    for (let t = 0; t <= 1; t += 0.01) {
      const now = level(t);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });
});

describe('a drop’s fall and splash (drops.rs `rain`)', () => {
  it('falls from above the window with gravity, then splashes where it lands', () => {
    const [start, fall] = timing(0);
    expect(dropAt(0, start - 0.01, 400, 800)).toBeNull();
    const top = dropAt(0, start, 400, 800)!;
    expect(top.y).toBeCloseTo(-30, 6);
    expect(top.x).toBeCloseTo(400 * (0.05 + 0.9 * noise(0, 1)), 6);
    expect(top.dot).toBeCloseTo(3 + 2 * noise(0, 5), 6);
    const floor = 800 - 24 - 90 * noise(0, 4);
    const half = dropAt(0, start + fall / 2, 400, 800)!;
    expect(half.y).toBeCloseTo(-30 + (floor + 30) * 0.25, 6);
    // Landed: no drop, a splash for 10 % of the show.
    expect(dropAt(0, start + fall + 1e-6, 400, 800)).toBeNull();
    const splash = splashAt(0, start + fall + 0.05, 400, 800)!;
    expect(splash.s).toBeCloseTo(0.5, 6);
    expect(splash.floor).toBeCloseTo(floor, 6);
    expect(splashAt(0, start + fall + 0.1 + 1e-6, 400, 800)).toBeNull();
    expect(splashAt(0, start + fall - 0.01, 400, 800)).toBeNull();
  });
});

describe('the card (drops.rs `card`)', () => {
  it('rises in on the spring, holds, and fades with the rain', () => {
    expect(cardShown(0)).toBe(0);
    expect(cardRise(0)).toBe(14);
    expect(cardShown(0.5)).toBe(1);
    expect(cardRise(0.5)).toBe(0);
    expect(cardShown(1)).toBe(0);
    expect(between(0.92, FADE)).toBeCloseTo(0.5, 6);
  });
});

describe('the water’s colours (drops.rs `water`)', () => {
  it('are the info colour and a lighter glint of its hue', () => {
    // hsl(240°, 60%, 50%) → glint hsl(240°, 30%, 80%).
    expect(waterColors('#3333cc')).toEqual({ body: '#3333cc', glint: '#bdbddb' });
    // hsl(240°, 100%, 90%): the glint's lightness stops at 0.95 (hsl(240°, 50%, 95%)).
    expect(waterColors('#ccccff').glint).toBe('#ececf9');
  });
});
