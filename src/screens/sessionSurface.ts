import { StyleSheet } from 'react-native';

import { colors } from '../theme';
import { themed } from '../theme/store';

export const surface = themed(() => StyleSheet.create({ session: { flex: 1, backgroundColor: colors.panel } }));
