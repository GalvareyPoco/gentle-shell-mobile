import { intersects, labelSize } from '../layout/graph';
import { stateCanvas, stateLayout } from '../layout/state';
import { parseMachine, transitionText } from '../model/state';
import { stateDetails } from '../../testing/genui/fixtures';
import { onEdge, orthogonal } from '../../testing/genui/geometry';
import type { StateSpec } from '../types';

describe('stateLayout', () => {
  const layout = stateLayout(stateDetails.spec as StateSpec)!;
  const st = (id: string) => layout.nodes.find((n) => n.id === id)!;

  it('ranks the initial state first and the final one last, round ones small', () => {
    expect(st('start').y).toBeLessThan(st('closed').y);
    expect(st('closed').y).toBeLessThan(st('end').y);
    expect(st('start')).toMatchObject({ shape: 'circle', w: 22, h: 22, label: '' });
    expect(st('end')).toMatchObject({ shape: 'final' });
  });

  it('highlights the current state and labels transitions "event [guard] / action"', () => {
    expect(st('closed').strong).toBe(true);
    expect(st('open').strong).toBe(false);
    expect(layout.edges.map((e) => e.label)).toContain('pull [free] / lock');
  });

  it('bows a pair of opposite transitions apart and loops a self transition', () => {
    const there = layout.edges.find((e) => e.from === 'closed' && e.to === 'open')!;
    const back = layout.edges.find((e) => e.from === 'open' && e.to === 'closed')!;
    expect(there.d).toContain('Q');
    expect(back.d).toContain('Q');
    const loop = layout.edges.find((e) => e.from === 'open' && e.to === 'open')!;
    expect(loop.d).toMatch(/c 26,-18 26,34 0,16/);
    expect(loop.label).toBe('wait');
  });
});

describe('stateCanvas', () => {
  const m = parseMachine(stateDetails.spec);
  const laid = stateCanvas(m);

  it('draws normal states in 200 × 64 slots and pseudo-states small in theirs', () => {
    expect(laid.shapes.get('closed')).toMatchObject({ w: 200, h: 64 });
    expect(laid.shapes.get('start')).toMatchObject({ w: 22, h: 22 });
    expect(laid.shapes.get('end')).toMatchObject({ w: 26, h: 26 });
  });

  it('routes transitions square between the shapes and keeps their labels off the states', () => {
    m.transitions.forEach((tr, i) => {
      const r = laid.edges[i];
      expect(orthogonal(r.points)).toBe(true);
      expect(onEdge(r.points[0], laid.shapes.get(tr.from)!)).toBe(true);
      expect(onEdge(r.points[r.points.length - 1], laid.shapes.get(tr.to)!)).toBe(true);
      const text = transitionText(tr);
      const p = laid.labels[i];
      if (!text || !p) return;
      const s = labelSize(text);
      for (const shape of laid.shapes.values()) expect(intersects({ x: p.x - s.w / 2, y: p.y - s.h / 2, w: s.w, h: s.h }, shape)).toBe(false);
    });
  });
});
