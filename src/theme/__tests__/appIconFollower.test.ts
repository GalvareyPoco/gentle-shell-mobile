import { DEFAULT_ICON, followThemeIcon, iconNativeFrom, ICON_DEBOUNCE_MS, ICON_VARIANTS, type AppIconNative } from '../appIcon';
import { FakeClock } from '../../testing/fakeClock';
import { flush } from '../../testing/relayHarness';

class Fake {
  theme = 'Gentleman-Cute';
  enabled = true;
  state = 'active';
  icon = DEFAULT_ICON;
  sets: string[] = [];
  private themeListeners = new Set<() => void>();
  private enabledListeners = new Set<() => void>();
  private stateListeners = new Set<(state: string) => void>();
  native: AppIconNative = {
    current: async () => this.icon,
    set: async (id) => {
      this.sets.push(id);
      this.icon = id;
    },
  };

  clock = new FakeClock();

  follow(platform: 'ios' | 'android', native: AppIconNative | null = this.native, clock: FakeClock | null = this.clock) {
    return followThemeIcon({
      platform,
      native,
      clock: clock ?? undefined,
      theme: () => this.theme,
      subscribeTheme: (l) => (this.themeListeners.add(l), () => void this.themeListeners.delete(l)),
      enabled: () => this.enabled,
      subscribeEnabled: (l) => (this.enabledListeners.add(l), () => void this.enabledListeners.delete(l)),
      appState: () => this.state,
      subscribeAppState: (l) => (this.stateListeners.add(l), () => void this.stateListeners.delete(l)),
    });
  }

  pickTheme(name: string) {
    this.theme = name;
    for (const l of [...this.themeListeners]) l();
  }
  /** A redraw that is not a theme change (a size, a font). */
  redraw() {
    for (const l of [...this.themeListeners]) l();
  }
  setEnabled(on: boolean) {
    this.enabled = on;
    for (const l of [...this.enabledListeners]) l();
  }
  go(state: string) {
    this.state = state;
    for (const l of [...this.stateListeners]) l(state);
  }
  listening() {
    return this.themeListeners.size + this.enabledListeners.size + this.stateListeners.size;
  }
}


describe('on iOS', () => {
  it('changes nothing at start, even when the stored theme has another icon (the alert only follows a choice)', async () => {
    const f = new Fake();
    f.theme = 'Koi Pond';
    f.follow('ios');
    f.clock.advance(10 * ICON_DEBOUNCE_MS);
    await flush();
    expect(f.sets).toEqual([]);
  });

  it('switches once the choice settles: two quick theme changes are one switch, to the last', async () => {
    const f = new Fake();
    f.follow('ios');
    f.pickTheme('Koi Pond');
    f.clock.advance(ICON_DEBOUNCE_MS - 1);
    f.pickTheme('Panda');
    f.clock.advance(ICON_DEBOUNCE_MS - 1);
    await flush();
    expect(f.sets).toEqual([]);
    f.clock.advance(1);
    await flush();
    expect(f.sets).toEqual(['panda']);
  });

  it('ignores a redraw that keeps the theme, and a change back to the icon it already has', async () => {
    const f = new Fake();
    f.follow('ios');
    f.redraw();
    f.clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    f.pickTheme('Koi Pond');
    f.pickTheme('Gentleman-Cute');
    f.clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    expect(f.sets).toEqual([]);
  });

  it('waits for the app to come back to the front when the choice settles in the background', async () => {
    const f = new Fake();
    f.follow('ios');
    f.pickTheme('Jellyfish');
    f.go('background');
    f.clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    expect(f.sets).toEqual([]);
    f.go('active');
    await flush();
    expect(f.sets).toEqual(['jellyfish']);
  });

  it('with the setting off, a theme change leaves the icon; turning it off goes back to the rose, on again follows the theme', async () => {
    const f = new Fake();
    f.follow('ios');
    f.pickTheme('Koi Pond');
    f.clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    f.setEnabled(false);
    f.clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    expect(f.sets).toEqual(['koi_pond', DEFAULT_ICON]);
    f.pickTheme('Panda');
    f.clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    expect(f.sets).toEqual(['koi_pond', DEFAULT_ICON]);
    f.setEnabled(true);
    f.clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    expect(f.sets).toEqual(['koi_pond', DEFAULT_ICON, 'panda']);
  });
});

describe('on Android', () => {
  it('never switches while the app is in use; it switches when the app goes to the background', async () => {
    const f = new Fake();
    f.follow('android');
    f.pickTheme('Koi Pond');
    f.clock.advance(60_000);
    await flush();
    expect(f.sets).toEqual([]);
    f.go('inactive');
    await flush();
    expect(f.sets).toEqual([]);
    f.go('background');
    await flush();
    expect(f.sets).toEqual(['koi_pond']);
    f.go('active');
    f.go('background');
    await flush();
    expect(f.sets).toEqual(['koi_pond']);
  });

  it('switches to the last theme picked before leaving', async () => {
    const f = new Fake();
    f.follow('android');
    f.pickTheme('Koi Pond');
    f.pickTheme('Lantern Night');
    f.go('background');
    await flush();
    expect(f.sets).toEqual(['lantern_night']);
  });

  it('brings the icon in line with the stored theme at the next background (a switch missed when the app was closed)', async () => {
    const f = new Fake();
    f.theme = 'Panda';
    f.follow('android');
    f.go('background');
    await flush();
    expect(f.sets).toEqual(['panda']);
  });

  it('with the setting off, keeps the rose whatever the theme', async () => {
    const f = new Fake();
    f.enabled = false;
    f.follow('android');
    f.pickTheme('Koi Pond');
    f.go('background');
    await flush();
    expect(f.sets).toEqual([]);
    f.go('active');
    f.setEnabled(true);
    f.go('background');
    await flush();
    expect(f.sets).toEqual(['koi_pond']);
  });
});

describe('without the native module (tests, web, a build without it)', () => {
  it('does nothing and listens to nothing', () => {
    const f = new Fake();
    const stop = f.follow('android', null);
    expect(f.listening()).toBe(0);
    stop();
  });

  it('without a clock, waits on the system’s timers, and stopping drops the wait', () => {
    const set = jest.spyOn(globalThis, 'setTimeout');
    const clear = jest.spyOn(globalThis, 'clearTimeout');
    try {
      const f = new Fake();
      const stop = f.follow('ios', f.native, null);
      f.pickTheme('Koi Pond');
      expect(set).toHaveBeenCalledWith(expect.any(Function), ICON_DEBOUNCE_MS);
      const timer = set.mock.results.at(-1)!.value;
      stop();
      expect(clear).toHaveBeenCalledWith(timer);
    } finally {
      set.mockRestore();
      clear.mockRestore();
    }
  });

  it('stops listening when stopped', () => {
    const f = new Fake();
    const stop = f.follow('ios');
    expect(f.listening()).toBeGreaterThan(0);
    stop();
    expect(f.listening()).toBe(0);
  });

  it('a failed switch is dropped quietly and tried again at the next change', async () => {
    const f = new Fake();
    let fail = true;
    const native: AppIconNative = {
      current: async () => f.icon,
      set: async (id) => {
        if (fail) throw new Error('refused');
        f.sets.push(id);
      },
    };
    f.follow('ios', native);
    f.pickTheme('Koi Pond');
    f.clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    fail = false;
    f.pickTheme('Panda');
    f.clock.advance(ICON_DEBOUNCE_MS);
    await flush();
    expect(f.sets).toEqual(['panda']);
  });
});

describe('the native module’s names', () => {
  const ids = ICON_VARIANTS.map((v) => v.id);

  it('on iOS the default is the primary icon (no alternate name)', async () => {
    const calls: unknown[][] = [];
    const native = iconNativeFrom('ios', {
      current: async () => null,
      setIcon: async (...args: unknown[]) => void calls.push(args),
    })!;
    await expect(native.current()).resolves.toBe(DEFAULT_ICON);
    await native.set(DEFAULT_ICON);
    await native.set('koi_pond');
    expect(calls).toEqual([
      [null, ids],
      ['koi_pond', ids],
    ]);
  });

  it('on Android every variant is an alias, the default included', async () => {
    const calls: unknown[][] = [];
    const native = iconNativeFrom('android', {
      current: async () => 'panda',
      setIcon: async (...args: unknown[]) => void calls.push(args),
    })!;
    await expect(native.current()).resolves.toBe('panda');
    await native.set(DEFAULT_ICON);
    expect(calls).toEqual([[DEFAULT_ICON, ids]]);
  });

  it('none without the module, or on another platform', () => {
    expect(iconNativeFrom('ios', null)).toBeNull();
    expect(iconNativeFrom('web', { current: async () => null, setIcon: async () => undefined })).toBeNull();
  });
});
