import Svg, { Circle, Path, Rect } from 'react-native-svg';

const ICONS = {
  inbox: [<Path key="a" d="M3 13h5l1.5 3h5l1.5-3h5" />, <Path key="b" d="M5 5h14l2 8v6H3v-6Z" />],
  server: [
    <Rect key="a" x="3" y="4" width="18" height="7" rx="2" />,
    <Rect key="b" x="3" y="13" width="18" height="7" rx="2" />,
    <Path key="c" d="M7 7.5h.01M7 16.5h.01" />,
  ],
  gear: [
    <Circle key="a" cx="12" cy="12" r="3" />,
    <Path key="b" d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />,
  ],
  folder: [<Path key="a" d="M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />],
  chev: [<Path key="a" d="m9 6 6 6-6 6" />],
  error: [<Circle key="a" cx="12" cy="12" r="8.5" />, <Path key="b" d="M12 7.5v5.5M12 16.5h.01" />],
  off: [
    <Path
      key="a"
      d="M5 12.5a10 10 0 0 1 4-2.3M2 8.8a15 15 0 0 1 4.5-2.6M14.5 10.2A10 10 0 0 1 19 12.5M17.5 6.2A15 15 0 0 1 22 8.8M9 16a5 5 0 0 1 6 0M12 20h.01M3 3l18 18"
    />,
  ],
  plus: [<Path key="a" d="M12 5v14M5 12h14" />],
  mark: [
    <Path key="a" d="M12 19c-6 0-9-3-10-9 4 0 7 1 10 5 3-4 6-5 10-5-1 6-4 9-10 9Z" />,
    <Path key="b" d="M8 11c0-3 2-6 4-8 2 2 4 5 4 8" />,
  ],
  x: [<Path key="a" d="M6 6l12 12M18 6 6 18" />],
  check: [<Path key="a" d="M5 12.5 10 17l9-10" />],
  back: [<Path key="a" d="m15 5-7 7 7 7" />],
  up: [<Path key="a" d="M12 19V5M6 11l6-6 6 6" />],
  down: [<Path key="a" d="M12 5v14M6 13l6 6 6-6" />],
  stop: [<Rect key="a" x="6.5" y="6.5" width="11" height="11" rx="2" />],
  copy: [
    <Rect key="a" x="9" y="9" width="11" height="12" rx="2" />,
    <Path key="b" d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" />,
  ],
  clip: [<Path key="a" d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4L14.5 7" />],
  file: [<Path key="a" d="M6 3h8l4 4v14H6Z" />, <Path key="b" d="M14 3v4h4" />],
  chart: [<Path key="a" d="M4 20V10M10 20V4M16 20v-7M21 20H3" />],
  list: [<Path key="a" d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />],
  agents: [
    <Circle key="a" cx="8" cy="9" r="3" />,
    <Circle key="b" cx="17" cy="10" r="2.5" />,
    <Path key="c" d="M3 19a5 5 0 0 1 10 0M13.5 19a3.5 3.5 0 0 1 7 0" />,
  ],
  jobs: [<Rect key="a" x="3" y="4" width="18" height="16" rx="2" />, <Path key="b" d="m7 9 3 3-3 3M12 15h5" />],
  diff: [<Path key="a" d="M12 4v8M8 8h8M8 18h8" />, <Rect key="b" x="3" y="2.5" width="18" height="19" rx="2" />],
  brain: [
    <Path
      key="a"
      d="M12 5a3 3 0 0 0-5.6-1.5A3 3 0 0 0 4 8a3 3 0 0 0 0 5 3 3 0 0 0 3 5 3 3 0 0 0 5 1.5V5ZM12 5a3 3 0 0 1 5.6-1.5A3 3 0 0 1 20 8a3 3 0 0 1 0 5 3 3 0 0 1-3 5 3 3 0 0 1-5 1.5"
    />,
  ],
  gauge: [<Path key="a" d="M4 18a9 9 0 1 1 16 0" />, <Path key="b" d="m12 14 4-5" />],
  profile: [<Path key="a" d="M4 6h16M4 12h10M4 18h6" />, <Circle key="b" cx="18" cy="16" r="3" />],
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, color, size = 16 }: { name: IconName; color: string; size?: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ICONS[name]}
    </Svg>
  );
}
