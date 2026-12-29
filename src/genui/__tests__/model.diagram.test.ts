import { diagramKind, freshId, parseDiagram, summarize } from '../model/diagram';
import { diagramDetails } from '../../testing/genui/fixtures';

const diagram = diagramKind();

describe('the diagram model', () => {
  const base = parseDiagram(diagramDetails.spec);

  it('reads the spec leniently: generated edge ids, the desktop’s defaults', () => {
    expect(base.edges.map((e) => e.id)).toEqual(['web->api', 'api->db', 'api->cache']);
    expect(base.direction).toBe('TB');
    expect(parseDiagram({ nodes: [{ id: 'a' }, { id: 'a' }, {}], edges: [{ from: 'a', to: 'zz' }] })).toEqual({
      nodes: [{ id: 'a', label: 'a', kind: 'service' }],
      edges: [],
      groups: [],
      direction: 'LR',
    });
  });

  it('diffs in the desktop’s order: remove_edge, remove_node, remove_group, add_group, …, move, add_edge, update_edge', () => {
    let d = base;
    const apply = (c: Parameters<typeof diagram.apply>[1]) => {
      const r = diagram.apply(d, c);
      if (typeof r === 'string') throw new Error(r);
      d = r;
    };
    apply({ op: 'update_edge', edge: 'web->api', label: 'TLS' });
    apply({ op: 'add_edge', edge: { id: 'web->db', from: 'web', to: 'db', style: 'async' } });
    apply({ op: 'move', node: 'web', x: 40, y: 20 });
    apply({ op: 'update_node', node: 'api', patch: { status: 'risk' } });
    apply({ op: 'add_group', group: { id: 'edge', label: 'Edge' } });
    apply({ op: 'remove_group', group: 'data' });
    apply({ op: 'remove_edge', edge: 'api->cache' });
    const { changes, summary } = summarize(diagram, base, d);
    expect(changes.map((c) => c.op)).toEqual(['remove_edge', 'remove_group', 'add_group', 'update_node', 'move', 'add_edge', 'update_edge']);
    expect(summary).toEqual([
      'disconnected API → Redis',
      'removed the group Data (its 2 nodes are now ungrouped)',
      'created the group Edge',
      "set API's status to risk",
      'moved Web',
      'connected Web → Postgres',
      'relabeled Web → API to “TLS”',
    ]);
    expect(changes[3]).toEqual({ op: 'update_node', node: 'api', status: 'risk' });
  });

  it('refuses an edit the desktop refuses, leaving the spec as it was', () => {
    expect(diagram.apply(base, { op: 'add_edge', edge: { id: 'x', from: 'web', to: 'nope', style: 'sync' } })).toBe('edge "x": node "nope" does not exist');
    expect(diagram.apply(base, { op: 'add_node', node: { id: 'api', label: 'API', kind: 'service' } })).toBe('node "api" already exists');
    expect(diagram.apply(base, { op: 'update_node', node: 'api', patch: { group: 'nope' } })).toBe('node "api": group "nope" is not in groups');
  });

  it('makes fresh ids as the desktop does', () => {
    expect(freshId('New node', 'node', () => false)).toBe('new-node');
    expect(freshId('New node', 'node', (id) => id === 'new-node')).toBe('new-node-2');
    expect(freshId('!!', 'group', () => false)).toBe('group');
  });
});
