import { summarize } from '../model/diagram';
import { erdKind, parseErd } from '../model/erd';
import { erdDetails } from '../../testing/genui/fixtures';

describe('the data model', () => {
  const base = parseErd(erdDetails.spec);

  it('adds a relation for every foreign key no relation covers', () => {
    expect(base.relations.map((r) => [r.id, r.cardinality])).toEqual([
      ['posts.id->tags.id', 'n-n'],
      ['posts.author_id->users.id', 'n-1'],
    ]);
  });

  it('renaming a column follows into relations and foreign keys; the diff reads it as a rename', () => {
    const r = erdKind.apply(base, { op: 'update_column', table: 'users', column: 'id', patch: { name: 'uid' } });
    if (typeof r === 'string') throw new Error(r);
    expect(r.tables[1].columns[1].fk).toEqual({ table: 'users', column: 'uid' });
    expect(r.relations[1].to).toEqual({ table: 'users', column: 'uid' });
    expect(summarize(erdKind, base, r)).toEqual({
      changes: [{ op: 'update_column', table: 'users', column: 'id', name: 'uid' }],
      summary: ['renamed column users.id to uid'],
    });
  });

  it('removing a relation drops the foreign key it stood for', () => {
    const r = erdKind.apply(base, { op: 'remove_relation', relation: 'posts.author_id->users.id' });
    if (typeof r === 'string') throw new Error(r);
    expect(r.tables[1].columns[1].fk).toBeUndefined();
    expect(summarize(erdKind, base, r).changes).toEqual([{ op: 'remove_relation', relation: 'posts.author_id->users.id' }]);
  });
});
