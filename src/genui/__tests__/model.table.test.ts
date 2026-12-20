import { fillColumns } from '../model/table';

describe('fillColumns', () => {
  it('spreads the spare width over the text columns only', () => {
    expect(fillColumns([100, 96, 120], ['text', 'number', 'text'], 516)).toEqual([200, 96, 220]);
  });

  it('every column shares it when none is text', () => {
    expect(fillColumns([96, 112], ['number', 'date'], 308)).toEqual([146, 162]);
  });

  it('narrower than the columns: their own widths (the table scrolls)', () => {
    expect(fillColumns([100, 96], ['text', 'number'], 150)).toEqual([100, 96]);
    expect(fillColumns([100, 96], ['text', 'number'], 0)).toEqual([100, 96]);
  });
});
