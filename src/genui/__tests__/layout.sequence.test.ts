import { sequenceLayout } from '../layout/sequence';
import { sequenceDetails } from '../../testing/genui/fixtures';
import type { SequenceSpec } from '../types';

describe('sequenceLayout', () => {
  const layout = sequenceLayout(sequenceDetails.spec as SequenceSpec)!;

  it('puts the lanes in participant order, one column width apart', () => {
    expect(layout.cols.map((c) => c.id)).toEqual(['user', 'app', 'auth']);
    expect(layout.cols[1].x - layout.cols[0].x).toBe(layout.colW);
    expect(layout.cols[2].x - layout.cols[1].x).toBe(layout.colW);
    expect(layout.width).toBe(3 * layout.colW);
  });

  it('stacks the messages in time order, one row each, between their lanes', () => {
    const ys = layout.messages.map((m) => m.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(ys[1] - ys[0]).toBe(46);
    const [m1, m2, m3, m4] = layout.messages;
    expect([m1.x1, m1.x2]).toEqual([layout.cols[0].x, layout.cols[1].x]);
    expect(m2.kind).toBe('async');
    expect(m3.kind).toBe('return');
    expect(m4.self).toBe(true);
  });

  it('frames a fragment around its messages with its else line between them', () => {
    const [frag] = layout.fragments;
    const [, m2, m3] = layout.messages;
    expect(frag.label).toBe('alt valid');
    expect(frag.y).toBeLessThan(m2.y);
    expect(frag.y + frag.h).toBeGreaterThan(m3.y);
    expect(frag.elses[0].y).toBeGreaterThan(m2.y);
    expect(frag.elses[0].y).toBeLessThan(m3.y);
    expect(frag.elses[0].label).toBe('else invalid');
  });

  it('takes participants the messages name when the spec lists none', () => {
    const implicit = sequenceLayout({ messages: [{ from: 'b', to: 'a', label: 'x' }] })!;
    expect(implicit.cols.map((c) => c.id)).toEqual(['b', 'a']);
    expect(sequenceLayout({ messages: [] })).toBeNull();
  });
});
