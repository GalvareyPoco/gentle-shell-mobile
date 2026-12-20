import { fireEvent, render, screen } from '@testing-library/react-native';

import type { KindProps } from '../kinds/props';
import { Surface } from '../Surface';
import { diagramDetails, tableDetails } from '../testing/fixtures';

jest.mock('../kinds/DiagramView', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Pressable, Text } = require('react-native') as typeof import('react-native');
  return {
    DiagramView: ({ onAsk }: KindProps<'diagram'>) => (
      <Pressable accessibilityRole="button" onPress={() => onAsk?.({ type: 'node', id: 'api', label: 'API' })}>
        <Text>ask node</Text>
      </Pressable>
    ),
  };
});

describe('Ask about this on a surface', () => {
  it('a table row’s Ask gives the composer `About the row “…” (id) in the “title” table (id): ` and sends nothing', async () => {
    const onAsk = jest.fn();
    const onEvent = jest.fn();
    await render(<Surface surface={tableDetails} onEvent={onEvent} onAsk={onAsk} />);
    await fireEvent.press(screen.getByLabelText('Ask about row Alpha'));
    expect(onAsk).toHaveBeenCalledTimes(1);
    expect(onAsk).toHaveBeenCalledWith('About the row “Alpha” (a) in the “Options” table (options): ');
    expect(onEvent).not.toHaveBeenCalled();
    // The row is not selected by asking.
    expect(screen.getByLabelText('Select Alpha').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('every row has its Ask, also on a read-only table', async () => {
    await render(<Surface surface={tableDetails} onAsk={jest.fn()} />);
    expect(screen.getAllByLabelText(/^Ask about row /)).toHaveLength(3);
  });

  it('without onAsk there is no Ask button', async () => {
    await render(<Surface surface={tableDetails} onEvent={jest.fn()} />);
    expect(screen.queryByLabelText(/^Ask about row /)).toBeNull();
  });

  it('a closed surface still takes questions', async () => {
    const onAsk = jest.fn();
    await render(<Surface surface={{ ...tableDetails, closed: true }} onAsk={onAsk} />);
    await fireEvent.press(screen.getByLabelText('Ask about row Beta'));
    expect(onAsk).toHaveBeenCalledWith('About the row “Beta” (b) in the “Options” table (options): ');
  });

  it('asking from full screen closes it, so the composer shows', async () => {
    const onAsk = jest.fn();
    await render(<Surface surface={diagramDetails} onAsk={onAsk} />);
    await fireEvent.press(screen.getByLabelText('Open Architecture full screen'));
    expect(screen.getByLabelText('Close full screen')).toBeTruthy();
    const asks = screen.getAllByText('ask node');
    await fireEvent.press(asks[asks.length - 1]);
    expect(onAsk).toHaveBeenCalledWith(`About “API” (api) in the “Architecture” diagram (${diagramDetails.id}): `);
    expect(screen.queryByLabelText('Close full screen')).toBeNull();
  });
});
