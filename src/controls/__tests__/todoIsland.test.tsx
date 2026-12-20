import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { ToolItem } from '../../conversation/types';
import { TodoIsland } from '../TodoIsland';

const tasks = Array.from({ length: 12 }, (_, i) => ({ title: `Task ${i + 1}`, status: i < 3 ? 'done' : 'pending' }));
const todo: ToolItem = { kind: 'tool', key: 'tool-t', callId: 't', name: 'todo', args: {}, status: 'done', output: '', images: [], details: { gentleTodo: { tasks } }, durationMs: null };

const layout = (width: number, height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });

it('unfolded in a pane the keyboard shortened, its list fits under the pill', async () => {
  await render(<TodoIsland items={[todo]} />);
  await fireEvent(screen.getByTestId('todo-layer'), 'layout', layout(360, 200));
  await fireEvent.press(screen.getByLabelText('Show tasks'));
  const body = StyleSheet.flatten(screen.getByTestId('todo-body').props.style) as { height: number };
  // 200 − the pill's top 10, the pill 36, its 2 px border and 12 of air below.
  expect(body.height).toBe(140);
});

it('in a tall pane it keeps the desktop’s 288', async () => {
  await render(<TodoIsland items={[todo]} />);
  await fireEvent(screen.getByTestId('todo-layer'), 'layout', layout(360, 800));
  await fireEvent.press(screen.getByLabelText('Show tasks'));
  const body = StyleSheet.flatten(screen.getByTestId('todo-body').props.style) as { height: number };
  expect(body.height).toBe(288);
});
