import { StyleSheet } from 'react-native';

import { colors } from '../theme';
import { themed } from '../theme/store';

export const sessionSurface = themed(() => StyleSheet.create({ sessionSurface: { flex: 1, backgroundColor: colors.panel } }).sessionSurface);
