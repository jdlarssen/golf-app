import {
  formatDateTimeLocalInZone,
  parseDateTimeLocalInZone,
  zoneParts,
} from '@/lib/format/zoneTime';

// «Flytt runden» (#2480): the quick choices for a new day and time, and the
// one way a chosen day + time becomes an instant. Pure, so the page and the
// action agree. Both count on the round's clock (`games.timezone`, #3099), so
// a round in Dubai moves in Dubai time from a browser in Norway.

export type MoveGameChoices = {
  /** The round's day in its zone, «YYYY-MM-DD». */
  currentDay: string;
  /** The round's clock time in its zone, «HH:mm». */
  currentTime: string;
  /** The round's day, the day after, the same weekday a week later. */
  days: [string, string, string];
  /** An hour before, the round's time, an hour after. */
  times: [string, string, string];
};

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The quick choices for a round that tees off at `teeOffIso` in `zone`. Days
 * count on the zone's calendar (`Date.UTC` over the zone's date, as in
 * `osloWeekendDateKeys`), so neither the host zone nor a clock change can shift
 * a day. Times are wall-clock and wrap past midnight.
 */
export function moveGameChoices(teeOffIso: string, zone: string): MoveGameChoices {
  const { year, month, day, hour, minute } = zoneParts(new Date(teeOffIso), zone);
  const dayAt = (offset: number) => {
    const d = new Date(Date.UTC(year, month, day + offset));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  };
  const timeAt = (offset: number) => `${pad((hour + offset + 24) % 24)}:${pad(minute)}`;
  return {
    currentDay: dayAt(0),
    currentTime: timeAt(0),
    days: [dayAt(0), dayAt(1), dayAt(7)],
    times: [timeAt(-1), timeAt(0), timeAt(1)],
  };
}

/**
 * The instant for a chosen day («YYYY-MM-DD») and time («HH:mm») on the
 * clock in `zone`, or `null` when either is not a real day or time. A date
 * the calendar does not have (30 February) is refused rather than rolled into
 * March: the instant, formatted back in the zone, must give the same day and
 * time.
 */
export function movedTeeOffIso(day: string, time: string, zone: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const local = `${day}T${time}`;
  try {
    const iso = parseDateTimeLocalInZone(local, zone);
    return formatDateTimeLocalInZone(iso, zone) === local ? iso : null;
  } catch {
    return null;
  }
}

/**
 * Whether a save moves the round: there was a stored tee-off and the new one
 * is a different instant. The one rule for «the round moved» (#2480, trap 4):
 * the move page, «Rediger»'s switch and both actions ask it, so the page never
 * offers a notice the server would not send. A first tee-off on a scheduled
 * game (a cup match is made without one) is not a move: nobody had an old time.
 */
export function isTeeOffMove(storedIso: string | null, nextIso: string | null): boolean {
  if (!storedIso || !nextIso) return false;
  const stored = Date.parse(storedIso);
  const next = Date.parse(nextIso);
  return !Number.isNaN(stored) && !Number.isNaN(next) && stored !== next;
}
