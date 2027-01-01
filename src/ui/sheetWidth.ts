import { StyleSheet, useWindowDimensions, type ViewStyle } from 'react-native';

import { MEDIUM_MIN, SHEET_MAX } from '../shell/layout';

const styles = StyleSheet.create({ centred: { width: '100%', maxWidth: SHEET_MAX, alignSelf: 'center' } });

export function useSheetWidth(): ViewStyle | null {
  return useWindowDimensions().width >= MEDIUM_MIN ? styles.centred : null;
}
