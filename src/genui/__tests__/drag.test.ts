import { canvasDelta, dragPhase, dragTo, GRID, hitTarget, LONG_PRESS_MS, snap, yieldsToScroll } from '../ui/drag';

describe('snap', () => {
  it('rounds to the desktop grid of 20', () => {
    expect(GRID).toBe(20);
    expect([0, 9, 10, 11, 29, 30, -9, -11].map((v) => snap(v))).toEqual([0, 0, 20, 20, 20, 40, -0, -20]);
  });

  it('takes another grid', () => {
    expect(snap(13, 5)).toBe(15);
  });
});

describe('canvasDelta', () => {
  it('divides the finger’s move by the zoom', () => {
    expect(canvasDelta(40, -20, 2)).toEqual({ dx: 20, dy: -10 });
    expect(canvasDelta(10, 10, 0.5)).toEqual({ dx: 20, dy: 20 });
  });

  it('treats a missing or broken scale as 1', () => {
    expect(canvasDelta(10, 5, 0)).toEqual({ dx: 10, dy: 5 });
    expect(canvasDelta(10, 5, Number.NaN)).toEqual({ dx: 10, dy: 5 });
  });
});

describe('dragTo', () => {
  it('is the start plus the delta, snapped (pointer.rs Change::Move)', () => {
    expect(dragTo({ x: 100, y: 40 }, { dx: 27, dy: -12 })).toEqual({ x: 120, y: 20 });
  });

  it('does not snap with grid 0', () => {
    expect(dragTo({ x: 100, y: 40 }, { dx: 27, dy: -12 }, 0)).toEqual({ x: 127, y: 28 });
  });
});

describe('hitTarget', () => {
  const targets = [
    { id: 'todo', x: 0, y: 0, width: 100, height: 300 },
    { id: 'doing', x: 110, y: 0, width: 100, height: 300 },
    { id: 'inner', x: 120, y: 10, width: 20, height: 20 },
  ];

  it('finds the target under the point; the last drawn wins where they overlap', () => {
    expect(hitTarget({ x: 50, y: 50 }, targets)).toBe('todo');
    expect(hitTarget({ x: 150, y: 200 }, targets)).toBe('doing');
    expect(hitTarget({ x: 125, y: 15 }, targets)).toBe('inner');
  });

  it('counts the edges in and the gaps out', () => {
    expect(hitTarget({ x: 100, y: 300 }, targets)).toBe('todo');
    expect(hitTarget({ x: 105, y: 10 }, targets)).toBeNull();
    expect(hitTarget({ x: 50, y: 301 }, targets)).toBeNull();
    expect(hitTarget({ x: 0, y: 0 }, [])).toBeNull();
  });
});

describe('dragPhase, long press then drag', () => {
  it('arms after the long press and drags from then on', () => {
    expect(LONG_PRESS_MS).toBeGreaterThan(0);
    let p = dragPhase('idle', { type: 'down' });
    expect(p).toBe('pressing');
    p = dragPhase(p, { type: 'move', dx: 2, dy: 1 });
    expect(p).toBe('pressing');
    p = dragPhase(p, { type: 'armed' });
    expect(p).toBe('dragging');
    p = dragPhase(p, { type: 'move', dx: 80, dy: 0 });
    expect(p).toBe('dragging');
    expect(dragPhase(p, { type: 'up' })).toBe('idle');
  });

  it('a move past the slop before it arms is a scroll: the timer no longer arms it', () => {
    let p = dragPhase(dragPhase('idle', { type: 'down' }), { type: 'move', dx: 0, dy: 12 });
    expect(p).toBe('scrolling');
    p = dragPhase(p, { type: 'armed' });
    expect(p).toBe('scrolling');
    expect(dragPhase(p, { type: 'up' })).toBe('idle');
  });

  it('drags at once without a long press (immediate)', () => {
    expect(dragPhase('idle', { type: 'down', immediate: true })).toBe('dragging');
  });

  it('a terminate ends any phase', () => {
    expect(dragPhase('dragging', { type: 'terminate' })).toBe('idle');
    expect(dragPhase('pressing', { type: 'terminate' })).toBe('idle');
  });

  it('lets a scroll or the canvas pan take the touch until it drags', () => {
    expect(yieldsToScroll('idle')).toBe(true);
    expect(yieldsToScroll('pressing')).toBe(true);
    expect(yieldsToScroll('scrolling')).toBe(true);
    expect(yieldsToScroll('dragging')).toBe(false);
  });
});
