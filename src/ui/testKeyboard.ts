import { act } from '@testing-library/react-native';
import { AppState, Dimensions, Keyboard, Platform, ScrollView, View, type AppStateStatus, type EmitterSubscription, type KeyboardEventName, type KeyboardMetrics } from 'react-native';

type Os = 'ios' | 'android';
type Listener = (event: unknown) => void;

export interface FakeKeyboard {
  /**
   * The keyboard docked at the window's bottom, `height` tall (0 for an empty frame, as iPad's
   * floating keyboard reports), announced by `event` (by default the platform's usual one.
   */
  show(height: number, event?: KeyboardEventName): Promise<void>;
  hide(): Promise<void>;
  behind(height: number | null): void;
  restore(): void;
}

export interface FakeKeyboardOptions {
  window?: { width: number; height: number };
}

export function fakeKeyboard(os: Os, options: FakeKeyboardOptions = {}): FakeKeyboard {
  const was = Platform.OS;
  Platform.OS = os;
  const realGet = Dimensions.get.bind(Dimensions);
  const sized = options.window;
  const dimensions = sized
    ? jest.spyOn(Dimensions, 'get').mockImplementation((dim) => (dim === 'window' || dim === 'screen' ? { ...realGet(dim), ...sized } : realGet(dim)))
    : null;
  const listeners = new Map<string, Set<Listener>>();
  const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: KeyboardEventName, fn: Listener) => {
    const set = listeners.get(event) ?? new Set<Listener>();
    set.add(fn);
    listeners.set(event, set);
    return { remove: () => set.delete(fn) } as unknown as EmitterSubscription;
  }) as unknown as typeof Keyboard.addListener);
  const emit = async (event: KeyboardEventName, payload: unknown) => {
    await act(async () => {
      for (const fn of [...(listeners.get(event) ?? [])]) fn(payload);
    });
  };
  const window = Dimensions.get('window');
  let metrics: KeyboardMetrics | undefined;
  const visible = jest.spyOn(Keyboard, 'isVisible').mockImplementation(() => metrics != null);
  const measured = jest.spyOn(Keyboard, 'metrics').mockImplementation(() => metrics);
  const frame = (height: number): KeyboardMetrics => (height > 0 ? { screenX: 0, screenY: window.height - height, width: window.width, height } : { screenX: 0, screenY: 0, width: 0, height: 0 });
  return {
    show: (height, event) => {
      const endCoordinates = frame(height);
      metrics = endCoordinates;
      const name = event ?? (os === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow');
      return emit(name, { duration: 0, easing: os === 'ios' ? 'keyboard' : 'linear', endCoordinates });
    },
    hide: () => {
      const endCoordinates = { screenX: 0, screenY: window.height, width: window.width, height: 0 };
      metrics = undefined;
      return os === 'ios'
        ? emit('keyboardWillHide', { duration: 0, easing: 'keyboard', endCoordinates })
        : emit('keyboardDidHide', { duration: 0, easing: 'linear', endCoordinates });
    },
    behind: (height) => {
      metrics = height == null ? undefined : frame(height);
    },
    restore: () => {
      spy.mockRestore();
      visible.mockRestore();
      measured.mockRestore();
      dimensions?.mockRestore();
      Platform.OS = was;
    },
  };
}

export interface FakeAppState {
  set(state: AppStateStatus): Promise<void>;
  restore(): void;
}

export function fakeAppState(): FakeAppState {
  const listeners = new Set<(state: AppStateStatus) => void>();
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((event: string, fn: (state: AppStateStatus) => void) => {
    if (event === 'change') listeners.add(fn);
    return { remove: () => listeners.delete(fn) } as unknown as ReturnType<typeof AppState.addEventListener>;
  }) as unknown as typeof AppState.addEventListener);
  return {
    set: async (state) => {
      await act(async () => {
        for (const fn of [...listeners]) fn(state);
      });
    },
    restore: () => spy.mockRestore(),
  };
}

/**
 * Every measured box reports this frame in the window (`measureInWindow`), as a window the system
 * already shrank for the keyboard would.
 */
export function boxesInWindow(y: number, height: number): () => void {
  type Measured = { measureInWindow(cb: (x: number, y: number, w: number, h: number) => void): void };
  const spies = [View.prototype, ScrollView.prototype].map((proto) =>
    jest.spyOn(proto as unknown as Measured, 'measureInWindow').mockImplementation((cb) => cb(0, y, Dimensions.get('window').width, height)),
  );
  return () => spies.forEach((spy) => spy.mockRestore());
}
