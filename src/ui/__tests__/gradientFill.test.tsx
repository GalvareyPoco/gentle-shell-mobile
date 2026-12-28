import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { TranscriptList } from '../../conversation/ui/TranscriptList';
import { Button } from '../common';

jest.mock('react-native-svg', () => {
  const actual = jest.requireActual('react-native-svg');
  const { View } = jest.requireActual('react-native');
  const { createElement } = jest.requireActual('react');
  const seen = (testID: string) => (props: object) => createElement(View, { ...props, testID });
  return { __esModule: true, ...actual, default: seen('paint'), Rect: seen('paint-shape') };
});

const lay = (width: number, height: number) => act(async () => void fireEvent(screen.getByTestId('gradient'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height } } }));
const sizes = () => ['paint', 'paint-shape'].map((id) => screen.getByTestId(id).props).map(({ width, height }) => [width, height]);

it('uses the mocked drawing', () => {
  expect([Svg, Rect].every((part) => typeof part === 'function')).toBe(true);
});

it('the primary button’s gradient covers it after its label changes', async () => {
  const view = await render(<Button kind="primary" label="Send" onPress={() => undefined} />);
  await lay(65, 38);
  expect(sizes()).toEqual([[65, 38], [65, 38]]);
  await view.rerender(<Button kind="primary" label="Answer" onPress={() => undefined} />);
  await lay(83, 38);
  expect(sizes()).toEqual([[83, 38], [83, 38]]);
  expect(StyleSheet.flatten(screen.getByTestId('gradient').props.style)).toMatchObject({ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 });
});

it('the fade at the transcript’s end covers it after the screen changes width', async () => {
  await render(<TranscriptList items={[]} history={{ status: 'complete' } as never} onOlder={() => undefined} onRetryHistory={() => undefined} />);
  await lay(400, 44);
  await lay(840, 44);
  expect(sizes()).toEqual([[840, 44], [840, 44]]);
});
