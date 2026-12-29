import { KINDS, parseSurface } from '../types';
import { ALL_DETAILS, diagramDetails, tableDetails } from '../../testing/genui/fixtures';

describe('parseSurface', () => {
  it.each(ALL_DETAILS.map((d) => [d.kind, d] as const))('reads a valid %s spec', (kind, details) => {
    const result = parseSurface(details);
    expect(result).toEqual({
      ok: true,
      surface: { id: details.id, version: details.version, kind, title: details.title, spec: details.spec, closed: false },
    });
  });

  it('covers the 12 kinds', () => {
    expect([...KINDS].sort()).toEqual(ALL_DETAILS.map((d) => d.kind).sort());
    expect(KINDS).toHaveLength(12);
  });

  it('reads a tool result that wraps its details', () => {
    const result = parseSurface({ content: [], details: tableDetails });
    expect(result.ok && result.surface.kind).toBe('table');
  });

  it('defaults the kind to diagram, the title to empty and the version to 0', () => {
    const result = parseSurface({ id: 'x', spec: { nodes: [] } });
    expect(result).toEqual({ ok: true, surface: { id: 'x', version: 0, kind: 'diagram', title: '', spec: { nodes: [] }, closed: false } });
  });

  it('reads a closed surface without a spec', () => {
    const result = parseSurface({ id: 'arch', version: 3, kind: 'diagram', title: 'A', spec: null, closed: true });
    expect(result).toEqual({ ok: true, surface: { id: 'arch', version: 3, kind: 'diagram', title: 'A', spec: {}, closed: true } });
  });

  it.each([
    [null, 'The surface is not an object.'],
    ['text', 'The surface is not an object.'],
    [[1, 2], 'The surface is not an object.'],
    [{ kind: 'table', spec: {} }, 'The surface has no id.'],
    [{ id: '', kind: 'table', spec: {} }, 'The surface has no id.'],
    [{ id: 'x', kind: 'piano', spec: {} }, 'Unknown surface kind "piano".'],
    [{ id: 'x', kind: 'table', spec: 'nope' }, 'The table spec is not an object.'],
    [{ id: 'x', kind: 'table', spec: {} }, 'The table spec needs a "columns" list.'],
    [{ id: 'x', kind: 'table', spec: { columns: [], rows: 3 } }, 'The table spec\'s "rows" is not a list.'],
    [{ id: 'x', kind: 'diagram', spec: { nodes: {} } }, 'The diagram spec needs a "nodes" list.'],
    [{ id: 'x', kind: 'diagram', spec: { nodes: [], edges: 'a' } }, 'The diagram spec\'s "edges" is not a list.'],
    [{ id: 'x', kind: 'html', spec: { html: 3 } }, 'The html spec needs an "html" text.'],
    [{ id: 'x', kind: 'chart', spec: { type: 'radar', series: [] } }, 'The chart type "radar" is not one of bar, line, area, pie, donut, scatter.'],
    [{ id: 'x', kind: 'review', spec: { files: null } }, 'The review spec needs a "files" list.'],
  ])('rejects %j with a readable error', (raw, error) => {
    expect(parseSurface(raw)).toEqual({ ok: false, error });
  });

  it('never throws, even on hostile input', () => {
    const hostile = {
      get id() {
        throw new Error('boom');
      },
    };
    expect(parseSurface(hostile)).toEqual({ ok: false, error: 'The surface could not be read: boom' });
  });

  it('leaves the input untouched', () => {
    const copy = JSON.parse(JSON.stringify(diagramDetails));
    parseSurface(diagramDetails);
    expect(diagramDetails).toEqual(copy);
  });
});
