import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { READING_MAX } from '../shell/layout';
import { space } from '../theme';

const styles = StyleSheet.create({
  text: { width: '100%', maxWidth: READING_MAX, alignSelf: 'center' },
  framed: { width: '100%', maxWidth: READING_MAX + 2 * space.inset, alignSelf: 'center' },
});

const ColumnContext = createContext<ViewStyle | null>(null);

const useWide = () => useWindowDimensions().width > READING_MAX;

export function ReadingRoom({ children }: { children: ReactNode }) {
  return <ColumnContext.Provider value={useWide() ? styles.text : null}>{children}</ColumnContext.Provider>;
}

export const useFramedColumn = (): ViewStyle | null => (useWide() ? styles.framed : null);

export function Reading({ children }: { children: ReactNode }) {
  const column = useContext(ColumnContext);
  if (!column) return <>{children}</>;
  return (
    <ColumnContext.Provider value={null}>
      <View style={column}>{children}</View>
    </ColumnContext.Provider>
  );
}
