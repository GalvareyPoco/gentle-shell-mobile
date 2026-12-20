import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { colors } from '../../theme';
import { Surface } from '../Surface';
import { formDetails } from '../testing/fixtures';
import { clone, flatStyle, lastEvent, onlyPrompt } from '../testing/surface';

async function fill() {
  await fireEvent.changeText(screen.getByLabelText('Project name'), 'Gem');
}

/** The answers the agent got. */
const values = (onEvent: jest.Mock) => onlyPrompt(onEvent).changes[0].values as Record<string, unknown>;

/** Lays the slider out `width` wide, then touches it at `x` (and drags to `to`). */
async function touch(id: string, width: number, x: number, to?: number) {
  // The track itself: the app's desktop slider (ui/Slider), adjustable.
  const slider = within(screen.getByTestId(id)).getByRole('adjustable');
  await fireEvent(slider, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 32 } } });
  await fireEvent(slider, 'responderGrant', { nativeEvent: { pageX: x, pageY: 100, locationX: x, locationY: 16 } });
  if (to !== undefined) await fireEvent(slider, 'responderMove', { nativeEvent: { pageX: to, pageY: 100, locationX: to, locationY: 16 } });
  const end = to ?? x;
  await fireEvent(slider, 'responderRelease', { nativeEvent: { pageX: end, pageY: 100, locationX: end, locationY: 16 } });
}

describe('form: submitting', () => {
  it('refuses to submit without a required answer', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={formDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByText('Create'));
    expect(screen.getByText('Project name is required.')).toBeTruthy();
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('sends every answer once, defaults included, then reads Submitted', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={formDetails} onEvent={onEvent} />);
    await fireEvent.changeText(screen.getByLabelText('Project name'), 'Gem');
    await fireEvent.changeText(screen.getByLabelText('Notes'), 'Fast');
    await fireEvent.changeText(screen.getByLabelText('Workers'), '4');
    await fireEvent.press(screen.getByLabelText('SQLite'));
    await fireEvent.press(screen.getByLabelText('billing'));
    await fireEvent.press(screen.getByLabelText('CI'));
    await fireEvent.press(screen.getByLabelText('pro'));
    await fireEvent.press(screen.getByLabelText('Increase Load'));
    await fireEvent.changeText(screen.getByLabelText('Due date'), '2026-02-01');
    await fireEvent.press(screen.getByText('Create'));
    const answers = { name: 'Gem', notes: 'Fast', workers: 4, db: 'sqlite', features: ['billing'], ci: true, tier: 'pro', load: 6, due: '2026-02-01' };
    const prompt = onlyPrompt(onEvent);
    expect(prompt).toMatchObject({
      id: 'setup',
      version: 1,
      changes: [{ op: 'submit', values: answers }],
      summary: ['submitted the form (Project name: Gem; Notes: Fast; Workers: 4; Database: SQLite; Features: billing; CI: yes; Tier: pro; Load: 6; Due date: 2026-02-01)'],
    });
    expect(prompt.spec).toEqual({ ...formDetails.spec, values: answers, submitted: true });
    expect(lastEvent(onEvent).kind).toBe('form');
    expect(screen.getByText('Submitted')).toBeTruthy();
    await fireEvent.press(screen.getByText('Submitted'));
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it('rejects a malformed date and gives the button back when the send fails', async () => {
    const onEvent = jest.fn(async () => {
      throw new Error('offline');
    });
    await render(<Surface surface={formDetails} onEvent={onEvent} />);
    await fireEvent.changeText(screen.getByLabelText('Project name'), 'Gem');
    await fireEvent.changeText(screen.getByLabelText('Due date'), 'tomorrow');
    await fireEvent.press(screen.getByText('Create'));
    expect(screen.getByText('Due date needs a date as YYYY-MM-DD.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Due date'), '');
    await fireEvent.press(screen.getByText('Create'));
    expect(await screen.findByText('offline')).toBeTruthy();
    expect(screen.getByText('Create')).toBeTruthy();
  });

  it('is read-only once submitted, and an update without submitted reopens it', async () => {
    const done = clone(formDetails);
    Object.assign(done.spec, { submitted: true, values: { name: 'Old' } });
    const onEvent = jest.fn();
    const view = await render(<Surface surface={done} onEvent={onEvent} />);
    expect(screen.getByText('Submitted')).toBeTruthy();
    expect(screen.getByLabelText('Project name').props.editable).toBe(false);
    await view.rerender(<Surface surface={{ ...formDetails, version: 2 }} onEvent={onEvent} />);
    expect(screen.getByText('Create')).toBeTruthy();
    expect(screen.getByLabelText('Project name').props.editable).toBe(true);
  });
});

describe('form choices', () => {
  it('draws a select as pills: one pick, the same pill again keeps it', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={formDetails} onEvent={onEvent} />);
    await fill();
    const sqlite = () => screen.getByTestId('genui-option-db-sqlite');
    expect(sqlite().props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(sqlite());
    await fireEvent.press(sqlite());
    expect(sqlite().props.accessibilityState).toMatchObject({ selected: true });
    expect(flatStyle(sqlite()).borderColor).not.toBe(flatStyle(screen.getByTestId('genui-option-db-postgres')).borderColor);
    await fireEvent.press(screen.getByTestId('genui-option-db-postgres'));
    await fireEvent.press(screen.getByText('Create'));
    expect(values(onEvent).db).toBe('postgres');
  });

  it('draws a multiselect as pills that toggle, a check on each picked one', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={formDetails} onEvent={onEvent} />);
    await fill();
    await fireEvent.press(screen.getByTestId('genui-option-features-billing'));
    await fireEvent.press(screen.getByTestId('genui-option-features-auth'));
    await fireEvent.press(screen.getByTestId('genui-option-features-billing'));
    expect(screen.getByTestId('genui-option-features-auth').props.accessibilityRole).toBe('checkbox');
    expect(screen.getByTestId('genui-option-features-auth').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('genui-check-features-auth')).toBeTruthy();
    expect(screen.queryByTestId('genui-check-features-billing')).toBeNull();
    await fireEvent.press(screen.getByText('Create'));
    expect(values(onEvent).features).toEqual(['auth']);
  });

  it('draws a radio as a list of options with a round mark, the picked one in the accent', async () => {
    await render(<Surface surface={formDetails} onEvent={jest.fn()} />);
    expect(screen.getByTestId('genui-option-tier-free').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('genui-option-tier-pro'));
    expect(screen.getByTestId('genui-option-tier-pro').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('genui-option-tier-free').props.accessibilityState).toMatchObject({ selected: false });
    expect(flatStyle(screen.getByTestId('genui-mark-tier-pro')).borderColor).toBe(colors.accent);
  });

  it('draws a checkbox labelled with the question and its help under it', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={formDetails} onEvent={onEvent} />);
    await fill();
    const box = screen.getByTestId('genui-field-ci');
    expect(box.props.accessibilityRole).toBe('checkbox');
    expect(screen.getByText('CI')).toBeTruthy();
    expect(screen.getByText('Run on every push')).toBeTruthy();
    await fireEvent.press(box);
    expect(screen.getByTestId('genui-field-ci').props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByText('Create'));
    expect(values(onEvent).ci).toBe(true);
  });
});

describe('form slider', () => {
  it('has a track with a background and a fill up to the value', async () => {
    await render(<Surface surface={formDetails} onEvent={jest.fn()} />);
    const slider = within(screen.getByTestId('genui-slider-load')).getByRole('adjustable');
    type Node = { props: Record<string, unknown>; children?: unknown[] };
    const all = (n: Node): Node[] => [n, ...(n.children ?? []).filter((c): c is Node => typeof c === 'object' && c !== null).flatMap(all)];
    const fills = all(slider as unknown as Node).map((n) => flatStyle(n).backgroundColor);
    expect(fills).toContain(colors.well);
    expect(fills).toContain(colors.accent);
    expect(slider.props.accessibilityValue).toMatchObject({ min: 0, max: 10, now: 5 });
    expect(screen.getByText('5')).toBeTruthy();
  });

  it('changes by dragging along the track', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={formDetails} onEvent={onEvent} />);
    await fill();
    // 218 wide: an 18 px thumb leaves 200 px for 0–10, 20 px a step.
    await touch('genui-slider-load', 218, 109, 169);
    expect(screen.getByText('8')).toBeTruthy();
    await fireEvent.press(screen.getByText('Create'));
    expect(values(onEvent).load).toBe(8);
  });

  it('changes by a tap on the track, and keeps − and +', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={formDetails} onEvent={onEvent} />);
    await fill();
    await touch('genui-slider-load', 218, 49);
    expect(screen.getByText('2')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Increase Load'));
    await fireEvent.press(screen.getByLabelText('Increase Load'));
    await fireEvent.press(screen.getByLabelText('Decrease Load'));
    await fireEvent.press(screen.getByText('Create'));
    expect(values(onEvent).load).toBe(3);
    expect(onlyPrompt(onEvent).summary[0]).toContain('Load: 3');
  });

  it('keeps fractional steps on the step (no float noise)', async () => {
    const onEvent = jest.fn();
    const surface = { ...formDetails, spec: { fields: [{ id: 'ratio', type: 'slider', label: 'Ratio', min: 0, max: 1, step: 0.1, default: 0.2 }] } };
    await render(<Surface surface={surface} onEvent={onEvent} />);
    await fireEvent.press(screen.getByLabelText('Increase Ratio'));
    await fireEvent.press(screen.getByText('Submit'));
    expect(values(onEvent).ratio).toBe(0.3);
  });
});

describe('form problems', () => {
  it('shows a missing answer under its field and counts the problems', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={formDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByText('Create'));
    expect(screen.getByTestId('genui-problem-name')).toBeTruthy();
    expect(screen.getByText('Project name is required.')).toBeTruthy();
    // "1 answer needs a fix" (genui.form.problems.one).
    expect(screen.getByTestId('genui-form-problems').props.children).toMatch(/^1 /);
    expect(onEvent).not.toHaveBeenCalled();
    await fill();
    await fireEvent.press(screen.getByText('Create'));
    expect(onEvent).toHaveBeenCalledTimes(1);
  });
});

describe('a choice field that takes an answer of one’s own', () => {
  const form = (fields: unknown[], answers?: Record<string, unknown>) => ({
    id: 'ask',
    version: 1,
    kind: 'form',
    title: 'Ask',
    spec: { fields, submitLabel: 'Go', ...(answers ? { values: answers } : {}) },
  });
  const db = { id: 'db', type: 'select', label: 'Database', options: ['pg', 'sqlite'], custom: true };
  const tags = { id: 'tags', type: 'multiselect', label: 'Tags', options: ['a', 'b'], custom: true };

  it('shows “Other answer…” under the options; typing replaces the single choice and is what is sent', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={form([db])} onEvent={onEvent} />);
    const other = screen.getByTestId('genui-custom-db');
    expect(other.props.placeholder).toBe('Other answer…');
    await fireEvent.press(screen.getByTestId('genui-option-db-pg'));
    expect(screen.getByTestId('genui-option-db-pg').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.changeText(other, '  MariaDB ');
    expect(screen.getByTestId('genui-option-db-pg').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByText('Go'));
    expect(values(onEvent).db).toBe('MariaDB');
    expect(onlyPrompt(onEvent).summary).toEqual(['submitted the form (Database: MariaDB)']);
  });

  it('picking an option of a single choice drops the typed answer', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={form([{ ...db, type: 'radio' }])} onEvent={onEvent} />);
    await fireEvent.changeText(screen.getByTestId('genui-custom-db'), 'MariaDB');
    await fireEvent.press(screen.getByTestId('genui-option-db-sqlite'));
    expect(screen.getByTestId('genui-custom-db').props.value).toBe('');
    await fireEvent.press(screen.getByText('Go'));
    expect(values(onEvent).db).toBe('sqlite');
  });

  it('a multiselect keeps its picks and adds the typed answer last; blank text adds nothing', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={form([tags])} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('genui-option-tags-b'));
    await fireEvent.changeText(screen.getByTestId('genui-custom-tags'), ' mine ');
    expect(screen.getByTestId('genui-option-tags-b').props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByText('Go'));
    expect(values(onEvent).tags).toEqual(['b', 'mine']);

    const again = jest.fn();
    await render(<Surface surface={form([tags])} onEvent={again} />);
    await fireEvent.press(screen.getByTestId('genui-option-tags-a'));
    await fireEvent.changeText(screen.getByTestId('genui-custom-tags'), '   ');
    await fireEvent.press(screen.getByText('Go'));
    expect(values(again).tags).toEqual(['a']);
  });

  it('opens with the answer of one’s own the spec holds, split from the options', async () => {
    await render(<Surface surface={form([{ ...db, type: 'radio' }, tags], { db: 'Mongo', tags: ['a', 'mine'] })} onEvent={jest.fn()} />);
    expect(screen.getByTestId('genui-custom-db').props.value).toBe('Mongo');
    expect(screen.getByTestId('genui-option-db-pg').props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByTestId('genui-custom-tags').props.value).toBe('mine');
    expect(screen.getByTestId('genui-option-tags-a').props.accessibilityState).toMatchObject({ checked: true });
  });

  it('a typed answer satisfies a required choice; the field’s placeholder replaces “Other answer…”', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={form([{ ...db, required: true, placeholder: 'Another engine' }])} onEvent={onEvent} />);
    expect(screen.getByTestId('genui-custom-db').props.placeholder).toBe('Another engine');
    await fireEvent.press(screen.getByText('Go'));
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.getByTestId('genui-problem-db')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('genui-custom-db'), 'Mongo');
    expect(screen.queryByTestId('genui-problem-db')).toBeNull();
    await fireEvent.press(screen.getByText('Go'));
    expect(values(onEvent).db).toBe('Mongo');
  });

  it('only choice fields marked `custom` offer it', async () => {
    await render(
      <Surface
        surface={form([
          { id: 'name', type: 'text', label: 'Name', custom: true },
          { id: 'plain', type: 'select', label: 'Plain', options: ['x'] },
        ])}
        onEvent={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('genui-custom-name')).toBeNull();
    expect(screen.queryByTestId('genui-custom-plain')).toBeNull();
    expect(screen.queryByPlaceholderText('Other answer…')).toBeNull();
  });
});
