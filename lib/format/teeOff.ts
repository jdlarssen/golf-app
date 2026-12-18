/**
 * Tee-off formatting helpers.
 *
 * IMPORTANT: All formatting is pinned to Europe/Oslo so the same Date instant
 * renders identically on a UTC Vercel server and on an Oslo client browser —
 * avoiding hydration mismatches and the 1–2 hour drift bug we hit pre-DST.
 *
 * Never use the local-TZ Date getters (getHours, getMinutes, getDay,
 * getDate, getMonth, setHours, setMinutes, ...) for user-visible output.
 */

import { OSLO_ZONE as OSLO, zoneParts, type ZoneParts } from './zoneTime';

// Stable Norwegian day/month abbreviations, matching the project's prior
// visual output ("tor. 14. mai"). We could let Intl produce them, but its
// nb-NO "short" weekday output is "tor." and short month is "mai." (with a
// trailing dot) — the existing UI uses no dot on the month, so we keep the
// hand-rolled tables to preserve pixel-identical output.
const DAY_NAMES = ['søn.', 'man.', 'tir.', 'ons.', 'tor.', 'fre.', 'lør.'] as const;
const MONTH_NAMES = [
  'jan', 'feb', 'mar', 'apr', 'mai', 'jun',
  'jul', 'aug', 'sep', 'okt', 'nov', 'des',
] as const;

/**
 * Returns the Oslo wall-clock parts of an instant — the shared Europe/Oslo
 * primitive every Oslo-pinned helper builds on (year, hour, minute,
 * day-of-month, month index 0-11, weekday index 0-6 sun=0).
 *
 * TZ-stable: the Oslo case of `zoneParts` (#3099), so it gives Oslo
 * wall-clock regardless of the host TZ (UTC on Vercel).
 * Never derive user-visible Oslo dates/times from `Date#getHours/getDate/...`.
 */
export function osloParts(date: Date): ZoneParts {
  return zoneParts(date, OSLO);
}

/** «HH:MM» of the tee-off in `zone` (#3099: the round's zone; Oslo by default). */
export function formatTeeOffTime(date: Date, zone: string = OSLO): string {
  const { hour, minute } = zoneParts(date, zone);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** «tor. 14. mai» of the tee-off in `zone` (#3099: the round's zone; Oslo by default). */
export function formatTeeOffDate(date: Date, zone: string = OSLO): string {
  const { day, month, weekday } = zoneParts(date, zone);
  return `${DAY_NAMES[weekday]} ${day}. ${MONTH_NAMES[month]}`;
}

/** Compact day + month, no weekday or year ("14. mai") — for tight labels
 *  like the formkurve date span (#949). Oslo-pinned like the rest. */
export function formatDayMonth(date: Date, zone: string = OSLO): string {
  const { day, month } = zoneParts(date, zone);
  return `${day}. ${MONTH_NAMES[month]}`;
}

export function expectedFirstScoreTime(teeOff: Date, zone: string = OSLO): string {
  // Add 30 minutes to the absolute instant (this is TZ-safe — Date math
  // is on UTC milliseconds), then read the Oslo wall-clock minute and
  // ceiling-round to the next 5-minute mark. If rounding pushes minute to
  // 60, roll the hour forward by adding the remaining minutes as a delta
  // on the instant; the resulting absolute time will display correctly in
  // Oslo even across hour, day or DST boundaries.
  const plus30Ms = teeOff.getTime() + 30 * 60 * 1000;
  const plus30 = new Date(plus30Ms);
  const { minute } = zoneParts(plus30, zone);
  const rounded = Math.ceil(minute / 5) * 5;
  const delta = rounded - minute; // 0..5
  const final = new Date(plus30Ms + delta * 60 * 1000);
  return formatTeeOffTime(final, zone);
}

// English short months, without a dot. Norwegian uses MONTH_NAMES above.
const EN_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const LONG_DAY_NAMES = {
  no: ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
} as const;

/**
 * The «Som sist» card's new time (#2446): «lørdag 31. okt kl. 09:00» /
 * «Saturday 31 Oct at 09:00». Whole weekday, the app's short month. Reads a
 * `datetime-local` value as numbers, never through a local Date, so it needs
 * no zone. Null for an empty, malformed or impossible value.
 */
export function formatTeeOffLongDate(value: string, locale: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  if (month < 1 || month > 12 || hour > 23 || minute > 59) return null;
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCDate() !== day) return null;
  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  if (locale === 'en') {
    return `${LONG_DAY_NAMES.en[utc.getUTCDay()]} ${day} ${EN_MONTH_NAMES[month - 1]} at ${time}`;
  }
  return `${LONG_DAY_NAMES.no[utc.getUTCDay()]} ${day}. ${MONTH_NAMES[month - 1]} kl. ${time}`;
}
