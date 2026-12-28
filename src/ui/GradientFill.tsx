import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

interface Shade {
  color: string;
  opacity?: number;
}

export function GradientFill({ from, to, corner = 0 }: { from: Shade; to: Shade; corner?: number }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  return (
    <View
      testID="gradient"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent: { layout } }) => setSize((now) => (now?.width === layout.width && now.height === layout.height ? now : { width: layout.width, height: layout.height }))}
    >
      {size ? (
        <Svg width={size.width} height={size.height}>
          <Defs>
            <LinearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={from.color} stopOpacity={from.opacity ?? 1} />
              <Stop offset="1" stopColor={to.color} stopOpacity={to.opacity ?? 1} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width={size.width} height={size.height} rx={corner} fill="url(#shade)" />
        </Svg>
      ) : null}
    </View>
  );
}
