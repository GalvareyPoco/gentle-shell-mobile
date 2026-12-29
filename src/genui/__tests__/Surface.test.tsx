import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { Surface } from '../Surface';
import { ALL_DETAILS, checklistDetails, diagramDetails, formDetails, tableDetails } from '../../testing/genui/fixtures';

describe('Surface', () => {
  it('shows an error card for an unknown kind', async () => {
    await render(<Surface surface={{ id: 'x', kind: 'piano', spec: {} }} />);
    expect(screen.getByText('This surface could not be shown.')).toBeTruthy();
    expect(screen.getByText('Unknown surface kind "piano".')).toBeTruthy();
  });

  it('shows an error card for a malformed spec', async () => {
    await render(<Surface surface={{ id: 'x', kind: 'table', spec: { rows: [] } }} />);
    expect(screen.getByText('The table spec needs a "columns" list.')).toBeTruthy();
  });

  it.each(ALL_DETAILS.map((d) => [d.kind, d] as const))('draws a %s with its kind and title', async (_kind, details) => {
    await render(<Surface surface={details} onEvent={jest.fn()} />);
    expect(screen.getByText(details.title)).toBeTruthy();
    expect(screen.queryByText('This surface could not be shown.')).toBeNull();
  });

  it('names the kind, and the kind stands in for a missing title', async () => {
    await render(<Surface surface={{ ...tableDetails, title: '' }} />);
    expect(screen.getAllByText('Table')).toHaveLength(2);
  });

  it('opens a wide kind full screen and closes it again', async () => {
    await render(<Surface surface={diagramDetails} />);
    await fireEvent.press(screen.getByLabelText('Open Architecture full screen'));
    expect(screen.getByLabelText('Close full screen')).toBeTruthy();
    expect(screen.getByLabelText('Fit to screen')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Close full screen'));
    expect(screen.queryByLabelText('Close full screen')).toBeNull();
  });

  it('has no full screen toggle for a narrow kind', async () => {
    await render(<Surface surface={tableDetails} />);
    expect(screen.queryByLabelText(/full screen/)).toBeNull();
  });

  it('pads the full-screen view by the safe area insets', async () => {
    await render(
      <SafeAreaInsetsContext.Provider value={{ top: 24, bottom: 16, left: 0, right: 0 }}>
        <Surface surface={diagramDetails} />
      </SafeAreaInsetsContext.Provider>,
    );
    await fireEvent.press(screen.getByLabelText('Open Architecture full screen'));
    const sheet = screen.getByTestId('genui-full-screen');
    expect(sheet).toHaveStyle({ paddingTop: 24, paddingBottom: 16 });
  });

  describe("under the parent's send state", () => {
    it('locks while sending and waiting and says so once', async () => {
      const onEvent = jest.fn();
      await render(<Surface surface={checklistDetails} onEvent={onEvent} status={{ state: 'sending' }} />);
      expect(screen.getByText('Sending…')).toBeTruthy();
      await render(<Surface surface={checklistDetails} onEvent={onEvent} status={{ state: 'waiting' }} />);
      expect(screen.getAllByText('Sent · waiting for the agent')).toHaveLength(1);
      await render(<Surface surface={formDetails} onEvent={onEvent} status={{ state: 'waiting' }} />);
      expect(screen.getByText('Submitted')).toBeTruthy();
    });

    it('shows a failure with Retry, and gives the controls back', async () => {
      const onRetry = jest.fn();
      const onEvent = jest.fn();
      await render(<Surface surface={formDetails} onEvent={onEvent} status={{ state: 'failed', error: 'Not sent: offline' }} onRetry={onRetry} />);
      expect(screen.getByText('Not sent: offline')).toBeTruthy();
      await fireEvent.press(screen.getByLabelText('Retry sending'));
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Create')).toBeTruthy();
    });
  });
});
