import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { lastWebView, pageMessage } from '../../testing/webviewMock';
import { applyAppearance, DEFAULT_APPEARANCE } from '../../theme/appearance';
import { SettingsPageScreen } from '../SettingsScreen';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));

const HIDDEN = { includeHiddenElements: true };

afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

async function about() {
  const store = await MachineStore.load(new MemoryStorage());
  await render(
    <FleetProvider fleet={new Fleet({ store, transport: new FakeTransport() })}>
      <SettingsPageScreen page="about" demo={false} />
    </FleetProvider>,
  );
}

const settingsOf = () => JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(lastWebView().props.source.html)![1]);

describe('About’s scene check', () => {
  it('is off by default: no scene and no overlay', async () => {
    await about();
    expect(screen.queryByTestId('scene-backdrop', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('scene-check')).toBeNull();
    expect(screen.queryByText('Scene check')).toBeNull();
  });

  it('a long press on the version shows the scene with its name and reported cost, and another hides it', async () => {
    await about();
    await act(async () => fireEvent(screen.getByTestId('about-version'), 'longPress'));
    expect(screen.getByTestId('scene-backdrop', HIDDEN)).toBeTruthy();
    expect(settingsOf().name).toBe('aurora');
    expect(screen.getByText('Scene check')).toBeTruthy();
    expect(screen.getByText('aurora: waiting for its first frame')).toBeTruthy();
    await act(async () => pageMessage({ type: 'ready', scene: 'aurora' }));
    await act(async () => pageMessage({ type: 'stats', frames: 20, average: 2.5, worst: 7.25, totalAverage: 42.5, totalWorst: 51, interval: 62.5 }));
    // The scene's frame as the desktop times it, then the page thread's total with the painting (a developer line, in English).
    expect(screen.getByText('aurora: average 2.5 ms, worst 7.25 ms, a frame every 62.5 ms')).toBeTruthy();
    expect(screen.getByText('with painting: average 42.5 ms, worst 51 ms')).toBeTruthy();
    await act(async () => fireEvent(screen.getByTestId('about-version'), 'longPress'));
    expect(screen.queryByTestId('scene-backdrop', HIDDEN)).toBeNull();
    expect(screen.queryByText('Scene check')).toBeNull();
  });

  it('shows a stopped scene’s error and moves to the next scene', async () => {
    await about();
    await act(async () => fireEvent(screen.getByTestId('about-version'), 'longPress'));
    await act(async () => pageMessage({ type: 'error', message: 'Error: broken' }));
    expect(screen.getByText('aurora stopped: Error: broken')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText('Next scene')));
    expect(settingsOf().name).toBe('petals');
    expect(screen.getByText('petals: waiting for its first frame')).toBeTruthy();
  });

  it('compares the cell scales live on the same scene: the Appearance setting first, then the others, kept across scenes', async () => {
    await about();
    await act(async () => fireEvent(screen.getByTestId('about-version'), 'longPress'));
    expect(settingsOf().cellScale).toBe('middle');
    expect(screen.getByLabelText('Cell scale middle').props.accessibilityState).toMatchObject({ selected: true });
    await act(async () => pageMessage({ type: 'ready', scene: 'aurora' }));
    await act(async () => pageMessage({ type: 'stats', frames: 20, average: 2.5, worst: 7.25, totalAverage: 42.5, totalWorst: 51, interval: 62.5 }));
    await act(async () => fireEvent.press(screen.getByLabelText('Cell scale fixed22')));
    expect(screen.queryByText('with painting: average 42.5 ms, worst 51 ms')).toBeNull();
    expect(settingsOf()).toMatchObject({ name: 'aurora', cellScale: 'fixed22' });
    expect(screen.getByLabelText('Cell scale fixed22').props.accessibilityState).toMatchObject({ selected: true });
    // A new page: its own cost, not the last scale's.
    expect(screen.getByText('aurora: waiting for its first frame')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByLabelText('Cell scale desktop')));
    expect(settingsOf()).toMatchObject({ name: 'aurora', cellScale: 'desktop' });
    await act(async () => fireEvent.press(screen.getByLabelText('Next scene')));
    expect(settingsOf()).toMatchObject({ name: 'petals', cellScale: 'desktop' });
  });

  it('starts at the scale chosen in Appearance', async () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, sceneScale: 'desktop' });
    await about();
    await act(async () => fireEvent(screen.getByTestId('about-version'), 'longPress'));
    expect(settingsOf().cellScale).toBe('desktop');
    expect(screen.getByLabelText('Cell scale desktop').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('after a scale switch, the rebuilt page’s stats are shown even when its load start comes after its ready', async () => {
    await about();
    await act(async () => fireEvent(screen.getByTestId('about-version'), 'longPress'));
    await act(async () => pageMessage({ type: 'ready', scene: 'aurora' }));
    await act(async () => pageMessage({ type: 'stats', frames: 20, average: 2.5, worst: 7.25, totalAverage: 42.5, totalWorst: 51, interval: 62.5 }));
    await act(async () => fireEvent.press(screen.getByLabelText('Cell scale desktop')));
    expect(screen.getByText('aurora: waiting for its first frame')).toBeTruthy();
    // react-native-webview 14 sends the page's messages and its load start on different channels: the ready may come first.
    await act(async () => pageMessage({ type: 'ready', scene: 'aurora' }));
    await act(async () => lastWebView().props.onLoadStart());
    await act(async () => pageMessage({ type: 'stats', frames: 12, average: 3.5, worst: 9, totalAverage: 44, totalWorst: 60, interval: 1100 }));
    expect(screen.getByText('aurora: average 3.5 ms, worst 9 ms, a frame every 1100 ms')).toBeTruthy();
    expect(screen.getByText('with painting: average 44 ms, worst 60 ms')).toBeTruthy();
    expect(screen.queryByText('aurora: waiting for its first frame')).toBeNull();
  });
});
