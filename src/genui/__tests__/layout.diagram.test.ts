import { colors } from '../../theme';
import { CARD_H, CARD_W, diagramCanvas, diagramLayout, FIT_MARGIN } from '../layout/diagram';
import { intersects, labelSize } from '../layout/graph';
import { parseDiagram } from '../model/diagram';
import { diagramDetails } from '../testing/fixtures';
import { inside, onEdge, orthogonal, overlaps } from '../testing/geometry';
import type { DiagramSpec } from '../types';

describe('diagramLayout', () => {
  const layout = diagramLayout(diagramDetails.spec as DiagramSpec)!;
  const node = (id: string) => layout.nodes.find((n) => n.id === id)!;

  it('ranks the nodes along the edges, with room above for the group labels', () => {
    expect(node('web').y).toBeLessThan(node('api').y);
    expect(node('api').y).toBeLessThan(node('db').y);
    expect(node('db').y).toBe(node('cache').y);
    expect(overlaps(node('db'), node('cache'))).toBe(false);
    expect(node('web').y - node('web').h / 2).toBe(14);
  });

  it('draws each kind in its shape and tint, the color field winning', () => {
    expect(node('web')).toMatchObject({ shape: 'pill', tint: '#A9C7EE', icon: 'globe' });
    expect(node('api')).toMatchObject({ shape: 'box', tint: '#A9C7EE', sub: 'Rust' });
    expect(node('db')).toMatchObject({ shape: 'db', tint: colors.teal });
    expect(node('cache')).toMatchObject({ tint: colors.purple, icon: 'no-such-icon' });
  });

  it('boxes a group around its members', () => {
    const [group] = layout.groups;
    expect(group.label).toBe('Data');
    for (const n of [node('db'), node('cache')]) {
      expect(group.x).toBeLessThan(n.x - n.w / 2);
      expect(group.x + group.w).toBeGreaterThan(n.x + n.w / 2);
      expect(group.y).toBeLessThan(n.y - n.h / 2);
      expect(group.y + group.h).toBeGreaterThan(n.y + n.h / 2);
    }
  });

  it('starts an edge on its source box and ends it on its target box', () => {
    const edge = layout.edges.find((e) => e.from === 'web')!;
    expect(edge.start.y).toBeCloseTo(node('web').y + node('web').h / 2);
    expect(edge.end.y).toBeCloseTo(node('api').y - node('api').h / 2);
    expect(edge.label).toBe('HTTPS');
    expect(layout.edges.find((e) => e.to === 'cache')!.style).toBe('async');
  });

  it('is null for an empty diagram', () => {
    expect(diagramLayout({ nodes: [] })).toBeNull();
  });
});

/** A busy diagram: many labelled edges between few nodes, both directions. */
const busy = parseDiagram({
  direction: 'LR',
  groups: [{ id: 'core', label: 'Core' }],
  nodes: ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, label: id.toUpperCase(), group: i > 2 ? 'core' : undefined })),
  edges: [
    { from: 'a', to: 'b', label: 'reads the configuration' },
    { from: 'a', to: 'c', label: 'writes events' },
    { from: 'a', to: 'd', label: 'calls' },
    { from: 'b', to: 'e', label: 'publishes to the queue' },
    { from: 'c', to: 'e', label: 'subscribes' },
    { from: 'd', to: 'e', label: 'syncs every night' },
    { from: 'e', to: 'a', label: 'reports back' },
  ],
});

describe('diagramCanvas', () => {
  for (const [name, d] of [
    ['the fixture', parseDiagram(diagramDetails.spec)],
    ['a busy diagram', busy],
  ] as const) {
    it(`${name}: cards of 208 × 88 that overlap nothing`, () => {
      const laid = diagramCanvas(d);
      const cards = [...laid.nodes.values()];
      for (const c of cards) expect([c.w, c.h]).toEqual([CARD_W, CARD_H]);
      for (const a of cards) for (const b of cards) if (a !== b) expect(intersects(a, b)).toBe(false);
    });

    it(`${name}: edges run square from the source card to the target card`, () => {
      const laid = diagramCanvas(d);
      d.edges.forEach((e, i) => {
        const r = laid.edges[i];
        expect(orthogonal(r.points)).toBe(true);
        expect(onEdge(r.points[0], laid.nodes.get(e.from)!)).toBe(true);
        expect(onEdge(r.points[r.points.length - 1], laid.nodes.get(e.to)!)).toBe(true);
        if (r.points.length > 2) expect(r.d).toContain('Q');
        expect(r.chevron.split(' ')).toHaveLength(3);
      });
    });

    it(`${name}: labels cover no card and no other label`, () => {
      const laid = diagramCanvas(d);
      const boxes = d.edges.flatMap((e, i) => {
        const p = laid.labels[i];
        if (!e.label || !p) return [];
        const s = labelSize(e.label, e.style !== 'sync');
        return [{ x: p.x - s.w / 2, y: p.y - s.h / 2, w: s.w, h: s.h }];
      });
      expect(boxes).toHaveLength(d.edges.filter((e) => e.label).length);
      for (const box of boxes) for (const card of laid.nodes.values()) expect(intersects(box, card)).toBe(false);
      for (const a of boxes) for (const b of boxes) if (a !== b) expect(intersects(a, b)).toBe(false);
    });

    it(`${name}: the fit area holds everything with its margin`, () => {
      const laid = diagramCanvas(d);
      for (const a of [...laid.nodes.values(), ...laid.groups.values()]) expect(inside(a, laid.bounds)).toBe(true);
      const left = Math.min(...[...laid.nodes.values(), ...laid.groups.values()].map((a) => a.x));
      expect(left - laid.bounds.x).toBeGreaterThanOrEqual(FIT_MARGIN);
    });
  }

  it('lays out left to right by default (the desktop’s), top to bottom when asked', () => {
    const lr = diagramCanvas(parseDiagram({ nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] }));
    expect(lr.nodes.get('b')!.x).toBeGreaterThan(lr.nodes.get('a')!.x + CARD_W);
    const tb = diagramCanvas(parseDiagram({ direction: 'TB', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] }));
    expect(tb.nodes.get('b')!.y).toBeGreaterThan(tb.nodes.get('a')!.y + CARD_H);
  });

  it('keeps a pinned node where the user put it; its group box follows it', () => {
    const d = parseDiagram({ ...diagramDetails.spec, nodes: diagramDetails.spec.nodes.map((n) => (n.id === 'db' ? { ...n, x: 1000, y: 600 } : n)) });
    const laid = diagramCanvas(d);
    expect(laid.nodes.get('db')).toEqual({ x: 1000, y: 600, w: CARD_W, h: CARD_H });
    expect(inside(laid.nodes.get('db')!, laid.groups.get('data')!)).toBe(true);
  });
});
