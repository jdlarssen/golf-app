import { teeOffZoneSuffix } from '../format/zoneTime';

/**
 * When the round starts, in the round's own zone: «lørdag 8. mai» and «10.00»
 * (artboard 09, #3174), «Saturday 8 May» and «10:00» in English. Null for a
 * round without a start time.
 */
export function startsAt(
  iso: string | null,
  timeZone: string,
  locale: string,
): { day: string; time: string } | null {
  if (!iso) return null;
  const date = new Date(iso);
  const tag = locale === 'en' ? 'en-GB' : 'nb-NO';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat(tag, {
      timeZone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  const clock = [parts.hour, parts.minute].join(locale === 'en' ? ':' : '.');
  return {
    day:
      locale === 'en'
        ? `${parts.weekday} ${parts.day} ${parts.month}`
        : `${parts.weekday} ${parts.day}. ${parts.month}`,
    time: `${clock}${teeOffZoneSuffix(timeZone, locale)}`,
  };
}
