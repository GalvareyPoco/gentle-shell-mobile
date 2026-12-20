import { loadAppIconModule, type GentleAppIconModule } from '../../modules/gentle-app-icon';
import list from '../../assets/icons/variants.json';
import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import type { PiTheme } from './gentlemanCute';
import { parseTheme } from './palette';
import { themeNamed } from './themes';

export interface IconVariant {
  /** The launcher alias's and the iOS icon's name. */
  id: string;
  theme: string;
  /** The rose (a plain theme) or a scene's subject (an animated one). */
  kind: 'rose' | 'scene';
  /** `rose`, or the scene's name. */
  subject: string;
  /** The theme's background and accent, `#rrggbb` in lower case. */
  bg: string;
  accent: string;
}

export const ICON_VARIANTS: readonly IconVariant[] = list.variants as IconVariant[];

/** Gentleman-Cute's rose: the app's own icon. */
export const DEFAULT_ICON: string = list.default;

const byTheme = new Map(ICON_VARIANTS.map((v) => [v.theme, v]));
const fallback = ICON_VARIANTS.find((v) => v.id === DEFAULT_ICON)!;
const roses = ICON_VARIANTS.filter((v) => v.kind === 'rose');

const channels = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const distance = (a: string, b: string) => {
  const [x, y] = [channels(a), channels(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

/** A theme file's variant: its own, else the rose of the built-in nearest in background and accent. */
export function iconVariantForTheme(file: PiTheme): IconVariant {
  const own = byTheme.get(file.name);
  if (own) return own;
  const roles = parseTheme(file);
  let best = fallback;
  let bestDistance = Infinity;
  for (const rose of roses) {
    const d = distance(roles.bg, rose.bg) + distance(roles.accent, rose.accent);
    if (d < bestDistance) {
      best = rose;
      bestDistance = d;
    }
  }
  return best;
}

/** A theme's variant by its name; an unknown name has the default. */
export function iconVariantFor(theme: string): IconVariant {
  const own = byTheme.get(theme);
  if (own) return own;
  const file = themeNamed(theme);
  return file ? iconVariantForTheme(file) : fallback;
}

/** The icon as the follower sees it: a variant's id. */
export interface AppIconNative {
  current(): Promise<string>;
  set(id: string): Promise<void>;
}

/** How long a theme choice must hold before iOS is asked (its alert follows every change). */
export const ICON_DEBOUNCE_MS = 1500;

const ALL_IDS = ICON_VARIANTS.map((v) => v.id);

export function iconNativeFrom(platform: string, module: GentleAppIconModule | null): AppIconNative | null {
  if (!module || (platform !== 'ios' && platform !== 'android')) return null;
  const ios = platform === 'ios';
  return {
    current: async () => (await module.current(ALL_IDS)) ?? DEFAULT_ICON,
    set: (id) => module.setIcon(ios && id === DEFAULT_ICON ? null : id, ALL_IDS),
  };
}

/** This device's native module, when the app was built with it. */
export function appIconNative(platform: string): AppIconNative | null {
  return iconNativeFrom(platform, loadAppIconModule());
}

export interface IconFollowerOptions {
  platform: 'ios' | 'android';
  native: AppIconNative | null;
  /** The applied theme's name, and its changes (any redraw; only a new name counts). */
  theme(): string;
  subscribeTheme(listener: () => void): () => void;
  /** "Match the app icon to the theme", and its changes. */
  enabled(): boolean;
  subscribeEnabled(listener: () => void): () => void;
  /** React Native's AppState: 'active', 'inactive' or 'background'. */
  appState(): string;
  subscribeAppState(listener: (state: string) => void): () => void;
  /** The iOS wait's timer (default the system's). */
  clock?: Clock;
}

/** Keep the app icon on the theme's variant, by the platform's rules above; returns the stop. */
export function followThemeIcon(o: IconFollowerOptions): () => void {
  const { native } = o;
  if (!native) return () => undefined;
  let theme = o.theme();
  let enabled = o.enabled();
  // Android: whether the icon may differ from the wanted one (checked at the next background).
  let dirty = o.platform === 'android';
  // iOS: the settled choice waits for the app to come to the front.
  let waiting = false;
  const clock = o.clock ?? systemClock;
  let timer: TimerHandle | null = null;
  let busy: Promise<void> = Promise.resolve();

  const wanted = () => (enabled ? iconVariantFor(theme).id : DEFAULT_ICON);
  // One switch at a time, each reading the icon it finds; a failure is dropped and the next change tries again.
  const apply = () => {
    busy = busy.then(async () => {
      try {
        const id = wanted();
        if ((await native.current()) !== id) await native.set(id);
      } catch {
        // Refused (an iOS alert dismissed, an alias missing in this build): the icon stays as it is.
      }
    });
  };

  const changed = () => {
    if (o.platform === 'android') {
      dirty = true;
      return;
    }
    if (timer) clock.clearTimeout(timer);
    timer = clock.setTimeout(() => {
      timer = null;
      if (o.appState() === 'active') apply();
      else waiting = true;
    }, ICON_DEBOUNCE_MS);
  };

  const stops = [
    o.subscribeTheme(() => {
      const next = o.theme();
      if (next === theme) return;
      theme = next;
      if (enabled) changed();
    }),
    o.subscribeEnabled(() => {
      const next = o.enabled();
      if (next === enabled) return;
      enabled = next;
      changed();
    }),
    o.subscribeAppState((state) => {
      if (o.platform === 'android' && state === 'background' && dirty) {
        dirty = false;
        apply();
      } else if (o.platform === 'ios' && state === 'active' && waiting) {
        waiting = false;
        apply();
      }
    }),
  ];
  return () => {
    if (timer) clock.clearTimeout(timer);
    for (const stop of stops) stop();
  };
}
