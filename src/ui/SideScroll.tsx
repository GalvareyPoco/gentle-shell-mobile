import type { ComponentProps } from 'react';
import { ScrollView } from 'react-native-gesture-handler';

export type SideScrollProps = Omit<ComponentProps<typeof ScrollView>, 'horizontal'>;

export function SideScroll(props: SideScrollProps) {
  return <ScrollView {...props} horizontal />;
}
