import type { ReactElement } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { Ico, type IcoName } from '../ui/Lucide';

const p = (d: string, key: string) => <Path key={key} d={d} />;

const ICONS = {
  'arrow-right': [p('M5 12h14', 'a'), p('m12 5 7 7-7 7', 'b')],
  'arrow-up-right': [p('M7 7h10v10', 'a'), p('M7 17 17 7', 'b')],
  'rotate-cw': [p('M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'a'), p('M21 3v5h-5', 'b')],
  'picture-in-picture-2': [p('M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10c0 1.1.9 2 2 2h4', 'a'), <Rect key="b" x={12} y={13} width={10} height={7} rx={2} />],
  eye: [p('M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0', 'a'), <Circle key="b" cx={12} cy={12} r={3} />],
  'eye-off': [
    p('M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49', 'a'),
    p('M14.084 14.158a3 3 0 0 1-4.242-4.242', 'b'),
    p('M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143', 'c'),
    p('m2 2 20 20', 'd'),
  ],
} satisfies Record<string, ReactElement[]>;

export type BrowserIconName = keyof typeof ICONS | IcoName;

export function BrowserIcon({ name, color, size = 14 }: { name: BrowserIconName; color: string; size?: number }) {
  if (name in ICONS) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {ICONS[name as keyof typeof ICONS]}
      </Svg>
    );
  }
  return <Ico name={name as IcoName} color={color} size={size} />;
}
