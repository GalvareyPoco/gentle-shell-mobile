import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import { FakeClock } from '../../testing/fakeClock';
import { COPY_RESET_MS, CodeBlock } from '../CodeBlock';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));


describe('CodeBlock', () => {
  it('shows its language and copies the code; the feedback resets after 1600 ms', async () => {
    const clock = new FakeClock();
    await render(<CodeBlock lang="ts" code={'const a = 1;'} clock={clock} />);
    expect(screen.getByText('Ts')).toBeTruthy();
    expect(screen.getByText('const a = 1;')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Copy code'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('const a = 1;');
    expect(screen.getByLabelText('Copied')).toBeTruthy();

    expect(COPY_RESET_MS).toBe(1600);
    await act(async () => clock.advance(1599));
    expect(screen.getByLabelText('Copied')).toBeTruthy();
    await act(async () => clock.advance(1));
    expect(screen.getByLabelText('Copy code')).toBeTruthy();
    expect(screen.queryByLabelText('Copied')).toBeNull();
  });

  it('without a clock, the feedback resets on the system’s timers', async () => {
    const set = jest.spyOn(globalThis, 'setTimeout');
    try {
      await render(<CodeBlock lang="ts" code={'const a = 1;'} />);
      await fireEvent.press(screen.getByLabelText('Copy code'));
      expect(set).toHaveBeenCalledWith(expect.any(Function), COPY_RESET_MS);
    } finally {
      set.mockRestore();
    }
  });

  it('shows any code as it is, a mermaid source too (the markdown draws diagrams)', async () => {
    await render(<CodeBlock lang="mermaid" code={'graph TD\nA-->B'} />);
    expect(screen.getByText('Mermaid')).toBeTruthy();
    expect(screen.getByText('graph TD\nA-->B')).toBeTruthy();
  });
});
