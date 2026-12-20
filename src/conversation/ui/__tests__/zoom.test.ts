import { clampPan, clampScale, doubleTap, DOUBLE_TAP_SCALE, IDENTITY, MAX_SCALE, MIN_SCALE, pan, pinch, spreadOf, stepZoom, type Zoom } from '../zoom';

const BOX = { width: 300, height: 400 };

describe('zoom', () => {
  it('keeps the scale between 1 and 5', () => {
    expect([MIN_SCALE, MAX_SCALE, DOUBLE_TAP_SCALE]).toEqual([1, 5, 2.5]);
    expect([0.2, 1, 3, 9].map(clampScale)).toEqual([1, 1, 3, 5]);
  });

  it('pans only as far as the zoomed image reaches, and not at all unzoomed', () => {
    expect(clampPan({ scale: 1, x: 40, y: -40 }, BOX)).toEqual({ scale: 1, x: 0, y: 0 });
    // At 2x the image is 600x800: 150 px of it hang out on each side, 200 above and below.
    expect(clampPan({ scale: 2, x: 400, y: -500 }, BOX)).toEqual({ scale: 2, x: 150, y: -200 });
    expect(clampPan({ scale: 2, x: 20, y: 30 }, BOX)).toEqual({ scale: 2, x: 20, y: 30 });
  });

  it('a pan moves from where the touch began, within the bounds', () => {
    const start = { scale: 2, x: 10, y: 10 };
    expect(pan(start, { dx: 30, dy: -20 }, BOX)).toEqual({ scale: 2, x: 40, y: -10 });
    expect(pan(start, { dx: 999, dy: 999 }, BOX)).toEqual({ scale: 2, x: 150, y: 200 });
    expect(pan(IDENTITY, { dx: 50, dy: 50 }, BOX)).toEqual(IDENTITY);
  });

  it('a pinch scales by the fingers’ spread about their midpoint, which stays under them', () => {
    // Fingers spread from 100 to 200 px apart, about the box's center: 2x, no shift.
    const centered = pinch(IDENTITY, { distance: 100, center: { x: 0, y: 0 } }, { distance: 200, center: { x: 0, y: 0 } }, BOX);
    expect(centered).toEqual({ scale: 2, x: 0, y: 0 });
    // About a point 50 px right of the center: that point stays under the fingers.
    const off = pinch(IDENTITY, { distance: 100, center: { x: 50, y: 0 } }, { distance: 200, center: { x: 50, y: 0 } }, BOX);
    expect(off).toEqual({ scale: 2, x: -50, y: 0 });
    // Never past the bounds.
    expect(pinch(IDENTITY, { distance: 100, center: { x: 0, y: 0 } }, { distance: 2000, center: { x: 0, y: 0 } }, BOX).scale).toBe(MAX_SCALE);
    expect(pinch({ scale: 2, x: 100, y: 0 }, { distance: 200, center: { x: 0, y: 0 } }, { distance: 50, center: { x: 0, y: 0 } }, BOX)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('a double tap zooms in at the tapped point, and out again when zoomed', () => {
    // 60 px right of the center, at 2.5x: that point stays where it was.
    const zoomed = doubleTap(IDENTITY, { x: 60, y: 0 }, BOX);
    expect(zoomed).toEqual({ scale: DOUBLE_TAP_SCALE, x: -90, y: 0 });
    expect(doubleTap(zoomed, { x: 0, y: 0 }, BOX)).toEqual(IDENTITY);
    // Near the edge, bounded.
    expect(doubleTap(IDENTITY, { x: 150, y: 200 }, BOX)).toEqual({ scale: DOUBLE_TAP_SCALE, x: -225, y: -300 });
  });

  describe('non-finite input gives a finite scale and shift (the previous zoom, or the whole image)', () => {
    const finite = (z: Zoom) => [z.scale, z.x, z.y].every(Number.isFinite);
    const START: Zoom = { scale: 2, x: 20, y: -30 };
    const C = { x: 0, y: 0 };

    it('a pinch with a NaN or infinite distance or point keeps the zoom it began on', () => {
      for (const [begin, now] of [
        [{ distance: NaN, center: C }, { distance: 200, center: C }],
        [{ distance: 100, center: C }, { distance: NaN, center: C }],
        [{ distance: 100, center: C }, { distance: Infinity, center: C }],
        [{ distance: Infinity, center: C }, { distance: 100, center: C }],
        [{ distance: 100, center: { x: NaN, y: 0 } }, { distance: 200, center: C }],
        [{ distance: 100, center: C }, { distance: 200, center: { x: 0, y: Infinity } }],
      ]) {
        const z = pinch(START, begin, now, BOX);
        expect(finite(z)).toBe(true);
        expect(z).toEqual(START);
      }
    });

    it('a pinch from touches with NaN coordinates keeps the zoom', () => {
      const bad = spreadOf({ pageX: NaN, pageY: 0 }, { pageX: 10, pageY: 0 }, C);
      expect(pinch(START, { distance: 100, center: C }, bad, BOX)).toEqual(START);
    });

    it('a pan with a NaN or infinite delta keeps the zoom it began on', () => {
      expect(pan(START, { dx: NaN, dy: 0 }, BOX)).toEqual(START);
      expect(pan(START, { dx: 0, dy: -Infinity }, BOX)).toEqual(START);
    });

    it('a non-finite box keeps the previous zoom', () => {
      for (const box of [
        { width: NaN, height: 400 },
        { width: 300, height: Infinity },
      ]) {
        expect(pan(START, { dx: 5, dy: 5 }, box)).toEqual(START);
        expect(pinch(START, { distance: 100, center: C }, { distance: 150, center: C }, box)).toEqual(START);
        expect(doubleTap(IDENTITY, { x: 10, y: 10 }, box)).toEqual(IDENTITY);
        expect(stepZoom(START, 1, box)).toEqual(START);
        expect(finite(clampPan(START, box))).toBe(true);
      }
    });

    it('a double tap at a NaN point keeps the zoom; zoomed in, it still goes back to the whole image', () => {
      expect(doubleTap(IDENTITY, { x: NaN, y: 0 }, BOX)).toEqual(IDENTITY);
      expect(doubleTap(START, { x: NaN, y: 0 }, BOX)).toEqual(IDENTITY);
    });

    it('a non-finite previous zoom falls back to the whole image', () => {
      const broken: Zoom = { scale: NaN, x: 0, y: 0 };
      expect(pan(broken, { dx: 5, dy: 5 }, BOX)).toEqual(IDENTITY);
      expect(pinch(broken, { distance: 100, center: C }, { distance: 200, center: C }, BOX)).toEqual(IDENTITY);
      expect(stepZoom({ scale: 2, x: Infinity, y: 0 }, 1, BOX)).toEqual(IDENTITY);
      expect(doubleTap({ scale: 1, x: NaN, y: 0 }, { x: 10, y: 0 }, BOX)).toEqual(IDENTITY);
      expect(clampPan({ scale: Infinity, x: 0, y: 0 }, BOX)).toEqual(IDENTITY);
    });

    it('clampScale and clampPan never return NaN', () => {
      expect(clampScale(NaN)).toBe(MIN_SCALE);
      expect(clampScale(Infinity)).toBe(MAX_SCALE);
      expect(clampPan({ scale: 2, x: NaN, y: 10 }, BOX)).toEqual({ scale: 2, x: 0, y: 10 });
    });
  });

  it('zooms in and out by steps (the screen reader’s adjust), bounded', () => {
    expect(stepZoom(IDENTITY, 1, BOX).scale).toBe(1.5);
    expect(stepZoom({ scale: 4, x: 0, y: 0 }, 1, BOX).scale).toBe(MAX_SCALE);
    expect(stepZoom({ scale: 1.2, x: 30, y: 0 }, -1, BOX)).toEqual(IDENTITY);
  });
});
