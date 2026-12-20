import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { Surface } from '../Surface';
import { kanbanDetails } from '../testing/fixtures';
import { finger, touchTap } from '../testing/gesture';
import { clone, lastEvent, onlyPrompt } from '../testing/surface';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

const card = (id: string) => screen.getByTestId(`kanban-card-${id}`);
/** The pending footer's Send to agent. */
const sendAll = () => fireEvent.press(screen.getByTestId('genui-send'));
const placed = (cards: { id: string; column: string }[]) => cards.map((c) => `${c.id}:${c.column}`);

fakeTimeHere();

describe('the board', () => {
  it('shows each column against its limit and flags one over it', async () => {
    await render(<Surface surface={kanbanDetails} />);
    expect(screen.getByLabelText('Doing: 1 of 1')).toBeTruthy();
    expect(screen.getByLabelText('To do: 1 card')).toBeTruthy();
    expect(screen.queryByLabelText('Move Login page')).toBeNull();
    const over = clone(kanbanDetails);
    over.spec.cards[0].column = 'doing';
    await render(<Surface surface={over} onEvent={jest.fn()} />);
    expect(screen.getByLabelText('Doing: 2 of 1, over the limit')).toBeTruthy();
    expect(screen.getByText('2/1')).toBeTruthy();
  });

  it('plain column labels get the desktop’s ids, and a card without a column goes to the first', async () => {
    const onEvent = jest.fn();
    const surface = {
      id: 'b2',
      version: 1,
      kind: 'kanban',
      title: 'Plain',
      spec: { columns: ['To do', 'Done'], cards: [{ id: 'x', title: 'X' }, { id: 'y', title: 'Y', column: 'done' }] },
    };
    await render(<Surface surface={surface} onEvent={onEvent} />);
    expect(screen.getByLabelText('To do: 1 card')).toBeTruthy();
    expect(screen.getByLabelText('Done: 1 card')).toBeTruthy();
    await finger(card('x')).drag(248, 40);
    await sendAll();
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'order', column: 'done', cards: ['y', 'x'] }]);
  });
});

describe('dragging a card (long press, then drag)', () => {
  it('drops it into another column below the card it passed: the desktop’s order op and sentence', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    const f = finger(card('k1'));
    await f.down();
    await f.rest();
    await f.moveTo(124, 10);
    await f.moveTo(248, 20);
    // While held: the card is lifted, the gap opens in Doing (its count is the preview's) and nothing is sent yet.
    expect(screen.getByTestId('kanban-lifted')).toBeTruthy();
    expect(screen.getByText('2/1')).toBeTruthy();
    expect(onEvent).not.toHaveBeenCalled();
    await f.up();
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.getByText('1 change')).toBeTruthy();
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt).toMatchObject({
      id: 'board',
      version: 5,
      changes: [{ op: 'order', column: 'doing', cards: ['k2', 'k1'] }],
      summary: ['moved “Login page” from To do to Doing'],
    });
    expect(lastEvent(onEvent).kind).toBe('kanban');
    expect(placed(prompt.spec.cards)).toEqual(['k2:doing', 'k1:doing', 'k3:done']);
    expect(screen.queryByTestId('kanban-lifted')).toBeNull();
  });

  it('drops it above the card it is over', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await finger(card('k1')).drag(248, -30);
    await sendAll();
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'order', column: 'doing', cards: ['k1', 'k2'] }]);
  });

  it('reorders within a column: “reordered To do”', async () => {
    const two = clone(kanbanDetails);
    two.spec.cards.push({ id: 'k4', title: 'Tests', column: 'todo' } as (typeof two.spec.cards)[number]);
    const onEvent = jest.fn();
    await render(<Surface surface={two} onEvent={onEvent} />);
    await finger(card('k4')).drag(0, -80);
    await sendAll();
    expect(onlyPrompt(onEvent)).toMatchObject({
      changes: [{ op: 'order', column: 'todo', cards: ['k4', 'k1'] }],
      summary: ['reordered To do'],
    });
  });

  it('a move before the long press arms is a scroll: no drag, nothing sent', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    const f = finger(card('k1'));
    await f.down();
    await f.moveTo(248, 0);
    await f.rest();
    expect(screen.queryByTestId('kanban-lifted')).toBeNull();
    await f.up();
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('genui-changes')).toBeNull();
  });

  it('dropped back where it was: nothing sent', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await finger(card('k1')).drag(4, 3);
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('genui-changes')).toBeNull();
  });

  it('a read-only board does not drag', async () => {
    await render(<Surface surface={kanbanDetails} />);
    const f = finger(card('k1'));
    await f.down();
    await f.rest();
    await f.moveTo(248, 0);
    expect(screen.queryByTestId('kanban-lifted')).toBeNull();
    await f.up();
  });

  it('shows the moved card in its new place while the agent answers', async () => {
    const onEvent = jest.fn(() => new Promise(() => undefined));
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await finger(card('k1')).drag(248, 20);
    expect(screen.getByLabelText('Doing: 2 of 1, over the limit')).toBeTruthy();
    expect(screen.getByLabelText('To do: 0 cards')).toBeTruthy();
  });
});

describe('edits gathered until Send', () => {
  it('a drop and a delete wait as “2 changes”, shown on the board; Send sends them as one event', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await finger(card('k1')).drag(248, 20);
    expect(onEvent).not.toHaveBeenCalled();
    expect(screen.getByText('1 change')).toBeTruthy();
    expect(screen.getByLabelText('Doing: 2 of 1, over the limit')).toBeTruthy();
    await touchTap(card('k3'));
    await fireEvent.press(screen.getByTestId('kanban-card-delete'));
    expect(screen.queryByTestId('kanban-card-k3')).toBeNull();
    expect(screen.getByText('2 changes')).toBeTruthy();
    expect(onEvent).not.toHaveBeenCalled();
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt).toMatchObject({
      changes: [
        { op: 'order', column: 'doing', cards: ['k2', 'k1'] },
        { op: 'remove_card', card: 'k3' },
      ],
      summary: ['moved “Login page” from To do to Doing', 'removed “Docs”'],
    });
    expect(placed(prompt.spec.cards)).toEqual(['k2:doing', 'k1:doing']);
  });

  it('Discard puts the board back and sends nothing', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await finger(card('k1')).drag(248, 20);
    await fireEvent.press(screen.getByTestId('genui-discard'));
    expect(screen.queryByTestId('genui-changes')).toBeNull();
    expect(screen.getByLabelText('To do: 1 card')).toBeTruthy();
    expect(onEvent).not.toHaveBeenCalled();
  });
});

describe('a starts column (the bot)', () => {
  const starting = () => {
    const s = clone(kanbanDetails);
    (s.spec.columns[1] as Record<string, unknown>).starts = true;
    return s;
  };

  it('is marked with its tip', async () => {
    await render(<Surface surface={starting()} onEvent={jest.fn()} />);
    expect(screen.getByTestId('kanban-starts-doing')).toBeTruthy();
  });

  it('a card dropped into it asks the agent to dispatch a subagent (core kanban.rs `dispatch`), at once', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={starting()} onEvent={onEvent} />);
    await finger(card('k1')).drag(248, 20);
    expect(onlyPrompt(onEvent)).toMatchObject({
      changes: [
        { op: 'order', column: 'doing', cards: ['k2', 'k1'] },
        { op: 'dispatch', card: 'k1', column: 'doing' },
      ],
      summary: ['moved “Login page” from To do to Doing', 'asked the agent to dispatch a subagent for “Login page” (Doing)'],
    });
  });

  it('the drop goes with the edits made before it, the dispatch last', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={starting()} onEvent={onEvent} />);
    await touchTap(card('k3'));
    await fireEvent.press(screen.getByTestId('kanban-card-delete'));
    expect(onEvent).not.toHaveBeenCalled();
    await finger(card('k1')).drag(248, 20);
    expect(onlyPrompt(onEvent)).toMatchObject({
      changes: [
        { op: 'order', column: 'doing', cards: ['k2', 'k1'] },
        { op: 'remove_card', card: 'k3' },
        { op: 'dispatch', card: 'k1', column: 'doing' },
      ],
      summary: ['moved “Login page” from To do to Doing', 'removed “Docs”', 'asked the agent to dispatch a subagent for “Login page” (Doing)'],
    });
  });

  it('names the card’s subagent and carries its agent', async () => {
    const s = starting();
    Object.assign(s.spec.cards[0], { agent: { name: 'worker', task: 'Build the login form' } });
    const onEvent = jest.fn();
    await render(<Surface surface={s} onEvent={onEvent} />);
    expect(screen.getByTestId('kanban-agent-k1')).toBeTruthy();
    await finger(card('k1')).drag(248, 20);
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes[1]).toEqual({ op: 'dispatch', card: 'k1', column: 'doing', agent: { name: 'worker', task: 'Build the login form' } });
    expect(prompt.summary[1]).toBe('asked the agent to dispatch the worker subagent for “Login page” (Doing)');
  });

  it('a card that already has a subagent is not dispatched again', async () => {
    const s = starting();
    Object.assign(s.spec.cards[0], { agentId: 'sub-1' });
    const onEvent = jest.fn();
    await render(<Surface surface={s} onEvent={onEvent} />);
    await finger(card('k1')).drag(248, 20);
    expect(onEvent).not.toHaveBeenCalled();
    await sendAll();
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'order', column: 'doing', cards: ['k2', 'k1'] }]);
  });
});

describe('adding a card (+ per column)', () => {
  it('adds it at the bottom of that column: add_card with a fresh id', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('kanban-add-done'));
    const input = screen.getByTestId('kanban-add-input');
    await fireEvent.changeText(input, '  Release notes ');
    await fireEvent(input, 'submitEditing');
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt).toMatchObject({
      changes: [{ op: 'add_card', card: { id: 'release-notes', title: 'Release notes', column: 'done' } }],
      summary: ['added “Release notes” to Done'],
    });
    expect(prompt.spec.cards.map((c: { id: string }) => c.id)).toEqual(['k1', 'k2', 'k3', 'release-notes']);
  });

  it('an id already taken gets a suffix; an empty title adds nothing', async () => {
    const s = clone(kanbanDetails);
    s.spec.cards[2].id = 'docs';
    const onEvent = jest.fn();
    await render(<Surface surface={s} onEvent={onEvent} />);
    await fireEvent.press(screen.getByTestId('kanban-add-todo'));
    await fireEvent(screen.getByTestId('kanban-add-input'), 'submitEditing');
    expect(onEvent).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('kanban-add-input'), 'Docs');
    await fireEvent(screen.getByTestId('kanban-add-input'), 'submitEditing');
    await sendAll();
    expect(onlyPrompt(onEvent).changes[0].card).toEqual({ id: 'docs-2', title: 'Docs', column: 'todo' });
  });

  it('a read-only board has no add', async () => {
    await render(<Surface surface={kanbanDetails} />);
    expect(screen.queryByTestId('kanban-add-todo')).toBeNull();
  });
});

describe('a card’s details (tap)', () => {
  it('shows its title, column, tags, assignee and id', async () => {
    await render(<Surface surface={kanbanDetails} onEvent={jest.fn()} />);
    await touchTap(card('k1'));
    expect(screen.getByTestId('kanban-details')).toBeTruthy();
    expect(screen.getAllByText('Login page').length).toBeGreaterThan(1);
    expect(screen.getAllByText('To do').length).toBeGreaterThan(1);
    expect(screen.getByText('@ana')).toBeTruthy();
    expect(screen.getByText('k1')).toBeTruthy();
  });

  it('Ask puts the desktop’s reference in the composer and sends nothing', async () => {
    const onAsk = jest.fn();
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} onAsk={onAsk} />);
    await touchTap(card('k2'));
    await fireEvent.press(screen.getByTestId('kanban-card-ask'));
    expect(onAsk).toHaveBeenCalledWith('About the card “API” (k2) in the “Sprint” board (board): ');
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('Delete sends remove_card', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await touchTap(card('k1'));
    await fireEvent.press(screen.getByTestId('kanban-card-delete'));
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt).toMatchObject({ changes: [{ op: 'remove_card', card: 'k1' }], summary: ['removed “Login page”'] });
    expect(prompt.spec.cards.map((c: { id: string }) => c.id)).toEqual(['k2', 'k3']);
    expect(screen.queryByTestId('kanban-details')).toBeNull();
  });

  it('Edit saves the changed fields as update_card, with the desktop’s sentence', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await touchTap(card('k1'));
    await fireEvent.press(screen.getByTestId('kanban-card-edit'));
    await fireEvent.changeText(screen.getByTestId('kanban-field-title'), 'Login form');
    await fireEvent.changeText(screen.getByTestId('kanban-field-description'), 'With SSO');
    await fireEvent.changeText(screen.getByTestId('kanban-field-tags'), 'ui, sso, ');
    await fireEvent.changeText(screen.getByTestId('kanban-field-assignee'), '');
    await fireEvent.press(screen.getByTestId('kanban-card-save'));
    await sendAll();
    const prompt = onlyPrompt(onEvent);
    expect(prompt.changes).toEqual([
      { op: 'update_card', card: 'k1', title: 'Login form', description: 'With SSO', tags: ['ui', 'sso'], assignee: null },
    ]);
    expect(prompt.summary).toEqual([
      'renamed “Login page” to “Login form”, updated the description of “Login form”, tagged “Login form” ui, sso, unassigned “Login form”',
    ]);
    expect(prompt.spec.cards[0]).toEqual({ id: 'k1', title: 'Login form', column: 'todo', tags: ['ui', 'sso'], description: 'With SSO' });
  });

  it('Save with nothing changed sends nothing; Cancel leaves the editor', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await touchTap(card('k2'));
    await fireEvent.press(screen.getByTestId('kanban-card-edit'));
    await fireEvent.press(screen.getByTestId('kanban-card-save'));
    expect(onEvent).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('kanban-card-edit'));
    await fireEvent.press(screen.getByTestId('kanban-card-cancel'));
    expect(screen.queryByTestId('kanban-field-title')).toBeNull();
  });

  it('a read-only board’s details have Ask but no edit or delete', async () => {
    await render(<Surface surface={kanbanDetails} onAsk={jest.fn()} />);
    await touchTap(card('k1'));
    expect(screen.getByTestId('kanban-card-ask')).toBeTruthy();
    expect(screen.queryByTestId('kanban-card-edit')).toBeNull();
    expect(screen.queryByTestId('kanban-card-delete')).toBeNull();
  });
});

describe('the accessibility fallback for moving', () => {
  it('the details’ Move sheet moves the card to the end of a column', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    await touchTap(card('k1'));
    await fireEvent.press(screen.getByLabelText('Move Login page'));
    expect(screen.queryByLabelText('Move to To do')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Move to Doing'));
    await sendAll();
    expect(onlyPrompt(onEvent)).toMatchObject({
      changes: [{ op: 'order', column: 'doing', cards: ['k2', 'k1'] }],
      summary: ['moved “Login page” from To do to Doing'],
    });
  });

  it('a screen reader’s actions on the card: open the details, move to a column', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
    const actions = card('k1').props.accessibilityActions.map((a: { label?: string; name: string }) => a.label ?? a.name);
    expect(actions).toEqual(['activate', 'Move to Doing', 'Move to Done']);
    await act(async () => fireEvent(card('k1'), 'accessibilityAction', { nativeEvent: { actionName: 'move:done' } }));
    await sendAll();
    expect(onlyPrompt(onEvent).changes).toEqual([{ op: 'order', column: 'done', cards: ['k3', 'k1'] }]);
  });
});
