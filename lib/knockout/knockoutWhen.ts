import type { AppLocale } from '@/i18n/routing';
import { formatTeeOffClockLocale, formatWeekdayAndDay } from '@/lib/i18n/format';

/** The day and the clock of a ball, in the knockout's own time zone (#3199), on the web. */
export const knockoutWhen = (locale: AppLocale) => (teeOffAt: string, timeZone: string | null) => {
  const at = new Date(teeOffAt);
  return {
    day: formatWeekdayAndDay(at, locale, timeZone ?? undefined),
    clock: formatTeeOffClockLocale(at, locale, timeZone),
  };
};
