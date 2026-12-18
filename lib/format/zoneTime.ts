/**
 * Wall-clock time in a named zone (#3099).
 *
 * A round's tee-off is an instant (`games.scheduled_tee_off_at`), and the
 * round remembers the zone of the device that made it (`games.timezone`, an
 * IANA name). These helpers turn a wall clock in that zone into the instant
 * and back, and say which clock applies. Pure TypeScript, no host-zone Date
 * getters: the same instant gives the same wall clock on a UTC server and on
 * any browser.
 *
 * Every number comes from numeric `Intl.DateTimeFormat#formatToParts` with a
 * `timeZone`, never from `timeZoneName` strings such as «GMT+2».
 *
 * The words («lokal tid», «Norsk tid», …) live here, not in `messages/`, so
 * the web and the app say the same thing from one home.
 */

export const OSLO_ZONE = 'Europe/Oslo';

export type ZoneParts = {
  year: number;
  /** 0-indexed, as `Date#getMonth`. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** 0-6, Sunday = 0, as `Date#getDay`. */
  weekday: number;
};

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per zone: lists format many rows in the same zone. Throws RangeError for an unknown zone. */
function formatterFor(zone: string): Intl.DateTimeFormat {
  let fmt = formatters.get(zone);
  if (!fmt) {
    // en-GB gives numeric parts in 24-hour form.
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hour12: false,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(zone, fmt);
  }
  return fmt;
}

function partsWithSecond(date: Date, zone: string): ZoneParts & { second: number } {
  const out = { year: 1970, month: 0, day: 1, hour: 0, minute: 0, second: 0, weekday: 0 };
  for (const p of formatterFor(zone).formatToParts(date)) {
    if (p.type === 'year') out.year = Number(p.value);
    else if (p.type === 'month') out.month = Number(p.value) - 1;
    else if (p.type === 'day') out.day = Number(p.value);
    else if (p.type === 'hour') out.hour = Number(p.value);
    else if (p.type === 'minute') out.minute = Number(p.value);
    else if (p.type === 'second') out.second = Number(p.value);
    else if (p.type === 'weekday') out.weekday = WEEKDAYS[p.value] ?? 0;
  }
  // Some engines render midnight as '24' with hour12: false.
  if (out.hour === 24) out.hour = 0;
  return out;
}

/** The wall-clock parts of `date` in `zone`. Throws RangeError for an unknown zone. */
export function zoneParts(date: Date, zone: string): ZoneParts {
  const { year, month, day, hour, minute, weekday } = partsWithSecond(date, zone);
  return { year, month, day, hour, minute, weekday };
}

/** How far the zone's wall clock is ahead of UTC at instant `ms`, in milliseconds. */
function zoneOffsetMs(ms: number, zone: string): number {
  const whole = ms - (((ms % 1000) + 1000) % 1000);
  const p = partsWithSecond(new Date(whole), zone);
  return Date.UTC(p.year, p.month, p.day, p.hour, p.minute, p.second) - whole;
}

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * A `datetime-local` value («YYYY-MM-DDTHH:mm») read as the wall clock in
 * `zone`, as a UTC ISO string. The offset is found by reading a first guess
 * in the zone and correcting once. The doubled autumn hour falls to the
 * offset after the change (the later instant); a time the spring change
 * skips moves forward by the gap.
 *
 * Throws RangeError for a malformed or impossible value, or an unknown zone.
 */
export function parseDateTimeLocalInZone(local: string, zone: string): string {
  const m = LOCAL_RE.exec(local);
  if (!m) throw new RangeError(`Invalid datetime-local: ${local}`);
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(guess);
  if (
    hour > 23 ||
    minute > 59 ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid datetime-local: ${local}`);
  }
  const first = zoneOffsetMs(guess, zone);
  let instant = guess - first;
  const second = zoneOffsetMs(instant, zone);
  if (second !== first) instant = guess - second;
  return new Date(instant).toISOString();
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The inverse of {@link parseDateTimeLocalInZone}: an instant as the
 * «YYYY-MM-DDTHH:mm» wall clock in `zone`, the value a `datetime-local`
 * field takes. Throws RangeError for an unparseable instant or unknown zone.
 */
export function formatDateTimeLocalInZone(iso: string, zone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid ISO timestamp: ${iso}`);
  const { year, month, day, hour, minute } = zoneParts(d, zone);
  return `${year}-${pad(month + 1)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

/**
 * True for a zone name both `Intl` and Postgres read the same way: an IANA
 * name (`Asia/Dubai`, `UTC`) that `Intl.DateTimeFormat` accepts. Offset
 * strings («+03:00») are refused: Postgres reads their sign the other way.
 */
export function isTimeZone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || !/^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+)*$/.test(zone)) {
    return false;
  }
  try {
    formatterFor(zone);
    return true;
  } catch {
    return false;
  }
}

/** The zone to store: `raw` when it is a zone ({@link isTimeZone}), else Oslo. */
export function resolveTimeZone(raw: unknown): string {
  return isTimeZone(raw) ? raw : OSLO_ZONE;
}

/**
 * This device's zone (the browser's on the web), checked by
 * {@link resolveTimeZone}: Oslo when the engine gives none or one Postgres
 * might read otherwise.
 */
export function browserTimeZone(): string {
  try {
    return resolveTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return OSLO_ZONE;
  }
}

type ZoneLocale = 'no' | 'en' | string;

/**
 * What stands after a round's clock time: nothing for a Norwegian round,
 * « lokal tid» / « local time» for one in another zone. A missing zone is a
 * round from before #3099, which is Norwegian.
 */
export function teeOffZoneSuffix(zone: string | null | undefined, locale: ZoneLocale): string {
  if (!zone || zone === OSLO_ZONE) return '';
  return locale === 'en' ? ' local time' : ' lokal tid';
}

/** «3», «4,5» / «4.5»: hours to at most two decimals. */
function hoursText(hours: number, locale: ZoneLocale): string {
  const text = String(Math.round(hours * 100) / 100);
  return locale === 'en' ? text : text.replace('.', ',');
}

/**
 * The line under the clock in the wizard and on «Flytt runden»: which clock
 * the time is in. «Norsk tid», or «Telefonens tid, 3 timer foran norsk tid»,
 * counted at `atIso` (the tee-off), so summer time on either side is in it.
 *
 * `source` says whose clock it is: `'device'` for a new round (the phone's or
 * the browser's zone), `'round'` for a stored round seen on «Rediger» or
 * «Flytt runden», where the viewer's device may be somewhere else: «Lokal
 * tid, 3 timer foran norsk tid», the same «lokal tid» the round's times carry.
 */
export function zoneOffsetLabel(
  zone: string,
  atIso: string,
  locale: ZoneLocale,
  source: 'device' | 'round' = 'device',
): string {
  const en = locale === 'en';
  if (zone === OSLO_ZONE) return en ? 'Norwegian time' : 'Norsk tid';
  const parsed = Date.parse(atIso);
  const ms = Number.isNaN(parsed) ? Date.now() : parsed;
  const diffHours = (zoneOffsetMs(ms, zone) - zoneOffsetMs(ms, OSLO_ZONE)) / 3_600_000;
  const lead =
    source === 'round' ? (en ? 'Local time' : 'Lokal tid') : en ? "Your phone's time" : 'Telefonens tid';
  if (diffHours === 0) return en ? `${lead}, same as Norwegian time` : `${lead}, samme som norsk tid`;
  const abs = Math.abs(diffHours);
  const n = hoursText(abs, locale);
  if (en) {
    return `${lead}, ${n} ${abs === 1 ? 'hour' : 'hours'} ${diffHours > 0 ? 'ahead of' : 'behind'} Norwegian time`;
  }
  return `${lead}, ${n} ${abs === 1 ? 'time' : 'timer'} ${diffHours > 0 ? 'foran' : 'etter'} norsk tid`;
}
