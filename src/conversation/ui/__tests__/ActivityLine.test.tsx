import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet, Text, type TextStyle } from 'react-native';

import { ActivityLine } from '../ActivityLine';

const flat = (style: unknown) => StyleSheet.flatten(style as TextStyle) as TextStyle;
const line = (over: Partial<Parameters<typeof ActivityLine>[0]> = {}) => (
  <ActivityLine working stopping={false} startedAt={Date.now() - 24_000} phase={null} tool={null} queued={2} status={<Text>status</Text>} collapse onSendNow={() => undefined} {...over} />
);

describe('the composer’s status bar with little room', () => {
  it('drops what does not fit whole to a row out of sight, instead of cutting it', async () => {
    await render(line());
    const left = flat(screen.getByTestId('activity-now').props.style);
    expect(left).toMatchObject({ flexWrap: 'wrap', overflow: 'hidden', flex: 1 });
    expect(left.height).toBe(flat(screen.getByTestId('activity-row').props.style).height);
    for (const id of ['activity-clock', 'activity-word']) expect(flat(screen.getByTestId(id).props.style)).toMatchObject({ height: left.height, flexShrink: 0 });
    expect(within(screen.getByTestId('activity-word')).getByText('✿ working…')).toBeTruthy();
    expect(screen.getByText('2 queued')).toBeTruthy();
  });

  it('keeps the place before the word when there is no clock, so the word can still drop', async () => {
    await render(line({ startedAt: null }));
    expect(flat(screen.getByTestId('activity-clock').props.style)).toMatchObject({ minWidth: 1 });
  });

  it('gives the tool the room left beside the word, where its end is shortened', async () => {
    await render(line({ phase: 'exploring', tool: 'Read src/a/very/long/path.ts' }));
    const tool = screen.getByText('Read src/a/very/long/path.ts');
    expect(tool.props.numberOfLines).toBe(1);
    expect(flat(screen.getByTestId('activity-tool').props.style)).toMatchObject({ flex: 1, minWidth: 0 });
  });
});
