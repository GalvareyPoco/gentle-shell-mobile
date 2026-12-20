import { DEFAULT_MINUTES, DEFAULT_REMINDER, INTERVALS, labelKey, parseReminder, readReminder, reminderJson, untilNext } from '../reminder';

const MIN = 60_000;

describe('the reminder’s settings (hydration.rs `Reminder`)', () => {
  it('offers the desktop’s intervals, on by default every hour', () => {
    expect(INTERVALS).toEqual([20, 30, 45, 60, 90, 120]);
    expect(DEFAULT_MINUTES).toBe(60);
    expect(DEFAULT_REMINDER).toEqual({ enabled: true, everyMinutes: 60 });
  });

  it('round-trips and falls back field by field', () => {
    const r = { enabled: false, everyMinutes: 90 };
    expect(readReminder(reminderJson(r))).toEqual(r);
    expect(reminderJson(r)).toEqual({ enabled: false, everyMinutes: 90 });
    expect(readReminder(null)).toEqual(DEFAULT_REMINDER);
    expect(readReminder(undefined)).toEqual(DEFAULT_REMINDER);
    expect(readReminder('on')).toEqual(DEFAULT_REMINDER);
    expect(readReminder([])).toEqual(DEFAULT_REMINDER);
    // An interval the settings don't offer keeps the switch, not the value.
    expect(readReminder({ enabled: false, everyMinutes: 7 })).toEqual({ enabled: false, everyMinutes: DEFAULT_MINUTES });
    // A switch that isn't a boolean keeps the interval.
    expect(readReminder({ enabled: 'no', everyMinutes: 20 })).toEqual({ enabled: true, everyMinutes: 20 });
    for (const bad of [45.5, -30, '30', null, Number.NaN, Infinity]) expect(readReminder({ enabled: false, everyMinutes: bad }).everyMinutes).toBe(DEFAULT_MINUTES);
  });

  it('reads the stored text, treating broken or missing text as nothing stored', () => {
    expect(parseReminder(JSON.stringify({ enabled: false, everyMinutes: 120 }))).toEqual({ enabled: false, everyMinutes: 120 });
    expect(parseReminder(null)).toEqual(DEFAULT_REMINDER);
    expect(parseReminder('{not json')).toEqual(DEFAULT_REMINDER);
    expect(parseReminder('null')).toEqual(DEFAULT_REMINDER);
  });
});

describe('when the next reminder is due (hydration.rs `until_next`)', () => {
  it('falls on multiples of the interval since the clock started', () => {
    const r = { enabled: true, everyMinutes: 30 };
    expect(untilNext(r, 0)).toBe(30 * MIN);
    expect(untilNext(r, 10 * MIN)).toBe(20 * MIN);
    // Right on a reminder: the next one is a whole interval away (never zero).
    expect(untilNext(r, 60 * MIN)).toBe(30 * MIN);
    // A longer interval chosen 50 min in still counts from the start.
    expect(untilNext({ ...r, everyMinutes: 45 }, 50 * MIN)).toBe(40 * MIN);
    expect(untilNext({ ...r, enabled: false }, 10 * MIN)).toBeNull();
  });

  it('treats a clock that went backwards as just started', () => {
    expect(untilNext({ enabled: true, everyMinutes: 20 }, -5 * MIN)).toBe(20 * MIN);
  });
});

describe('the interval’s words (hydration/mod.rs `label_key`)', () => {
  it('names each offered interval and any other as a while', () => {
    expect(INTERVALS.map(labelKey)).toEqual(['hydration.every.20', 'hydration.every.30', 'hydration.every.45', 'hydration.every.60', 'hydration.every.90', 'hydration.every.120']);
    expect(labelKey(7)).toBe('hydration.every.other');
  });
});
