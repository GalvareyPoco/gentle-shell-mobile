import { useContext, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

export const useBarRoom = (less = 0): number => Math.max(0, (useContext(SafeAreaInsetsContext)?.bottom ?? 0) - less);

export function AboveBar({ less, style, children }: { less?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const paddingBottom = useBarRoom(less);
  return <View style={[{ flex: 1 }, style, { paddingBottom }]}>{children}</View>;
}
