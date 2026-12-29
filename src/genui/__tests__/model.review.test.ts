import { hunkLine, reviewEvent, workOf } from '../model/review';
import { reviewDetails } from '../../testing/genui/fixtures';
import { parseSurface, type SurfaceOf } from '../types';

describe('hunkLine: the desktop’s line kinds', () => {
  it.each(['add', 'added', '+', 'insert', 'ins', ' ADDED '])('%j is an added line', (kind) => {
    expect(hunkLine({ kind, text: 'x' })).toEqual({ kind: 'add', text: 'x' });
  });

  it.each(['del', 'delete', 'deleted', 'remove', 'removed', '-', 'Removed'])('%j is a removed line', (kind) => {
    expect(hunkLine({ kind, text: 'x' })).toEqual({ kind: 'del', text: 'x' });
  });

  it.each(['context', 'ctx', ' ', '', 'same', 'unchanged'])('%j is a context line', (kind) => {
    expect(hunkLine({ kind, text: 'x' })).toEqual({ kind: 'ctx', text: 'x' });
  });

  it('reads `type` when `kind` is missing', () => {
    expect(hunkLine({ type: 'added', text: 'x' })).toEqual({ kind: 'add', text: 'x' });
  });

  it('keeps the prefixed string form (preserved)', () => {
    expect(['+a', '-b', ' c'].map(hunkLine)).toEqual([
      { kind: 'add', text: 'a' },
      { kind: 'del', text: 'b' },
      { kind: 'ctx', text: 'c' },
    ]);
  });
});

describe('reviewEvent summary', () => {
  it('a decision and a comment together: the desktop’s one sentence', () => {
    const parsed = parseSurface(reviewDetails);
    if (!parsed.ok) throw new Error(parsed.error);
    const surface = parsed.surface as SurfaceOf<'review'>;
    const work = workOf(surface.spec);
    work.h3 = { decision: 'rejected', comment: 'Keep this line' };
    expect(reviewEvent(surface, work).summary).toEqual(['rejected hunk 3 of src/lib.rs, commenting “Keep this line”']);
  });
});
