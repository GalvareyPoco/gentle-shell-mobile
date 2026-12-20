import type { ReactElement } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { Glyph, type GlyphName } from '../theme/Glyph';

const p = (d: string, key: string) => <Path key={key} d={d} />;

const FOLDER = 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z';

const LOCAL = {
  bell: [
    p('M10.268 21a2 2 0 0 0 3.464 0', 'a'),
    p('M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326', 'b'),
  ],
  'bell-off': [
    p('M10.268 21a2 2 0 0 0 3.464 0', 'a'),
    p('M17 17H4a1 1 0 0 1-.74-1.673C4.59 13.956 6 12.499 6 8a6 6 0 0 1 .258-1.742', 'b'),
    p('m2 2 20 20', 'c'),
    p('M8.668 3.01A6 6 0 0 1 18 8c0 2.687.77 4.653 1.707 6.05', 'd'),
  ],
  ellipsis: [<Circle key="a" cx={12} cy={12} r={1} />, <Circle key="b" cx={19} cy={12} r={1} />, <Circle key="c" cx={5} cy={12} r={1} />],
  'panel-right': [<Rect key="a" x={3} y={3} width={18} height={18} rx={2} />, p('M15 3v18', 'b')],
  'panel-left': [<Rect key="a" x={3} y={3} width={18} height={18} rx={2} />, p('M9 3v18', 'b')],
  'panel-left-close': [<Rect key="a" x={3} y={3} width={18} height={18} rx={2} />, p('M9 3v18', 'b'), p('m16 15-3-3 3-3', 'c')],
  'panel-left-open': [<Rect key="a" x={3} y={3} width={18} height={18} rx={2} />, p('M9 3v18', 'b'), p('m14 9 3 3-3 3', 'c')],
  'panel-right-close': [<Rect key="a" x={3} y={3} width={18} height={18} rx={2} />, p('M15 3v18', 'b'), p('m8 9 3 3-3 3', 'c')],
  'panel-right-open': [<Rect key="a" x={3} y={3} width={18} height={18} rx={2} />, p('M15 3v18', 'b'), p('m10 15-3-3 3-3', 'c')],
  plus: [p('M5 12h14M12 5v14', 'a')],
  minus: [p('M5 12h14', 'a')],
  'a-large-small': [p('M21 14h-5M16 16v-3.5a2.5 2.5 0 0 1 5 0V16M4.5 13h6M3 16l4.5-9 4.5 9', 'a')],
  palette: [
    <Circle key="a" cx={13.5} cy={6.5} r={0.5} />,
    <Circle key="b" cx={17.5} cy={10.5} r={0.5} />,
    <Circle key="c" cx={8.5} cy={7.5} r={0.5} />,
    <Circle key="d" cx={6.5} cy={12.5} r={0.5} />,
    p('M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z', 'e'),
  ],
  'folder-plus': [p('M12 10v6M9 13h6', 'a'), p(FOLDER, 'b')],
  'folder-clock': [
    <Circle key="a" cx={16} cy={16} r={6} />,
    p('M7 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2', 'b'),
    p('M16 14v2l1 1', 'c'),
  ],
  server: [<Rect key="a" x={2} y={2} width={20} height={8} rx={2} />, <Rect key="b" x={2} y={14} width={20} height={8} rx={2} />, p('M6 6h.01M6 18h.01', 'c')],
  bot: [p('M12 8V4H8', 'a'), <Rect key="b" x={4} y={8} width={16} height={12} rx={2} />, p('M2 14h2M20 14h2M15 13v2M9 13v2', 'c')],
  unlink: [
    p('m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71', 'a'),
    p('m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71', 'b'),
    p('M8 2v3M2 8h3M16 19v3M19 16h3', 'c'),
  ],
  settings: [
    p(
      'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
      'a',
    ),
    <Circle key="b" cx={12} cy={12} r={3} />,
  ],
  gauge: [p('m12 14 4-4', 'a'), p('M3.34 19a10 10 0 1 1 17.32 0', 'b')],
  brain: [
    p('M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z', 'a'),
    p('M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z', 'b'),
    p('M12 5v13', 'c'),
  ],
  'git-branch': [p('M6 3v12', 'a'), <Circle key="b" cx={18} cy={6} r={3} />, <Circle key="c" cx={6} cy={18} r={3} />, p('M18 9a9 9 0 0 1-9 9', 'd')],
  files: [
    p('M20 7h-3a2 2 0 0 1-2-2V2', 'a'),
    p('M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z', 'b'),
    p('M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8', 'c'),
  ],
  file: [p('M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'a'), p('M14 2v4a2 2 0 0 0 2 2h4', 'b')],
  sparkles: [
    p(
      'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z',
      'a',
    ),
  ],
  cpu: [
    <Rect key="a" x={4} y={4} width={16} height={16} rx={2} />,
    <Rect key="b" x={9} y={9} width={6} height={6} rx={1} />,
    p('M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2', 'c'),
  ],
  'refresh-cw': [
    p('M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8', 'a'),
    p('M21 3v5h-5', 'b'),
    p('M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16', 'c'),
    p('M8 16H3v5', 'd'),
  ],
  'arrow-left': [p('m12 19-7-7 7-7M19 12H5', 'a')],
  'folder-open': [p('m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2', 'a')],
  inbox: [p('M22 12h-6l-2 3h-4l-2-3H2', 'a'), p('M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z', 'b')],
  'circle-alert': [<Circle key="a" cx={12} cy={12} r={10} />, p('M12 8v4M12 16h.01', 'b')],
  history: [p('M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'a'), p('M3 3v5h5', 'b'), p('M12 7v5l4 2', 'c')],
  'key-round': [p('M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z', 'a'), <Circle key="b" cx={16.5} cy={7.5} r={0.5} />],
  'chart-column': [p('M3 3v16a2 2 0 0 0 2 2h16', 'a'), p('M18 17V9M13 17V5M8 17v-3', 'b')],
  layers: [p('M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z', 'a'), p('M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12', 'b'), p('M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17', 'c')],
  square: [<Rect key="a" x={4} y={4} width={16} height={16} rx={2} />],
  'book-open': [p('M12 7v14', 'a'), p('M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z', 'b')],
  puzzle: [p('M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z', 'a')],
  'corner-down-left': [p('M20 4v7a4 4 0 0 1-4 4H4', 'a'), p('m9 10-5 5 5 5', 'b')],
  'scan-qr-code': [
    p('M17 12v4a1 1 0 0 1-1 1h-4M17 3h2a2 2 0 0 1 2 2v2M17 8V7M21 17v2a2 2 0 0 1-2 2h-2M3 7V5a2 2 0 0 1 2-2h2M7 17h.01M7 21H5a2 2 0 0 1-2-2v-2', 'a'),
    <Rect key="b" x={7} y={7} width={5} height={5} rx={1} />,
  ],
} satisfies Record<string, ReactElement[]>;

export type LocalIconName = keyof typeof LOCAL;
export type IcoName = LocalIconName | GlyphName;

export function Ico({ name, color, size = 14, strokeWidth = 2 }: { name: IcoName; color: string; size?: number; strokeWidth?: number }) {
  if (name in LOCAL) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        {LOCAL[name as LocalIconName]}
      </Svg>
    );
  }
  return <Glyph name={name as GlyphName} color={color} size={size} strokeWidth={strokeWidth} />;
}
