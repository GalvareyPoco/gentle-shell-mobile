import { Platform, type TextStyle, type ViewStyle } from 'react-native';

import { palette, withAlpha } from './palette';

export function island(): ViewStyle {
  return {
    backgroundColor: palette.popover,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: withAlpha(palette.borderStrong, 0.8),
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.44 * 0.34,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 15,
    elevation: 12,
  };
}

export function card(): ViewStyle {
  return { backgroundColor: palette.surface, borderRadius: 12, borderWidth: 1, borderColor: palette.border };
}

export function well(): ViewStyle {
  return { backgroundColor: palette.well, borderRadius: 8, borderWidth: 1, borderColor: palette.border };
}

export function field(): ViewStyle {
  return {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: palette.well,
    borderWidth: 1,
    borderColor: palette.input,
  };
}

export function lineText(fontSize: number): TextStyle {
  return { color: palette.fg, fontSize, paddingVertical: 0, ...(Platform.OS === 'ios' && { lineHeight: fontSize * 1.2 }) };
}

export const ISLAND_ROW = 12;
