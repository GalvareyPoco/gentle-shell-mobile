import { render, screen, waitFor } from '@testing-library/react-native';

const drawn: { bg: string; light: boolean }[] = [];

jest.mock('@react-native-async-storage/async-storage', () => {
  const data = new Map<string, string>([['gentle-shell-mobile/appearance/v1', JSON.stringify({ theme: 'Studio Light', interfaceSize: 100, panelBorders: 'neutral' })]]);
  return {
    __esModule: true,
    default: { getItem: async (key: string) => data.get(key) ?? null, setItem: async (key: string, value: string) => void data.set(key, value) },
  };
});

jest.mock('../../AppRoot', () => {
  const { colors } = jest.requireActual('../colors');
  const { current } = jest.requireActual('../appearance');
  const { Text: T } = jest.requireActual('react-native');
  return {
    AppRoot: () => {
      // What the app root's first draw reads.
      drawn.push({ bg: colors.bg, light: current.light });
      return <T>app root</T>;
    },
  };
});

describe('the entry point', () => {
  it('applies the stored appearance, then draws the app root in it', async () => {
    const App = (jest.requireActual('../../../App') as { default: () => React.JSX.Element | null }).default;
    await render(<App />);
    await waitFor(() => expect(screen.getByText('app root')).toBeTruthy());
    expect(drawn[0]).toEqual({ bg: '#F7F6F3', light: true });
  });
});
