import type { AppLocale } from '@/i18n/routing';
import {
  formatTeeOffDate as formatTeeOffDateNb,
  formatTeeOffTime as formatTeeOffTimeNb,
  formatDayMonth as formatDayMonthNb,
} from '@/lib/format/teeOff';
import {
  formatShortDateNb as formatShortDateNbLegacy,
  formatShortDateNbWithYear as formatShortDateNbWithYearLegacy,
  formatMonthLongNb,
} from '@/lib/format/date';
import { formatRelativeNb as formatRelativeNbLegacy } from '@/lib/format/relativeTimeNb';
import { osloDayNumber } from '@/lib/format/osloCalendar';
import { teeOffZoneSuffix, zoneParts } from '@/lib/format/zoneTime';

/**
 * Locale-aware date/number formatting (#475).
 *
 * App locales are short codes ('no', 'en'); Intl wants BCP 47 tags. Only
 * deviations live in the override map — any locale added to routing.ts later
 * (gd, ga, sv, …) IS its own valid Intl tag and needs no entry here (the
 * N-locale criterion: adding a locale must not require touching this file).
 *
 * Callers get the active locale from `getLocale()` (server) or `useLocale()`
 * (client) and pass it explicitly — keeps these helpers pure and Type A-testable.
 *
 * The hand-rolled Norwegian helpers in `lib/format/` (date.ts, teeOff.ts,
 * relativeTimeNb.ts) intentionally do NOT route through here yet: their
 * output deliberately differs from raw Intl (trailing-dot fixes etc.) and
 * their call-sites get localized in later phases.
 */
const INTL_TAG_OVERRIDES: Partial<Record<AppLocale, string>> = {
  no: 'nb-NO',
  en: 'en-GB', // European date order — "8 May 2026", not "May 8, 2026"
};

export function intlLocaleTag(locale: AppLocale): string {
  return INTL_TAG_OVERRIDES[locale] ?? locale;
}

type DateInput = Date | string | number;

function toDate(input: DateInput): Date {
  return input instanceof Date ? input : new Date(input);
}

export function formatDate(
  input: DateInput,
  locale: AppLocale,
  options: Intl.DateTimeFormatOptions,
): string {
  return toDate(input).toLocaleDateString(intlLocaleTag(locale), options);
}

export function formatTime(
  input: DateInput,
  locale: AppLocale,
  options: Intl.DateTimeFormatOptions,
): string {
  return toDate(input).toLocaleTimeString(intlLocaleTag(locale), options);
}

export function formatDateTime(
  input: DateInput,
  locale: AppLocale,
  options: Intl.DateTimeFormatOptions,
): string {
  return toDate(input).toLocaleString(intlLocaleTag(locale), options);
}

export function formatNumber(
  value: number,
  locale: AppLocale,
  options?: Intl.NumberFormatOptions,
): string {
  return value.toLocaleString(intlLocaleTag(locale), options);
}

/**
 * A side-contest distance in metres, one decimal with the locale's separator:
 * «2,5» in Norwegian, «2.5» in English (#2283). The hole page and the finish
 * page both show it, the app has its own `formatDistance` for the Norwegian case.
 */
export function formatDistance(distanceM: number, locale: AppLocale): string {
  return formatNumber(distanceM, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

// ---------------------------------------------------------------------------
// Locale-aware tee-off / countdown helpers (#554 Fase 2a prerequisites).
//
// Norwegian ('no') path DELEGATES to the legacy hand-rolled helpers so output
// is byte-identical to what the existing tests assert. Non-Norwegian paths
// render via Intl with Europe/Oslo timezone so the wall-clock is always Oslo.
//
// Call-sites in the core game loop pass the active locale from useLocale() or
// getLocale() — these helpers are pure and Type A-testable.
// ---------------------------------------------------------------------------

const OSLO = 'Europe/Oslo';

/**
 * Locale-aware tee-off time string. Output: "14:24" for all locales
 * (24-hour HH:MM, Oslo wall-clock — same format regardless of locale).
 * Delegates to the legacy helper for 'no' to guarantee byte-identical output.
 */
export function formatTeeOffTimeLocale(
  date: Date,
  locale: AppLocale,
  zone: string = OSLO,
): string {
  if (locale === 'no') return formatTeeOffTimeNb(date, zone);
  // All locales: 24-hour HH:MM in the round's zone (#3099; Oslo by default).
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  // Intl may render midnight as '24' on some engines — normalise.
  const h = hour === '24' ? '00' : hour;
  return `${h}:${minute}`;
}

/**
 * Locale-aware tee-off date string.
 *
 * Norwegian ('no'): delegates to legacy helper → "tir. 12. mai" (byte-identical).
 * English ('en'):   "Tue 12 May" — weekday-abbrev (no dot), day, month-abbrev,
 *                   matching the structure of the Norwegian output.
 */
/**
 * Compact day + month, no weekday or year ("5. jan" / "5 Jan") — for tight
 * labels like the formkurve date span (#949). nb delegates to the hand-rolled
 * dot-free table; other locales render via Intl. Oslo-pinned.
 */
export function formatShortDayMonthLocale(
  date: Date,
  locale: AppLocale,
  zone: string = OSLO,
): string {
  if (locale === 'no') return formatDayMonthNb(date, zone);
  const parts = new Intl.DateTimeFormat(intlLocaleTag(locale), {
    timeZone: zone,
    day: 'numeric',
    month: 'short',
  }).formatToParts(date);
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${day} ${month}`;
}

/**
 * A day pill: «Lør. 3. okt» (nb) / «Sat 3 Oct» (en) for an Oslo day
 * «YYYY-MM-DD». «Flytt runden» (#2480) and «Hvor og når?» (#2448) share it.
 */
export function formatDayChoiceLocale(day: string, locale: AppLocale): string {
  // Noon UTC is the same calendar day in Oslo all year.
  const noon = new Date(`${day}T12:00:00Z`);
  const tag = intlLocaleTag(locale);
  const weekday = new Intl.DateTimeFormat(tag, { timeZone: OSLO, weekday: 'short' }).format(noon);
  const capitalised = weekday.charAt(0).toLocaleUpperCase(tag) + weekday.slice(1);
  return `${capitalised} ${formatShortDayMonthLocale(noon, locale)}`;
}

export function formatTeeOffDateLocale(
  date: Date,
  locale: AppLocale,
  zone: string = OSLO,
): string {
  if (locale === 'no') return formatTeeOffDateNb(date, zone);
  // Locale-driven: weekday short, day numeric, month short, no year. nb-NO
  // delegates above; every other locale renders in its own language via Intl.
  const fmt = new Intl.DateTimeFormat(intlLocaleTag(locale), {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  // formatToParts to control the output structure precisely.
  const parts = fmt.formatToParts(date);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${weekday} ${day} ${month}`;
}

/**
 * «søndag 10.10» (nb) / «Sunday 10 October» (en): the weekday and the day in full, as the
 * app writes them in a knockout (#3199). The caller has the capital letter.
 */
export function formatWeekdayAndDay(date: Date, locale: AppLocale, zone: string = OSLO): string {
  const isNo = locale === 'no';
  const parts = new Intl.DateTimeFormat(intlLocaleTag(locale), {
    timeZone: zone,
    weekday: 'long',
    day: isNo ? '2-digit' : 'numeric',
    month: isNo ? '2-digit' : 'long',
  }).formatToParts(date);
  const part = (type: 'weekday' | 'day' | 'month') => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')}${isNo ? '.' : ' '}${part('month')}`;
}

/**
 * Locale-aware tee-off date + time parts in one call. Thin composition of
 * `formatTeeOffDateLocale` + `formatTeeOffTimeLocale` — the single place that
 * computes both halves of a «{date} {sep} {time}» tee-off line, so Home's
 * «Mine spill»-kort and the funn-feed cards don't each re-derive it. Callers
 * own the separator/wrapping (they live in different i18n namespaces).
 */
export function formatTeeOffParts(
  date: Date,
  locale: AppLocale,
  zone: string = OSLO,
): { date: string; time: string } {
  return {
    date: formatTeeOffDateLocale(date, locale, zone),
    time: formatTeeOffTimeLocale(date, locale, zone),
  };
}

/**
 * A round's clock time as people read it (#3099): «10:00» for a Norwegian
 * round, «10:00 lokal tid» / «10:00 local time» for one in another zone. The
 * one way a round's tee-off clock is shown with its zone; `zone` is
 * `games.timezone` (null/undefined = a round from before #3099 = Oslo).
 */
export function formatTeeOffClockLocale(
  date: Date,
  locale: AppLocale,
  zone: string | null | undefined,
): string {
  const z = zone || OSLO;
  return `${formatTeeOffTimeLocale(date, locale, z)}${teeOffZoneSuffix(z, locale)}`;
}

/**
 * The two strings a message about a round's tee-off takes instead of an ICU
 * date (#3099): `teeOffDay` as `{x, date, ::EEEEdMMM}` renders it («lørdag
 * 19. des.» / «Saturday, Dec 19») and `teeOffTime` as `{x, time, ::HHmm}` plus
 * the zone suffix («10:00 lokal tid»), both on the round's clock. ICU in a
 * message only knows the translator's zone (Oslo), so a round in another
 * zone must be formatted before it reaches the message. A Norwegian round
 * gives the same characters the ICU form gave.
 */
export function teeOffMessageParts(
  input: DateInput,
  locale: AppLocale,
  zone: string | null | undefined,
): { teeOffDay: string; teeOffTime: string } {
  const d = toDate(input);
  const z = zone || OSLO;
  return {
    // The message catalog formats ICU dates with the bare locale tag ('en' is
    // «Saturday, Dec 19»), not `intlLocaleTag` ('en-GB'): keep that for Oslo rounds.
    teeOffDay: new Intl.DateTimeFormat(locale === 'no' ? 'nb-NO' : locale, {
      timeZone: z,
      weekday: 'long',
      day: 'numeric',
      month: 'short',
    }).format(d),
    teeOffTime: formatTeeOffClockLocale(d, locale, z),
  };
}

/**
 * Long tee-off date + time parts for a DB timestamptz, Oslo-pinned (#2270):
 * `{ date: '4. oktober 2026', time: '09:20' }` (nb) / `'4 October 2026'` (en).
 * `weekday: true` gives the poster form without year: «søndag 4. oktober».
 *
 * The long-form sibling of `formatTeeOffParts`, for server pages (invite login,
 * signup, poster, cup join) that render on the UTC Vercel server — plain
 * `formatDate`/`formatTime` there show 07:20 for a 09:20 summer tee-off.
 * Callers own the separator. Returns `null` for an unparseable input (Intl
 * throws a RangeError on an Invalid Date).
 */
export function formatTeeOffLongParts(
  input: string | Date,
  locale: AppLocale,
  opts: { weekday?: boolean; zone?: string | null } = {},
): { date: string; time: string } | null {
  const d = toDate(input);
  if (Number.isNaN(d.getTime())) return null;
  // #3099: the round's zone; `time` stays the bare clock, the caller adds
  // `teeOffZoneSuffix` where the line has room for it.
  const zone = opts.zone || OSLO;
  const date = opts.weekday
    ? formatDate(d, locale, {
        timeZone: zone,
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })
    : formatLongDateOsloLocale(d, locale, zone);
  return { date, time: formatTeeOffTimeLocale(d, locale, zone) };
}

/**
 * The terminliste's day heading (#2258): «Lørdag 4. oktober» (nb) /
 * «Saturday 4 October» (en), Oslo-pinned and capitalised, because it starts
 * the heading. The Oslo year is added when it is not `now`'s Oslo year:
 * «Lørdag 9. januar 2027». The year is appended rather than asked of Intl,
 * which puts a comma after the weekday in en-GB («Saturday, 9 January 2027»).
 */
export function formatWeekdayDayMonthOsloLocale(
  input: DateInput,
  locale: AppLocale,
  now: Date = new Date(),
): string {
  const d = toDate(input);
  const base = formatDate(d, locale, {
    timeZone: OSLO,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const capitalised = base.charAt(0).toLocaleUpperCase(intlLocaleTag(locale)) + base.slice(1);
  const yearOf = (date: Date) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: OSLO, year: 'numeric' }).format(date);
  const year = yearOf(d);
  return year === yearOf(now) ? capitalised : `${capitalised} ${year}`;
}

/**
 * The date block on a «Neste» row (#2269): `{ weekday: 'Ons', dayMonth: '8.10' }`
 * (nb) / `{ weekday: 'Wed', dayMonth: '8/10' }` (en). Oslo-pinned: the weekday
 * comes from Intl with the Oslo zone, day and month from `osloParts`, so 23:30
 * UTC is the next day in summer. Capitalised (no longer all caps, #2728)
 * without Intl's trailing dot («ons.»). The clock goes beside it with
 * `formatTeeOffTimeLocale`.
 */
export function formatDateBlockOsloLocale(
  date: Date,
  locale: AppLocale,
  zone: string = OSLO,
): { weekday: string; dayMonth: string } {
  const tag = intlLocaleTag(locale);
  const short = new Intl.DateTimeFormat(tag, { timeZone: zone, weekday: 'short' })
    .format(date)
    .replace(/\.$/, '');
  const weekday = short.charAt(0).toLocaleUpperCase(tag) + short.slice(1);
  const { day, month } = zoneParts(date, zone);
  const separator = locale === 'no' ? '.' : '/';
  return { weekday, dayMonth: `${day}${separator}${month + 1}` };
}

/**
 * Locale-aware short date with year.
 *
 * Norwegian ('no'): delegates to legacy helper → "14. mai 2026" (byte-identical).
 * English ('en'):   "14 May 2026" — day numeric, month short, year numeric (en-GB).
 *
 * Note: reads the host timezone (Date#getDate etc.), which is UTC on Vercel.
 * Only for plain dates: a `date` column rendered on the server, or a local
 * date set to 12:00 (as the liga pages do). A bare `YYYY-MM-DD` parses as UTC
 * midnight, so west of UTC it reads as the day before. A timestamp goes
 * through `formatShortOsloDateWithYearLocale` instead (#2339).
 */
export function formatShortDateWithYearLocale(
  input: Date | string,
  locale: AppLocale,
): string {
  if (locale === 'no') return formatShortDateNbWithYearLegacy(input);
  const d = input instanceof Date ? input : new Date(input);
  return d.toLocaleDateString(intlLocaleTag(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Locale-aware short date WITHOUT year.
 *
 * Norwegian ('no'): delegates to legacy helper → "14. mai" (byte-identical).
 * English ('en'):   "14 May" — day numeric, month short (en-GB, no year).
 *
 * Note: reads the host timezone (Date#getDate etc.), which is UTC on Vercel.
 * Only for plain dates: a `date` column rendered on the server, or a local
 * date set to 12:00. A bare `YYYY-MM-DD` parses as UTC midnight, so west of
 * UTC it reads as the day before. A timestamp goes through
 * `formatShortOsloDayMonthLocale` instead (#2339).
 */
export function formatShortDateLocale(
  input: Date | string,
  locale: AppLocale,
): string {
  if (locale === 'no') return formatShortDateNbLegacy(input);
  const d = input instanceof Date ? input : new Date(input);
  return d.toLocaleDateString(intlLocaleTag(locale), {
    day: 'numeric',
    month: 'short',
  });
}

// ---------------------------------------------------------------------------
// Constants shared between formatRelativeLocale and its tests.
// ---------------------------------------------------------------------------
const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const MONTH_MS = 30 * DAY_MS;

/**
 * Locale-aware relative time string.
 *
 * Norwegian ('no'): delegates byte-identically to `formatRelativeNb` (same
 * Intl.RelativeTimeFormat thresholds and phrasing).
 * English ('en'):   mirrors the same 6-tier ladder with idiomatic English
 * using `Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' })` — e.g.
 * "just now", "5 minutes ago", "yesterday", "2 weeks ago".
 *
 * Both paths floor negative diffs to 0 (server clock-skew safeguard).
 * `nowMs` defaults to `Date.now()` and is injectable for tests.
 */
export function formatRelativeLocale(
  iso: string,
  locale: AppLocale,
  nowMs: number = Date.now(),
  opts: { shortMinutes?: boolean } = {},
): string {
  // #2263: the inbox writes minutes short («for 2 min siden» / «2 min ago»),
  // as the design has it. Hand-written rather than Intl `style: 'short'`, which
  // would also shorten hours («for 1 t siden») and varies between engines.
  if (opts.shortMinutes) {
    const diff = Math.max(0, nowMs - new Date(iso).getTime());
    if (diff >= MINUTE_MS && diff < HOUR_MS) {
      const n = Math.round(diff / MINUTE_MS);
      if (n < 60) return locale === 'no' ? `for ${n} min siden` : `${n} min ago`;
    }
  }
  if (locale === 'no') return formatRelativeNbLegacy(iso, nowMs);

  const thenMs = new Date(iso).getTime();
  if (!Number.isFinite(thenMs)) return '';
  const diff = Math.max(0, nowMs - thenMs);
  const rtf = new Intl.RelativeTimeFormat(intlLocaleTag(locale), {
    numeric: 'auto',
  });

  // Same rules as `formatRelativeNb`: the unit is picked after rounding, and
  // whole days count Oslo calendar dates.
  const seconds = Math.round(diff / SECOND_MS);
  if (seconds < 60) return rtf.format(-seconds, 'second');
  const minutes = Math.round(diff / MINUTE_MS);
  if (minutes < 60) return rtf.format(-minutes, 'minute');
  const hours = Math.round(diff / HOUR_MS);
  if (hours < 24) return rtf.format(-hours, 'hour');
  const days = Math.max(1, osloDayNumber(nowMs) - osloDayNumber(thenMs));
  if (days < 7) return rtf.format(-days, 'day');
  if (diff < MONTH_MS) return rtf.format(-Math.round(diff / WEEK_MS), 'week');
  return rtf.format(-Math.round(diff / MONTH_MS), 'month');
}

/**
 * Locale-aware "A, B and C" list (#2280). Use instead of joining with a
 * hard-coded word such as `' og '`, which leaks Norwegian into English pages.
 */
export function formatListLocale(
  items: readonly string[],
  locale: AppLocale,
  type: 'conjunction' | 'disjunction' = 'conjunction',
): string {
  return new Intl.ListFormat(intlLocaleTag(locale), { type }).format(items);
}

/**
 * Relative time for something from an earlier day, counted in Oslo calendar
 * days rather than hours (#2263, the inbox's TIDLIGERE section): the day
 * before is «i går» / «yesterday» whether it was 23:00 or 08:00, two to six
 * days back is «for N dager siden» / «N days ago», and a week or more uses the
 * week/month scale of `formatRelativeLocale`. An instant on the same Oslo day
 * falls back to `formatRelativeLocale` with short minutes.
 *
 * Oslo-pinned (#648), so the UTC server and the browser agree on the day.
 */
export function formatRelativeDayLocale(
  iso: string,
  locale: AppLocale,
  nowMs: number = Date.now(),
): string {
  const thenMs = new Date(iso).getTime();
  const days = Math.max(0, osloDayNumber(nowMs) - osloDayNumber(thenMs));
  if (days === 0) return formatRelativeLocale(iso, locale, nowMs, { shortMinutes: true });

  const tag = intlLocaleTag(locale);
  if (days === 1) {
    return new Intl.RelativeTimeFormat(tag, { numeric: 'auto' }).format(-1, 'day');
  }
  if (days < 7) {
    // Intl's nb-NO says «i forgårs» / «for 3 døgn siden»; the inbox wants days.
    if (locale === 'no') return `for ${days} dager siden`;
    return new Intl.RelativeTimeFormat(tag, { numeric: 'always' }).format(-days, 'day');
  }
  const rtf = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' });
  if (days < 30) return rtf.format(-Math.round(days / 7), 'week');
  return rtf.format(-Math.round(days / 30), 'month');
}

// ---------------------------------------------------------------------------
// Short UTC day+month helper (#566 Fase 2d prerequisites).
//
// Used by LigaRoundRow.formatWindowDate («12. mai, 14:30» style) and by
// CreateLigaForm's MONTHS_ABBR round-preview sentence.
//
// IMPORTANT: Intl nb-NO with { day: 'numeric', month: 'short' } produces
// 'jan.' (trailing dot) for some months and 'mars'/'juni'/'juli' instead of
// 'mar'/'jun'/'jul'. Neither matches the legacy hand-rolled array, so the 'no'
// path replicates it explicitly — byte-identical output is a hard requirement
// (5 snapshot tests assert exact Norwegian strings, plus LigaRoundRow render).
// ---------------------------------------------------------------------------

const NO_MONTHS_SHORT = [
  'jan', 'feb', 'mar', 'apr', 'mai', 'jun',
  'jul', 'aug', 'sep', 'okt', 'nov', 'des',
] as const;

/**
 * Short month abbreviation for the given 0-based month index.
 *
 * Norwegian ('no'): uses the legacy hand-rolled array — byte-identical to
 * the in-file MONTHS_ABBR constant in CreateLigaForm and LigaRoundRow.
 * English ('en'):   3-letter capitalised abbreviation via en-GB Intl.
 */
export function shortMonthLocale(monthIndex: number, locale: AppLocale): string {
  if (locale === 'no') return NO_MONTHS_SHORT[monthIndex];
  // Probe a fixed day (15) to avoid month-boundary ambiguity.
  const probe = new Date(Date.UTC(2000, monthIndex, 15));
  return new Intl.DateTimeFormat(intlLocaleTag(locale), {
    timeZone: 'UTC',
    month: 'short',
  }).format(probe);
}

/**
 * Locale-aware long month + year, e.g. «juni 2026» / "June 2026". Used for the
 * spill-arkiv month-group headings (#571).
 *
 * Norwegian ('no'): delegates to `formatMonthLongNb` (byte-identical lowercase
 *   month + year, local date-getters).
 * English ('en'):   en-GB Intl `month: 'long'` + year.
 *
 * Reads the host timezone, so the caller passes a date in the middle of the
 * month; `groupFinishedByMonth` finds the Oslo month first (#2339).
 */
export function formatMonthLongLocale(
  iso: string | Date,
  locale: AppLocale,
): string {
  if (locale === 'no') return formatMonthLongNb(iso);
  const d = iso instanceof Date ? iso : new Date(iso);
  return new Intl.DateTimeFormat(intlLocaleTag(locale), {
    month: 'long',
    year: 'numeric',
  }).format(d);
}

/**
 * Locale-aware short day + month string, UTC-based.
 *
 * Norwegian ('no'): «12. mai» — byte-identical to LigaRoundRow.formatWindowDate
 *   and CreateLigaForm month-preview sentence (uses legacy NO_MONTHS_SHORT).
 * English ('en'):   «12 May» — en-GB Intl, no trailing dot on day.
 *
 * Input: ISO timestamp string (e.g. '2026-05-12T14:30:00Z').
 * UTC date-getters are used so the output matches the stored UTC value
 * (same as LigaRoundRow's current getUTCDate / getUTCMonth calls).
 */
export function formatShortUTCDayMonthLocale(iso: string, locale: AppLocale): string {
  const d = new Date(iso);
  const day = d.getUTCDate();
  const monthIdx = d.getUTCMonth();

  if (locale === 'no') {
    return `${day}. ${NO_MONTHS_SHORT[monthIdx]}`;
  }

  // Locale-driven Intl with timeZone UTC for consistent output (nb-NO above).
  const fmt = new Intl.DateTimeFormat(intlLocaleTag(locale), {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
  const parts = fmt.formatToParts(d);
  const dayStr = parts.find((p) => p.type === 'day')?.value ?? String(day);
  const monthStr = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${dayStr} ${monthStr}`;
}

/**
 * Dagen fra `formatToParts`, uten null foran. en-GB skriver dagen med to sifre
 * når måneden også er et tall («01/09»), og en dato skrives «1. sep» (#2265).
 */
function dayPart(parts: Intl.DateTimeFormatPart[]): string {
  const value = parts.find((p) => p.type === 'day')?.value ?? '';
  return value === '' ? '' : String(Number(value));
}

/**
 * Oslo-based sibling of `formatShortUTCDayMonthLocale`: short day + month in
 * Europe/Oslo wall-clock, so it pairs with `formatTeeOffTimeLocale` for an
 * admin-facing window label that matches the time the admin actually picked.
 *
 * Norwegian ('no'): «12. mai» (legacy NO_MONTHS_SHORT, Oslo month index).
 * English ('en'):   «12 May» (en-GB Intl in Oslo).
 *
 * Input: ISO timestamp string or a Date. Unlike the UTC variant, the day/month
 * are read in Oslo time — a `23:32Z` instant in June is «15. jun» here (Oslo has
 * rolled past midnight) but «14. jun» under UTC. This is why admin surfaces that
 * must match the organiser's wall-clock (game-protocol date, Klubbhuset greeting,
 * dashboard «last signed/published») route their dates through here (#637/#646).
 */
export function formatShortOsloDayMonthLocale(
  input: string | Date,
  locale: AppLocale,
): string {
  const d = toDate(input);
  if (locale === 'no') {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: OSLO,
      day: 'numeric',
      month: 'numeric',
    }).formatToParts(d);
    const dayStr = dayPart(parts);
    const monthIdx = Number(parts.find((p) => p.type === 'month')?.value ?? '1') - 1;
    return `${dayStr}. ${NO_MONTHS_SHORT[monthIdx]}`;
  }
  const parts = new Intl.DateTimeFormat(intlLocaleTag(locale), {
    timeZone: OSLO,
    day: 'numeric',
    month: 'short',
  }).formatToParts(d);
  const dayStr = parts.find((p) => p.type === 'day')?.value ?? '';
  const monthStr = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${dayStr} ${monthStr}`;
}

/**
 * Oslo-pinned sibling of `formatShortDateWithYearLocale`: short day + month +
 * year read in Europe/Oslo wall-clock. Used for liga round-window labels so a
 * timestamptz boundary near midnight Oslo renders the correct calendar date on
 * a UTC Vercel server, instead of drifting to the adjacent day (#687).
 *
 * Norwegian ('no'): «30. jun 2026» (legacy NO_MONTHS_SHORT, Oslo month index).
 * English ('en'):   «30 Jun 2026» (en-GB Intl pinned to Oslo).
 *
 * Input: ISO timestamp string or a Date. Day/month/year are all Oslo wall-clock
 * — a `21:59:00Z` instant in June («30. jun» Oslo) stays on the 30th here even
 * though UTC has not yet rolled past midnight.
 */
export function formatShortOsloDateWithYearLocale(
  input: string | Date,
  locale: AppLocale,
): string {
  const d = toDate(input);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: OSLO,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  }).formatToParts(d);
  const dayStr = dayPart(parts);
  const yearStr = parts.find((p) => p.type === 'year')?.value ?? '';
  const monthIdx = Number(parts.find((p) => p.type === 'month')?.value ?? '1') - 1;
  if (locale === 'no') {
    return `${dayStr}. ${NO_MONTHS_SHORT[monthIdx]} ${yearStr}`;
  }
  return `${dayStr} ${shortMonthLocale(monthIdx, locale)} ${yearStr}`;
}

/**
 * Locale-aware long date in Europe/Oslo wall-clock: «24. juli 2026» (nb) /
 * «24 July 2026» (en-GB). Oslo-pinned so a `now + N days` expiry timestamp near
 * midnight renders the correct calendar date on a UTC server. Uses the full
 * month name (unlike the short-month siblings) for friendly prose — the invite
 * deadline line in the invite mail (#1179). Long month names are correct in
 * nb-NO Intl (no trailing-dot / abbreviation quirks — those only affect SHORT
 * month), so `.format()` is safe here without the formatToParts dance.
 */
export function formatLongDateOsloLocale(
  input: DateInput,
  locale: AppLocale,
  zone: string = OSLO,
): string {
  return new Intl.DateTimeFormat(intlLocaleTag(locale), {
    timeZone: zone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(toDate(input));
}

/**
 * 24-hour «HH:MM» in Europe/Oslo wall-clock (#646). Locale-independent — the
 * 24-hour clock renders identically for 'no' and 'en' — but pinned to Oslo so
 * the Klubbhuset activity log shows the time the action actually happened in
 * Norway, not the UTC server time.
 */
export function formatHHMMOslo(input: DateInput, zone: string = OSLO): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(toDate(input));
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  // Intl may render midnight as '24' on some engines — normalise.
  const h = hour === '24' ? '00' : hour;
  return `${h}:${minute}`;
}

/**
 * Locale-independent classifier for a tee-off countdown.
 *
 * Returns which tier the remaining time falls in plus the numbers to render —
 * the actual phrasing lives in the message catalog (`game.waitingRoom.countdown.*`)
 * so every locale gets its own wording via next-intl ICU, with no hardcoded
 * English (the N-locale criterion, #845). The arithmetic mirrors
 * `formatCountdown` (lib/format/countdown.ts, the app's waiting-room countdown
 * since #2219) so the catalog's `no` strings render byte-identically to it.
 */
export type CountdownParts =
  | { kind: 'soon' }
  | { kind: 'seconds'; n: number }
  | { kind: 'minutes'; n: number }
  | { kind: 'hoursMinutes'; h: number; m: number }
  | { kind: 'days'; n: number };

export function countdownParts(msUntilTeeOff: number): CountdownParts {
  if (msUntilTeeOff <= 0) return { kind: 'soon' };

  const totalSeconds = Math.floor(msUntilTeeOff / 1000);
  if (totalSeconds < 60) return { kind: 'seconds', n: totalSeconds };

  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) return { kind: 'minutes', n: totalMinutes };

  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    return { kind: 'hoursMinutes', h: totalHours, m: totalMinutes - totalHours * 60 };
  }

  return { kind: 'days', n: Math.floor(totalHours / 24) };
}
