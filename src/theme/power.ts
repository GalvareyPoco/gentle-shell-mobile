import { useEffect, useState } from 'react';

import type { SceneMotion } from './appearance';

export type Power = 'plugged' | 'battery' | 'saving';

const UNPLUGGED = 1;

export function powerOf(state: { batteryState?: unknown; lowPowerMode?: unknown } | null | undefined): Power {
  if (!state || typeof state !== 'object') return 'plugged';
  if (state.lowPowerMode === true) return 'saving';
  return state.batteryState === UNPLUGGED ? 'battery' : 'plugged';
}

export function eased(motion: SceneMotion, power: Power): SceneMotion {
  return power === 'saving' ? 'still' : motion;
}

type Battery = typeof import('expo-battery');

function battery(): Battery | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-battery') as Battery;
  } catch {
    return null;
  }
}

type PowerState = { batteryState?: unknown; lowPowerMode?: unknown };

let known: PowerState = {};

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

export function forgetPower(): void {
  known = {};
}
