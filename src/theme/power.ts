import { useEffect, useState } from 'react';

import type { SceneMotion } from './appearance';

export type Power = 'plugged' | 'battery' | 'saving';

/** expo-battery's `BatteryState.UNPLUGGED`. */
const UNPLUGGED = 1;

/**
 * Saving power first; then a battery that is unplugged; anything else (charging, full, unknown) is
 * plugged in.
 */
export function powerOf(state: { batteryState?: unknown; lowPowerMode?: unknown } | null | undefined): Power {
  if (!state || typeof state !== 'object') return 'plugged';
  if (state.lowPowerMode === true) return 'saving';
  return state.batteryState === UNPLUGGED ? 'battery' : 'plugged';
}

/**
 * The phone's way: saving power holds every scene still; plugged in, on battery or unknown, the
 * chosen pace runs.
 */
export function eased(motion: SceneMotion, power: Power): SceneMotion {
  return power === 'saving' ? 'still' : motion;
}

type Battery = typeof import('expo-battery');

/** expo-battery, or null when its native module isn't in this build. */
function battery(): Battery | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-battery') as Battery;
  } catch {
    return null;
  }
}

type PowerState = { batteryState?: unknown; lowPowerMode?: unknown };

/** The state last read or heard, shared: a backdrop made again (a new theme) starts at the right pace. */
let known: PowerState = {};

/** The power state now, following its changes. */
export function usePower(): Power {
  const [state, setState] = useState<PowerState>(known);
  useEffect(() => {
    const module = battery();
    if (!module) return;
    let live = true;
    const update = (patch: PowerState) => {
      known = { ...known, ...patch };
      if (live) setState(known);
    };
    // A change heard while the first reading is on its way is newer than that reading.
    const heard = { batteryState: false, lowPowerMode: false };
    const subscriptions: unknown[] = [];
    try {
      subscriptions.push(
        module.addBatteryStateListener((e) => {
          heard.batteryState = true;
          update({ batteryState: e?.batteryState });
        }),
        module.addLowPowerModeListener((e) => {
          heard.lowPowerMode = true;
          update({ lowPowerMode: e?.lowPowerMode });
        }),
      );
      void Promise.resolve(module.getPowerStateAsync()).then(
        (now) => {
          if (!now || typeof now !== 'object') return;
          update({ ...(heard.batteryState ? {} : { batteryState: now.batteryState }), ...(heard.lowPowerMode ? {} : { lowPowerMode: now.lowPowerMode }) });
        },
        () => undefined,
      );
    } catch {
      // A module that is there but can't answer: what was known stays (plugged in at first).
    }
    return () => {
      live = false;
      for (const s of subscriptions) {
        const remove = (s as { remove?: unknown } | null)?.remove;
        if (typeof remove === 'function') remove.call(s);
      }
    };
  }, []);
  return powerOf(state);
}

/** Forget what was read (tests: a new app session). */
export function forgetPower(): void {
  known = {};
}
