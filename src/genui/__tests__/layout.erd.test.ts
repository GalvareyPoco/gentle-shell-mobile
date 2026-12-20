import { colors } from '../../theme';
import { COLUMN_ROW, columnY, erdCanvas, erdLayout, TABLE_HEADER, TABLE_W, tableHeight } from '../layout/erd';
import { parseErd } from '../model/erd';
import { erdDetails } from '../testing/fixtures';
import { orthogonal } from '../testing/geometry';
import type { ErdSpec } from '../types';

describe('erdLayout', () => {
  const layout = erdLayout(erdDetails.spec as ErdSpec)!;
  const table = (id: string) => layout.tables.find((t) => t.id === id)!;

  it('draws every foreign key and every listed relation once', () => {
    expect(layout.relations.map((r) => [`${r.from.table}.${r.from.column}`, `${r.to.table}.${r.to.column}`, r.cardinality])).toEqual([
      ['posts.id', 'tags.id', 'n-n'],
      ['posts.author_id', 'users.id', 'n-1'],
    ]);
  });

  it('ranks the "one" side of a relation first, left to right, without overlap', () => {
    expect(table('users').x + table('users').w).toBeLessThan(table('posts').x);
    expect(table('posts').x + table('posts').w).toBeLessThan(table('tags').x);
    const boxes = layout.tables;
    for (const a of boxes)
      for (const b of boxes)
        if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  });

  it('sizes a table to its rows and routes a relation square from row to row', () => {
    const posts = table('posts');
    expect(posts.h).toBe(posts.columns.length * 22 + 30);
    // Gold is the theme's champagne.
    expect(posts.tint).toBe(colors.champagne);
    const fk = layout.relations[1];
    const first = fk.points[0];
    const last = fk.points[fk.points.length - 1];
    expect(first.x).toBe(posts.x);
    expect(first.y).toBe(posts.columns.find((c) => c.name === 'author_id')!.y);
    expect(last.x).toBe(table('users').x + table('users').w);
    expect(last.y).toBe(table('users').columns.find((c) => c.name === 'id')!.y);
    for (let i = 1; i < fk.points.length; i++) {
      const [a, b] = [fk.points[i - 1], fk.points[i]];
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
  });

  it('reads plain column names', () => {
    expect(table('tags').columns.map((c) => c.name)).toEqual(['id', 'name']);
    expect(erdLayout({ tables: [] })).toBeNull();
  });
});

describe('erdCanvas', () => {
  const e = parseErd(erdDetails.spec);
  const laid = erdCanvas(e);

  it('sizes tables as the desktop (236 wide, a 38 header, 26 per column) and ranks the "one" side first', () => {
    const posts = laid.tables.get('posts')!;
    expect(posts).toMatchObject({ w: TABLE_W, h: tableHeight(3) });
    expect(tableHeight(3)).toBe(TABLE_HEADER + 3 * COLUMN_ROW + 8);
    expect(laid.tables.get('users')!.x).toBeLessThan(posts.x);
  });

  it('routes each relation square from its column’s row to the other’s', () => {
    e.relations.forEach((r, i) => {
      const g = laid.relations[i];
      expect(orthogonal(g.points)).toBe(true);
      const row = (end: { table: string; column: string }) => {
        const t = e.tables.find((x) => x.id === end.table)!;
        return columnY(laid.tables.get(end.table)!, t.columns.findIndex((c) => c.name === end.column));
      };
      expect(g.points[0].y).toBe(row(r.from));
      expect(g.points[g.points.length - 1].y).toBe(row(r.to));
    });
  });
});
