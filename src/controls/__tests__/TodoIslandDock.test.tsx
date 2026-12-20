import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { ToolItem } from '../../conversation/types';
import { TodoIsland } from '../TodoIsland';

// The agent's plan: its latest `todo` call's tasks (conversation/plan.ts `selectPlan`).
const tasks = [
  { title: 'Plan', status: 'done' },
  { title: 'Build', status: 'in_progress' },
];
const todo: ToolItem = { kind: 'tool', key: 'tool-t', callId: 't', name: 'todo', args: {}, status: 'done', output: '', images: [], details: { gentleTodo: { tasks } }, durationMs: null };

async function laidOut(width: number) {
  await render(<TodoIsland items={[todo]} />);
  await act(async () => {
    fireEvent(screen.getByTestId('todo-layer'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 700 } } });
  });
  return StyleSheet.flatten(screen.getByTestId('todo-slot').props.style);
}

describe('where the island sits', () => {
  it('docks at the top right, 24 from the edge, on a pane of 800 or more', async () => {
    const slot = await laidOut(1024);
    expect(slot.alignItems).toBe('flex-end');
    expect(slot.paddingRight).toBe(24);
    expect(screen.getByText('1/2')).toBeTruthy();
  });

  it('docks from exactly 800', async () => {
    const slot = await laidOut(800);
    expect(slot.alignItems).toBe('flex-end');
    expect(slot.paddingRight).toBe(24);
  });

  it('stays centered on a narrower pane', async () => {
    const slot = await laidOut(799);
    expect(slot.alignItems).toBe('center');
    expect(slot.paddingRight ?? 0).toBe(0);
  });

  it('stays centered on a phone', async () => {
    const slot = await laidOut(412);
    expect(slot.alignItems).toBe('center');
    expect(slot.paddingRight ?? 0).toBe(0);
  });
});
