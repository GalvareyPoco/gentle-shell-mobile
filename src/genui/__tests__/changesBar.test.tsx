import { fireEvent, render, screen } from '@testing-library/react-native';

import { restoreWindow, setWindow } from '../../shell/testWindow';
import { eventPrompt } from '../events';
import { Surface } from '../Surface';
import { checklistDetails, diagramDetails, erdDetails, kanbanDetails, sequenceDetails, stateDetails, timelineDetails } from '../testing/fixtures';
import { drag, finger } from '../testing/gesture';
import { flatStyle, onlyEvent, onlyPrompt } from '../testing/surface';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

const first = (id: string) => screen.getAllByTestId(id)[0];

/** Each kind with the changes bar, mounted with one pending edit. */
const KINDS: [string, (onEvent: jest.Mock) => Promise<void>][] = [
  [
    'diagram',
    async (onEvent) => {
      await render(<Surface surface={diagramDetails} onEvent={onEvent} />);
      await drag(first('genui-node-api'), 55, 27);
    },
  ],
  [
    'state',
    async (onEvent) => {
      await render(<Surface surface={stateDetails} onEvent={onEvent} />);
      await drag(first('genui-state-open'), 41, -19);
    },
  ],
  [
    'erd',
    async (onEvent) => {
      await render(<Surface surface={erdDetails} onEvent={onEvent} />);
      await drag(first('genui-table-posts'), 33, 71);
    },
  ],
  [
    'kanban',
    async (onEvent) => {
      await render(<Surface surface={kanbanDetails} onEvent={onEvent} />);
      await finger(first('kanban-card-k1')).drag(248, 20);
    },
  ],
  [
    'checklist',
    async (onEvent) => {
      await render(<Surface surface={checklistDetails} onEvent={onEvent} />);
      await fireEvent.press(screen.getAllByRole('checkbox', { name: 'Ship it' })[0]);
    },
  ],
  [
    'sequence',
    async (onEvent) => {
      await render(<Surface surface={sequenceDetails} onEvent={onEvent} />);
      await drag(first('genui-seq-participant-auth'), -200, 0);
    },
  ],
  [
    'timeline',
    async (onEvent) => {
      await render(<Surface surface={timelineDetails} onEvent={onEvent} />);
      await drag(first('genui-tl-bar-build'), 52, 0);
    },
  ],
];

fakeTimeHere();
afterEach(async () => {
  await restoreWindow();
});

describe.each(KINDS)('%s: a note with the changes', (_kind, edited) => {
  it('“Add a note…” opens the note field; Send carries the note, trimmed', async () => {
    const onEvent = jest.fn();
    await edited(onEvent);
    expect(first('genui-changes')).toBeTruthy();
    expect(screen.queryByTestId('genui-note')).toBeNull();
    const add = first('genui-add-note');
    expect(add.props.accessibilityLabel).toBe('Add a note…');
    await fireEvent.press(add);
    const field = first('genui-note');
    expect(field.props.placeholder).toBe('Add a note for the agent (optional)');
    await fireEvent.changeText(field, '  keep it small ');
    await fireEvent.press(first('genui-send'));
    expect(eventPrompt(onlyEvent(onEvent)).endsWith(',"note":"keep it small"}')).toBe(true);
  });

  it('without a note (or a blank one) the event has none', async () => {
    const onEvent = jest.fn();
    await edited(onEvent);
    await fireEvent.press(first('genui-add-note'));
    await fireEvent.changeText(first('genui-note'), '   ');
    await fireEvent.press(first('genui-send'));
    expect(onlyPrompt(onEvent)).not.toHaveProperty('note');
  });
});

describe('the note on a phone', () => {
  it('keeps the bar compact: “Add a note…” on one line, and the open field on a row of its own', async () => {
    await setWindow(412);
    await render(<Surface surface={kanbanDetails} onEvent={jest.fn()} />);
    await finger(first('kanban-card-k1')).drag(248, 20);
    expect(screen.getByText('Add a note…').props.numberOfLines).toBe(1);
    await fireEvent.press(first('genui-add-note'));
    expect(flatStyle(first('genui-note-row')).flexBasis).toBe('100%');
  });

  it('on a wide screen the open field stays in the bar’s row', async () => {
    await setWindow(1024);
    await render(<Surface surface={kanbanDetails} onEvent={jest.fn()} />);
    await finger(first('kanban-card-k1')).drag(248, 20);
    await fireEvent.press(first('genui-add-note'));
    const style = flatStyle(first('genui-note-row'));
    expect(style.flexBasis).toBeUndefined();
    expect(style.flex).toBe(1);
  });
});
