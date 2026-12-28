import { useLayoutEffect, useState } from 'react';
import { cancelAnimation, Easing, makeMutable, withTiming, type SharedValue } from 'react-native-reanimated';

import type { MapLayout } from '../phone/mapLayout';
import { planMoves, type Plan } from './moves';
import type { Sight } from './ways';

export const QUINT = Easing.out(Easing.poly(5));

interface Kept {
  value: SharedValue<number>;
  to: number;
  animated: boolean;
}

class Stage {
  private readonly kept = new Map<string, Kept>();

  at(name: string, plan: Plan): SharedValue<number> {
    const there = this.kept.get(name);
    if (there) return there.value;
    const track = plan.tracks.get(name);
    const start = track?.from ?? track?.to ?? 0;
    const value = makeMutable(start);
    this.kept.set(name, { value, to: start, animated: false });
    return value;
  }

  run({ tracks, still }: Plan): void {
    for (const [name, kept] of this.kept) {
      const track = tracks.get(name);
      if (!track) {
        cancelAnimation(kept.value);
        this.kept.delete(name);
      } else if (still ? kept.animated || kept.to !== track.to : kept.to !== track.to) {
        const moves = !still && track.ms > 0;
        kept.value.value = moves ? withTiming(track.to, { duration: track.ms, easing: QUINT }) : track.to;
        kept.to = track.to;
        kept.animated = moves;
      }
    }
  }
}

export type At = (name: string) => SharedValue<number>;

export function useStage(layout: MapLayout, still: boolean, look: () => Sight): At {
  const [stage] = useState(() => new Stage());
  const [plan, setPlan] = useState(() => planMoves(null, layout, { still, sight: look() }));
  if (plan.layout !== layout || plan.still !== still) setPlan(planMoves(plan.layout, layout, { still, sight: look() }));
  useLayoutEffect(() => stage.run(plan), [stage, plan]);
  return (name) => stage.at(name, plan);
}
