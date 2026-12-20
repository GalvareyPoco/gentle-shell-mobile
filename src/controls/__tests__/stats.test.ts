import { resetText } from '../stats';

const NOW = 1_766_000_000_000;

describe('resetText (core usage/subscription.rs `format_reset` 59-80)', () => {
  it('reads as the desktop: minutes rounded and at least 1 under an hour, h m under a day, d h after', () => {
    expect(resetText(NOW + 30 * 60_000, NOW)).toBe('resets in 30m');
    expect(resetText(NOW + 30 * 60_000 + 40_000, NOW)).toBe('resets in 31m');
    expect(resetText(NOW + 20_000, NOW)).toBe('resets in 1m');
    expect(resetText(NOW + (2 * 3600 + 5 * 60) * 1000, NOW)).toBe('resets in 2h 5m');
    expect(resetText(NOW + (3 * 86400 + 4 * 3600) * 1000, NOW)).toBe('resets in 3d 4h');
    expect(resetText(NOW - 1, NOW)).toBe('resets now');
    expect(resetText(null, NOW)).toBe('');
  });
});
