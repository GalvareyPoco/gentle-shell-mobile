import Svg, { Circle, Path, Rect } from 'react-native-svg';

const ICONS = {
  music: [<Path key="a" d="M9 18V5l12-2v13" />, <Circle key="b" cx={6} cy={18} r={3} />, <Circle key="c" cx={18} cy={16} r={3} />],
  play: [<Path key="a" d="M6 3l14 9-14 9V3z" />],
  pause: [<Rect key="a" x={14} y={4} width={4} height={16} rx={1} />, <Rect key="b" x={6} y={4} width={4} height={16} rx={1} />],
  'skip-forward': [<Path key="a" d="M5 4l10 8-10 8V4z" />, <Path key="b" d="M19 5v14" />],
  'volume-2': [
    <Path
      key="a"
      d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"
    />,
    <Path key="b" d="M16 9a5 5 0 0 1 0 6" />,
    <Path key="c" d="M19.364 18.364a9 9 0 0 0 0-12.728" />,
  ],
} as const;

export type MusicIconName = keyof typeof ICONS;

export function MusicIcon({ name, color, size = 14, fill }: { name: MusicIconName; color: string; size?: number; fill?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={fill ?? 'none'} stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {ICONS[name]}
    </Svg>
  );
}
