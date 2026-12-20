import Svg, { Circle, Path, Rect } from 'react-native-svg';

export function MicIcon({ listening, color, size = 14 }: { listening: boolean; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {listening ? (
        <>
          <Circle cx={12} cy={12} r={10} />
          <Rect x={9} y={9} width={6} height={6} rx={1} />
        </>
      ) : (
        <>
          <Path d="M12 19v3" />
          <Path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <Rect x={9} y={2} width={6} height={13} rx={3} />
        </>
      )}
    </Svg>
  );
}
