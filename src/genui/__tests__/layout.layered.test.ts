import { layered, type LayoutNode } from '../layout/layered';
import { overlaps } from '../testing/geometry';

const box = (id: string, w = 100, h = 40): LayoutNode => ({ id, w, h, x: 0, y: 0 });

describe('layered', () => {
  it('ranks a chain top to bottom, 64 px apart, centred across', () => {
    const nodes = [box('a'), box('b'), box('c')];
    const out = layered(nodes, [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }], 'TB');
    expect(nodes.map((n) => n.y)).toEqual([20, 124, 228]);
    expect(nodes.every((n) => n.x === 50)).toBe(true);
    expect(out).toMatchObject({ width: 100, height: 248 });
  });

  it('lays a chain out left to right with LR', () => {
    const nodes = [box('a'), box('b')];
    layered(nodes, [{ from: 'a', to: 'b' }], 'LR');
    expect(nodes[0].x).toBeLessThan(nodes[1].x);
    expect(nodes[0].y).toBe(nodes[1].y);
  });

  it('puts siblings in one rank without overlap, ordered by their parents', () => {
    const nodes = [box('r1'), box('r2'), box('y'), box('x')];
    layered(nodes, [{ from: 'r1', to: 'x' }, { from: 'r2', to: 'y' }], 'TB');
    const [r1, r2, y, x] = nodes;
    expect(r1.y).toBe(r2.y);
    expect(x.y).toBe(y.y);
    expect(overlaps(r1, r2)).toBe(false);
    expect(overlaps(x, y)).toBe(false);
    // x hangs from r1 (first), so it comes first in its rank.
    expect(x.x).toBeLessThan(y.x);
  });

  it('breaks a cycle at its back edge and still ranks every node', () => {
    const nodes = [box('a'), box('b'), box('c')];
    const out = layered(nodes, [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a' }], 'TB');
    expect(out.back.has('c\na')).toBe(true);
    expect(nodes[0].y).toBeLessThan(nodes[1].y);
    expect(nodes[1].y).toBeLessThan(nodes[2].y);
  });

  it('ignores self edges and edges to unknown nodes', () => {
    const nodes = [box('a')];
    expect(() => layered(nodes, [{ from: 'a', to: 'a' }, { from: 'a', to: 'zz' }], 'TB')).not.toThrow();
    expect(nodes[0].y).toBe(20);
  });
});
