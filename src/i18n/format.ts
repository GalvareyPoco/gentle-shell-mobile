import { lookup } from './catalog';
import type { Language } from './locale';
import { getLanguage } from './store';

const DAY_MS = 86_400_000;
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

const text = (language: Language, key: string) => lookup(language, key) ?? '';

export function formatRelative(nowMs: number, thenMs: number, language: Language = getLanguage()): string {
  const ago = (n: number, unit: string) => {
    const count = `${n}${unit}`;
    const word = text(language, 'date.relative.ago');
    return text(language, 'date.relative.order') === 'ago-count' ? `${word}${count}` : `${count}${word}`;
  };
  const unit = (n: number, key: 'months' | 'years') => text(language, `date.relative.${key}.${n === 1 ? 'one' : 'other'}`);
  const secs = Math.floor(Math.max(0, nowMs - thenMs) / 1000);
  if (secs < 60) return text(language, 'date.relative.just_now');
  if (secs < 3600) return ago(Math.floor(secs / 60), text(language, 'date.relative.minutes'));
  if (secs < 86_400) return ago(Math.floor(secs / 3600), text(language, 'date.relative.hours'));
  if (secs < 604_800) return ago(Math.floor(secs / 86_400), text(language, 'date.relative.days'));
  if (secs < 2_592_000) return ago(Math.floor(secs / 604_800), text(language, 'date.relative.weeks'));
  if (secs < 31_536_000) {
    const months = Math.floor(secs / 2_592_000);
    return ago(months, unit(months, 'months'));
  }
  const years = Math.floor(secs / 31_536_000);
  return ago(years, unit(years, 'years'));
}

export function formatShortDate(day: number, language: Language = getLanguage()): string {
  const date = new Date(day * DAY_MS);
  const month = text(language, `date.month.${date.getUTCMonth() + 1}`);
  const d = date.getUTCDate();
  return text(language, 'date.order') === 'day-month' ? `${d} ${month}` : `${month} ${d}`;
}

export function formatMonth(day: number, language: Language = getLanguage()): string {
  const date = new Date(day * DAY_MS);
  return `${text(language, `date.month.${date.getUTCMonth() + 1}`)} ${date.getUTCFullYear()}`;
}

export function formatDay(day: number, language: Language = getLanguage()): string {
  const date = new Date(day * DAY_MS);
  return `${text(language, `date.weekday.${WEEKDAYS[date.getUTCDay()]}`)}, ${formatShortDate(day, language)}${text(language, 'date.full.before_year')}${date.getUTCFullYear()}`;
}

export function formatClock(ms: number, offsetSecs: number): string {
  const local = Math.floor(ms / 1000) + offsetSecs;
  const timeOfDay = ((local % 86_400) + 86_400) % 86_400;
  let hour = Math.floor(timeOfDay / 3600);
  const minute = Math.floor((timeOfDay % 3600) / 60);
  const meridiem = hour >= 12 ? 'p.m.' : 'a.m.';
  if (hour >= 12) hour -= 12;
  if (hour === 0) hour = 12;
  return `${hour}:${String(minute).padStart(2, '0')} ${meridiem}`;
}

export function formatCount(n: number): string {
  const sign = n < 0 ? '-' : '';
  const [whole, fraction] = String(Math.abs(n)).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? `${sign}${grouped}` : `${sign}${grouped}.${fraction}`;
}
