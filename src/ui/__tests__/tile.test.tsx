import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Tile } from '../Tile';

it('is a button with its hint', async () => {
  const pressed = jest.fn();
  await render(<Tile icon="bot" label="Agent" hint="New agent tab" onPress={pressed} />);
  const tile = screen.getByRole('button', { name: 'Agent' });
  expect(tile.props.accessibilityHint).toBe('New agent tab');
  expect(StyleSheet.flatten(tile.props.style)).toMatchObject({ height: 34, flex: 1, borderRadius: 8 });
  await fireEvent.press(tile);
  expect(pressed).toHaveBeenCalledTimes(1);
});

it('with nothing to do is dimmed and off', async () => {
  await render(<Tile icon="bot" label="Agent" hint="New agent tab" onPress={null} />);
  const tile = screen.getByRole('button', { name: 'Agent' });
  expect(tile.props.accessibilityState).toMatchObject({ disabled: true });
  expect(StyleSheet.flatten(tile.props.style)).toMatchObject({ opacity: 0.45 });
});
