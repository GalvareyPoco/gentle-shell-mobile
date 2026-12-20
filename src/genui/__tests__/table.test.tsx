import { fireEvent, render, screen } from '@testing-library/react-native';

import { colors } from '../../theme';
import { Surface } from '../Surface';
import { tableDetails } from '../testing/fixtures';
import { clone, flatStyle, lastEvent, onlyPrompt } from '../testing/surface';

const names = () => screen.getAllByText(/^(Alpha|Beta|Gamma)$/).map((n) => n.props.children);

describe('table sorting and status', () => {
  it('keeps the spec order; a header cycles ascending, descending, then back to the agent’s order; another header sorts by it', async () => {
    await render(<Surface surface={tableDetails} />);
    expect(names()).toEqual(['Beta', 'Alpha', 'Gamma']);
    await fireEvent.press(screen.getByLabelText('Sort by Cost'));
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    await fireEvent.press(screen.getByLabelText('Sort by Cost'));
    expect(names()).toEqual(['Gamma', 'Beta', 'Alpha']);
    await fireEvent.press(screen.getByLabelText('Sort by Name'));
    expect(names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    await fireEvent.press(screen.getByLabelText('Sort by Name'));
    await fireEvent.press(screen.getByLabelText('Sort by Name'));
    expect(names()).toEqual(['Beta', 'Alpha', 'Gamma']);
  });

  it("starts sorted by the spec's sort and shows status cells as chips", async () => {
    const details = clone(tableDetails);
    Object.assign(details.spec, { sort: { column: 'cost', direction: 'desc' } });
    await render(<Surface surface={details} />);
    expect(names()).toEqual(['Gamma', 'Beta', 'Alpha']);
    expect(screen.getByLabelText('Status: failed')).toBeTruthy();
  });

  it('tints status chips by the desktop’s tones', async () => {
    await render(<Surface surface={tableDetails} />);
    expect(flatStyle(screen.getByText('running')).color).toBe(colors.info);
    expect(flatStyle(screen.getByText('done')).color).toBe(colors.success);
    expect(flatStyle(screen.getByText('failed')).color).toBe(colors.error);
  });
});

describe('table selection', () => {
  it('sends the selected rows, in table order', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={tableDetails} onEvent={onEvent} />);
    expect(screen.queryByText('Send selection')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Select Gamma'));
    await fireEvent.press(screen.getByLabelText('Select Alpha'));
    await fireEvent.press(screen.getByText('Send selection'));
    expect(onlyPrompt(onEvent)).toMatchObject({
      id: 'options',
      version: 3,
      changes: [{ op: 'select', rows: ['a', 'c'] }],
      summary: ['selected 2 rows: Alpha and Gamma'],
    });
    expect(lastEvent(onEvent).kind).toBe('table');
  });

  it('offers no selection when the spec turns it off or nobody listens', async () => {
    const details = clone(tableDetails);
    details.spec.selectable = false;
    await render(<Surface surface={details} onEvent={jest.fn()} />);
    expect(screen.queryByLabelText('Select Alpha')).toBeNull();
    await render(<Surface surface={tableDetails} />);
    expect(screen.queryByLabelText('Select Alpha')).toBeNull();
  });

  it('selects a row by tapping the row itself, and a second tap clears it', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={tableDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('genui-row-c'));
    expect(screen.getByTestId('genui-row-c').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('genui-row-b'));
    await fireEvent.press(screen.getByTestId('genui-row-b'));
    expect(screen.getByTestId('genui-row-b').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByText('Send selection'));
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'select', rows: ['c'] }]);
    expect(prompt.summary).toEqual(['selected 1 row: Gamma']);
    expect(prompt.spec.selection).toEqual(['c']);
  });

  it('selects every shown row with the header box', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={tableDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('genui-table-all'));
    expect(screen.getByTestId('genui-table-all').props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByText('Send selection'));
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'select', rows: ['b', 'a', 'c'] }]);
  });

  it('filters the rows, counts them, and the header box takes only the shown ones', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={tableDetails} onEvent={onEvent} />);
    // "3 rows" / "1 of 3 rows" (genui.table.rows, genui.table.of).
    expect(screen.getByTestId('genui-table-count').props.children).toMatch(/^3 \S+$/);
    await fireEvent.changeText(screen.getByTestId('genui-table-filter'), 'alp');
    expect(names()).toEqual(['Alpha']);
    expect(screen.getByTestId('genui-table-count').props.children).toMatch(/^1 \S+ 3 \S+$/);
    await fireEvent.press(screen.getByTestId('genui-table-all'));
    await fireEvent.press(screen.getByText('Send selection'));
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'select', rows: ['a'] }]);
    await fireEvent.changeText(screen.getByTestId('genui-table-filter'), 'nothing like it');
    expect(screen.getByTestId('genui-table-empty')).toBeTruthy();
    expect(screen.queryByText(/^(Alpha|Beta|Gamma)$/)).toBeNull();
  });

  it('keeps each row’s Ask, which neither selects nor sends', async () => {
    const onEvent = jest.fn();
    const onAsk = jest.fn();
    await render(<Surface surface={tableDetails} onEvent={onEvent} onAsk={onAsk} />);
    await fireEvent.press(screen.getByLabelText('Ask about row Alpha'));
    expect(onAsk).toHaveBeenCalledWith('About the row “Alpha” (a) in the “Options” table (options): ');
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.queryByText('Send selection')).toBeNull();
  });
});

describe('table cell edits', () => {
  const editable = () => {
    const d = clone(tableDetails);
    Object.assign(d.spec, { editable: true });
    return d;
  };

  it('edits a cell after a long press and sends edit_cell as the desktop does', async () => {
    const onEvent = jest.fn();
    const surface = editable();
    await render(<Surface surface={surface} onEvent={onEvent} />);
    await fireEvent(screen.getByTestId('genui-cell-a-cost'), 'longPress');
    const input = screen.getByTestId('genui-cell-input-a-cost');
    expect(input.props.value).toBe('5');
    await fireEvent.changeText(input, '7');
    await fireEvent(input, 'submitEditing');
    expect(screen.queryByTestId('genui-cell-input-a-cost')).toBeNull();
    expect(screen.getByText('7')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('genui-row-c'));
    await fireEvent.press(screen.getByTestId('genui-table-send'));
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([
      { op: 'edit_cell', row: 'a', column: 'cost', value: 7 },
      { op: 'select', rows: ['c'] },
    ]);
    expect(prompt.summary).toEqual(['changed Cost of Alpha from “5” to “7”', 'selected 1 row: Gamma']);
    expect(prompt.spec.rows[1].cells.cost).toBe(7);
    expect(surface.spec.rows[1].cells.cost).toBe(5);
  });

  it('refuses a number column’s text and leaves the cell as it was', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={editable()} onEvent={onEvent} />);
    await fireEvent(screen.getByTestId('genui-cell-a-cost'), 'longPress');
    await fireEvent.changeText(screen.getByTestId('genui-cell-input-a-cost'), 'lots');
    await fireEvent(screen.getByTestId('genui-cell-input-a-cost'), 'submitEditing');
    expect(screen.getByText('Cost needs a number, not “lots”')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.queryByTestId('genui-table-send')).toBeNull();
  });

  it('clears a cell with empty text, and Discard drops the pending edits', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={editable()} onEvent={onEvent} />);
    await fireEvent(screen.getByTestId('genui-cell-b-name'), 'longPress');
    await fireEvent.changeText(screen.getByTestId('genui-cell-input-b-name'), '  ');
    await fireEvent(screen.getByTestId('genui-cell-input-b-name'), 'submitEditing');
    expect(screen.queryByText('Beta')).toBeNull();
    await fireEvent.press(screen.getByTestId('genui-table-discard'));
    expect(screen.getByText('Beta')).toBeTruthy();
    await fireEvent(screen.getByTestId('genui-cell-b-name'), 'longPress');
    await fireEvent.changeText(screen.getByTestId('genui-cell-input-b-name'), '');
    await fireEvent(screen.getByTestId('genui-cell-input-b-name'), 'submitEditing');
    await fireEvent.press(screen.getByTestId('genui-table-send'));
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([{ op: 'edit_cell', row: 'b', column: 'name', value: null }]);
    expect(prompt.summary).toEqual(['cleared Name of Beta (was “Beta”)']);
    expect(prompt.spec.rows[0].cells.name).toBeUndefined();
  });

  it('does not edit a read-only table on a long press', async () => {
    await render(<Surface surface={tableDetails} onEvent={jest.fn()} />);
    await fireEvent(screen.getByTestId('genui-cell-a-cost'), 'longPress');
    expect(screen.queryByTestId('genui-cell-input-a-cost')).toBeNull();
  });
});

describe('the table in the card', () => {
  const width = (key: string): number => flatStyle(screen.getByTestId(`genui-th-${key}`)).width as number;

  it('its columns fill the width it is given; narrower, they keep their own widths', async () => {
    await render(<Surface surface={tableDetails} onEvent={jest.fn()} onAsk={jest.fn()} />);
    const keys = tableDetails.spec.columns.map((c) => c.key);
    const before = keys.map(width);
    const sum = (ws: number[]) => ws.reduce((a, b) => a + b, 0);
    await fireEvent.layout(screen.getByTestId('genui-table-scroll'), { width: 1100, height: 300 });
    const after = keys.map(width);
    const extras = 2 + 12 + 30 + 30 + 4 * (keys.length + 1);
    expect(sum(after) + extras).toBeCloseTo(1100, 0);
    expect(sum(after)).toBeGreaterThan(sum(before));
    // Narrow again: back to the columns' own widths.
    await fireEvent.layout(screen.getByTestId('genui-table-scroll'), { width: 200, height: 300 });
    expect(keys.map(width)).toEqual(before);
  });
});
