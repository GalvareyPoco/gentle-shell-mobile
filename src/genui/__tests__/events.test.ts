import { runEvent, skipEvent, stopEvent, toggleEvent } from '../model/checklist';
import { eventPrompt } from '../events';
import { submitEvent } from '../model/form';
import { moveEvent } from '../model/kanban';
import { decisionsEvent } from '../model/review';
import { selectEvent } from '../model/table';
import type { SpecOf, SurfaceKind, SurfaceOf } from '../types';

function snap<K extends SurfaceKind>(kind: K, id: string, version: number, spec: unknown): SurfaceOf<K> {
  return { id, version, kind, title: '', spec: spec as SpecOf[K], closed: false };
}

// Each expected text is the extension command the desktop's surface sends.
describe('eventPrompt', () => {
  it('form submit', () => {
    const s = snap('form', 'f', 1, { fields: [{ id: 'n', label: 'Name', required: true }] });
    expect(eventPrompt(submitEvent(s, { n: 'Ana' }))).toBe(
      '/gentle-ui:event {"id":"f","version":1,"changes":[{"op":"submit","values":{"n":"Ana"}}],"summary":["submitted the form (Name: Ana)"],' +
        '"spec":{"fields":[{"id":"n","label":"Name","required":true}],"values":{"n":"Ana"},"submitted":true}}',
    );
  });

  it('checklist toggle', () => {
    const s = snap('checklist', 'c', 2, { items: [{ id: 'a', label: 'A' }] });
    expect(eventPrompt(toggleEvent(s, 'a', true))).toBe(
      '/gentle-ui:event {"id":"c","version":2,"changes":[{"op":"toggle","item":"a","done":true}],"summary":["checked “A”"],' +
        '"spec":{"items":[{"id":"a","label":"A","done":true,"status":"done"}]}}',
    );
  });

  it('words a form’s answers as core genui/form.rs `describe` (577-582) and `Field::display` (340-351): option labels, yes/no, numbers without ".0", lists, "—" for none', () => {
    const s = snap('form', 'f', 1, {
      fields: [
        { id: 'db', type: 'select', label: 'Database', options: ['postgres', { value: 'sqlite', label: 'SQLite' }] },
        { id: 'ci', type: 'checkbox', label: 'CI' },
        { id: 'n', type: 'number', label: 'Workers' },
        { id: 'f', type: 'multiselect', label: 'Features', options: [{ value: 'a', label: 'Auth' }, 'billing'] },
        { id: 'x', type: 'text', label: 'Notes' },
      ],
    });
    expect(submitEvent(s, { db: 'sqlite', ci: true, n: 2.5, f: ['a', 'billing'] }).summary).toEqual(['submitted the form (Database: SQLite; CI: yes; Workers: 2.5; Features: Auth, billing; Notes: —)']);
  });

  it('checklist uncheck and a long label cut at 60 (checklist.rs `describe` 718-727)', () => {
    const long = 'x'.repeat(70);
    const s = snap('checklist', 'c', 1, { items: [{ id: 'a', label: long, done: true }] });
    expect(toggleEvent(s, 'a', false).summary).toEqual([`unchecked “${'x'.repeat(59)}…”`]);
  });

  it('checklist run next', () => {
    const s = snap('checklist', 'p', 3, { run: true, items: [{ id: 'a', label: 'A', done: true }, { id: 'b', label: 'B' }] });
    expect(eventPrompt(runEvent(s, 'step'))).toBe(
      '/gentle-ui:event {"id":"p","version":3,"changes":[{"op":"run","mode":"step","item":"b"}],' +
        '"summary":["asked the agent to do step 2 “B” next"],' +
        '"spec":{"run":"step","items":[{"id":"a","label":"A","done":true},{"id":"b","label":"B","status":"running"}]}}',
    );
  });

  it('kanban move', () => {
    const s = snap('kanban', 'k', 5, {
      columns: [{ id: 't', label: 'To do' }, { id: 'd', label: 'Done' }],
      cards: [{ id: '1', title: 'One', column: 't' }, { id: '2', title: 'Two', column: 'd' }],
    });
    expect(eventPrompt(moveEvent(s, '1', 'd'))).toBe(
      '/gentle-ui:event {"id":"k","version":5,"changes":[{"op":"order","column":"d","cards":["2","1"]}],' +
        '"summary":["moved “One” from To do to Done"],' +
        '"spec":{"columns":[{"id":"t","label":"To do"},{"id":"d","label":"Done"}],' +
        '"cards":[{"id":"2","title":"Two","column":"d"},{"id":"1","title":"One","column":"d"}]}}',
    );
  });

  it('table select', () => {
    const s = snap('table', 't', 1, { columns: [{ key: 'name' }], rows: [{ id: 'r1', cells: { name: 'Alpha' } }, { id: 'r2', cells: { name: 'Beta' } }] });
    expect(eventPrompt(selectEvent(s, ['r1', 'r2']))).toBe(
      '/gentle-ui:event {"id":"t","version":1,"changes":[{"op":"select","rows":["r1","r2"]}],"summary":["selected 2 rows: Alpha and Beta"],' +
        '"spec":{"columns":[{"key":"name"}],"rows":[{"id":"r1","cells":{"name":"Alpha"}},{"id":"r2","cells":{"name":"Beta"}}],"selection":["r1","r2"]}}',
    );
  });

  it('review decisions', () => {
    const s = snap('review', 'r', 2, { files: [{ path: 'a.ts', hunks: [{ id: 'h1', lines: ['+x'] }, { id: 'h2', lines: ['-y'] }] }] });
    expect(eventPrompt(decisionsEvent(s, { h1: 'accepted', h2: 'rejected' }))).toBe(
      '/gentle-ui:event {"id":"r","version":2,"changes":[{"op":"decide","hunk":"h1","decision":"accepted"},{"op":"decide","hunk":"h2","decision":"rejected"}],' +
        '"summary":["accepted hunk 1 of a.ts","rejected hunk 2 of a.ts"],' +
        '"spec":{"files":[{"path":"a.ts","hunks":[{"id":"h1","lines":["+x"],"decision":"accepted"},{"id":"h2","lines":["-y"],"decision":"rejected"}]}]}}',
    );
  });
});

describe('event builders', () => {
  it('carry the surface kind and never touch the spec they read', () => {
    const spec = { items: [{ id: 'a', label: 'A' }] };
    const s = snap('checklist', 'c', 2, spec);
    const event = toggleEvent(s, 'a', true);
    expect(event.kind).toBe('checklist');
    expect(spec).toEqual({ items: [{ id: 'a', label: 'A' }] });
  });

  it('checklist skip, unskip and stop use the desktop ops and words', () => {
    const s = snap('checklist', 'p', 1, { run: 'all', items: [{ id: 'a', label: 'A', status: 'running' }, { id: 'b', label: 'B', status: 'skipped' }] });
    const skip = skipEvent(s, 'a', true);
    expect([skip.changes, skip.summary]).toEqual([[{ op: 'status', item: 'a', status: 'skipped' }], ['skipped “A”']]);
    const back = skipEvent(s, 'b', false);
    expect([back.changes, back.summary]).toEqual([[{ op: 'status', item: 'b', status: 'pending' }], ['set “B” back to pending']]);
    expect((back.spec as { items: object[] }).items[1]).toEqual({ id: 'b', label: 'B', done: false });
    const stop = stopEvent(s);
    expect([stop.changes, stop.summary, (stop.spec as { run: string }).run]).toEqual([[{ op: 'stop' }], ['stopped the plan'], 'idle']);
  });

  it('run all names the step it runs from', () => {
    const s = snap('checklist', 'p', 1, { run: true, items: [{ id: 'a', label: 'A' }] });
    expect(runEvent(s, 'all').summary).toEqual(['ran the plan from step 1 “A”']);
  });

  it('a cleared selection and an unchanged review decision', () => {
    const t = snap('table', 't', 1, { columns: ['name'], rows: [{ id: 'r1', cells: { name: 'A' } }] });
    expect(selectEvent(t, []).summary).toEqual(['cleared the selection']);
    const r = snap('review', 'r', 1, { files: [{ path: 'a', hunks: [{ id: 'h1', lines: ['+x'], decision: 'accepted' }] }] });
    expect(decisionsEvent(r, { h1: 'accepted' }).changes).toEqual([]);
  });
});
