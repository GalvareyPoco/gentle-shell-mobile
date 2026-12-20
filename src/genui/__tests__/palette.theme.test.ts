import { colors } from '../../theme';
import { COLORS } from '../palette';

it('maps each tint to its theme role as the desktop does', () => {
  expect(COLORS).toEqual({
    blue: colors.info,
    green: colors.success,
    yellow: colors.warning,
    red: colors.danger,
    purple: colors.purple,
    teal: colors.teal,
    pink: colors.accent,
    gold: colors.champagne,
    gray: colors.muted,
  });
});
