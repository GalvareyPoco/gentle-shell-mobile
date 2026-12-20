import { AppState } from 'react-native';

import { MemoryStorage } from '../../machines/store';
import { DEFAULT_ICON, ICON_DEBOUNCE_MS } from '../appIcon';
import { APPEARANCE_KEY, setAppearance, startWithTheme } from '../appearance';
import { FakeClock } from '../../testing/fakeClock';
import { flush } from '../../testing/relayHarness';

const mockShown: { id: string | null; calls: (string | null)[] } = { id: null, calls: [] };
const mockModule = {
  current: async (): Promise<string | null> => mockShown.id,
  setIcon: async (id: string | null): Promise<void> => {
    mockShown.calls.push(id);
    mockShown.id = id;
  },
};
jest.mock('../../../modules/gentle-app-icon', () => ({ loadAppIconModule: () => mockModule }));

it('on iOS: nothing at start, the picked theme once it settles, the primary icon when turned off', async () => {
  const clock = new FakeClock();
  // React Native's Jest setup leaves AppState's state a mock: the app is in front.
  const state = Object.getOwnPropertyDescriptor(AppState, 'currentState');
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  try {
    const storage = new MemoryStorage();
    await storage.setItem(APPEARANCE_KEY, JSON.stringify({ version: 2, theme: 'Panda' }));
    await startWithTheme(storage, clock);
    clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    expect(mockShown.calls).toEqual([]);

    await setAppearance(storage, { theme: 'Koi Pond' });
    clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    expect(mockShown.calls).toEqual(['koi_pond']);

    await setAppearance(storage, { matchAppIcon: false });
    clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    // iOS's primary icon is the default rose: no alternate name.
    expect(mockShown.calls).toEqual(['koi_pond', null]);
    expect(DEFAULT_ICON).toBe('gentleman_cute');
    expect(JSON.parse((await storage.getItem(APPEARANCE_KEY))!)).toMatchObject({ theme: 'Koi Pond', matchAppIcon: false });
  } finally {
    if (state) Object.defineProperty(AppState, 'currentState', state);
  }
});
