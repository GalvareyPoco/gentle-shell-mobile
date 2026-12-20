import Svg, { Circle, Path } from 'react-native-svg';

import { Glyph, type GlyphName } from '../theme/Glyph';

const EXTRA = {
  shield: [<Path key="a" d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />],
  sparkles: [
    <Path key="a" d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />,
    <Path key="b" d="M20 3v4" />,
    <Path key="c" d="M22 5h-4" />,
    <Path key="d" d="M4 17v2" />,
    <Path key="e" d="M5 18H3" />,
  ],
  eye: [<Path key="a" d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />, <Circle key="b" cx="12" cy="12" r="3" />],
  'eye-off': [
    <Path key="a" d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />,
    <Path key="b" d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />,
    <Path key="c" d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />,
    <Path key="d" d="m2 2 20 20" />,
  ],
};

export type ControlGlyphName = GlyphName | keyof typeof EXTRA;

export function ControlGlyph({ name, color, size = 14, strokeWidth = 2 }: { name: ControlGlyphName; color: string; size?: number; strokeWidth?: number }) {
  if (!(name in EXTRA)) return <Glyph name={name as GlyphName} color={color} size={size} strokeWidth={strokeWidth} />;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {EXTRA[name as keyof typeof EXTRA]}
    </Svg>
  );
}
