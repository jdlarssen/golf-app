import type { AppLocale } from '@/i18n/routing';
import {
  formatDate,
  formatShortDayMonthLocale,
  formatTeeOffTimeLocale,
} from '@/lib/i18n/format';
import { OSLO_ZONE, teeOffZoneSuffix, zoneParts } from '@/lib/format/zoneTime';

/**
 * The two fields on the invitation card (#2266): weekday over date, and the
 * tee-off time — «LØRDAG / 3. okt» beside «TEE-OFF / 09:20». All three parts
 * are pinned to Oslo, so the UTC server never shows 07:20 for a 09:20 round
 * (#2270). The card upper-cases the weekday itself.
 *
 * #3099: all three parts are on the round's clock (`zone`, `games.timezone`;
 * Oslo when missing). `time` stays the bare clock; for a round outside Oslo
 * `zoneSuffix` is « lokal tid» / « local time», left off for an Oslo round.
 *
 * `null` for no tee-off or an unparseable one: the card then shows no fields.
 */
export function invitationWhen(
  iso: string | null,
  locale: AppLocale,
  zone: string | null | undefined = OSLO_ZONE,
): { weekday: string; date: string; time: string; zoneSuffix?: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const z = zone || OSLO_ZONE;
  const zoneSuffix = teeOffZoneSuffix(z, locale);
  // `formatShortDayMonthLocale` is Oslo-pinned: hand it noon UTC of the round's
  // calendar day, which is the same day in Oslo all year.
  const p = zoneParts(d, z);
  const roundDay = new Date(Date.UTC(p.year, p.month, p.day, 12));
  return {
    weekday: formatDate(d, locale, { timeZone: z, weekday: 'long' }),
    date: formatShortDayMonthLocale(roundDay, locale),
    time: formatTeeOffTimeLocale(d, locale, z),
    ...(zoneSuffix ? { zoneSuffix } : {}),
  };
}
