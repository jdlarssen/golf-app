import { osloParts } from '@/lib/format/teeOff';
import { parseOsloDateTimeLocal } from './gamePayload';
import { organizerNoticesApply } from './organizerNoticeRules';
import { startGroupsOf, type TeeTimePlayer, type TeeTimeRound } from './flightTeeTimes';

// The evening before a scheduled round (#2483): the organiser hears how many
// have confirmed and who has not answered, once per round. Pure rules; the
// sweep is `app/api/cron/evening-before/route.ts` and the sending
// `lib/notifications/eveningStatusNotice.ts`.
//
// Later that evening (#2450) every player on the list hears when, where and
// with whom: `isPlayerReminderDue` and the helpers below it. The sending is
// `lib/notifications/playerEveningReminder.ts`, from the same sweep.
//
// Days are Oslo calendar days, compared as «YYYY-MM-DD» keys, never as
// midnights: the day the clocks change is 23 or 25 hours long, so «now + 24
// hours» is not «tomorrow».

/** The varsel is due from this hour, Oslo time (the owner's answer 2026-11-16: «Kl. 18»). */
export const EVENING_NOTICE_HOUR = 18;

/** Names the varsel carries; the rest is a count («og 2 til»). */
export const UNANSWERED_NAMES_MAX = 3;

/**
 * #2450: the players' reminder is due from this hour, Oslo time (the owner's
 * answer 2026-12-21: «Ja, kl. 20.00»). Before quiet hours (22–07).
 */
export const PLAYER_REMINDER_HOUR = 20;

/** #2450: a round set up less than this before its tee-off gets no reminder. */
export const PLAYER_REMINDER_MIN_LEAD_MS = 24 * 60 * 60 * 1000;

/**
 * #2450: how far the players' sweep window reaches past tomorrow's Oslo
 * midnights. `parseOsloDateTimeLocal` reads a day's offset at noon, so on the
 * two days the clocks change a midnight comes out an hour off; two hours on
 * each side keep the whole of tomorrow inside.
 */
const PLAYER_WINDOW_MARGIN_MS = 2 * 60 * 60 * 1000;

/** The game fields the rule reads. */
export type EveningGame = {
  status: string;
  scheduled_tee_off_at: string | null;
  created_at: string;
  created_by: string | null;
  tournament_id: string | null;
  source_game_id: string | null;
  league_round_id: string | null;
  organizer_evening_notice_sent_at: string | null;
};

/** One row of the list, with `users.is_guest` beside it. */
export type EveningRosterRow = {
  user_id: string;
  withdrawn_at: string | null;
  accepted_at: string | null;
  is_guest: boolean;
};

const pad = (n: number) => String(n).padStart(2, '0');

function osloDateKey(ms: number): string {
  const { year, month, day } = osloParts(new Date(ms));
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

function dayBefore(key: string): string {
  return shiftDay(key, -1);
}

function dayAfter(key: string): string {
  return shiftDay(key, 1);
}

function shiftDay(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

/** `hour`:00 Oslo on the given Oslo day, as an instant. */
function noticeHourOn(key: string, hour: number): number {
  // 18:00 and 20:00 are past the 02:00/03:00 clock change, so the day's noon
  // offset that `parseOsloDateTimeLocal` probes is the offset then too.
  return Date.parse(parseOsloDateTimeLocal(`${key}T${pad(hour)}:00`)); // Oslo med vilje, #3099
}

/**
 * Is the organiser's evening varsel due for this round now? All of:
 *  - the round is scheduled and has a tee-off;
 *  - the organiser messages apply (`organizerNoticesApply`: an organiser, not a
 *    cup match, not a derived game), and it is not a league flight;
 *  - it has not been sent (`organizer_evening_notice_sent_at` is null);
 *  - it is the Oslo day before the tee-off, at or after EVENING_NOTICE_HOUR;
 *  - the round was set up before that hour: one set up later that evening
 *    gets nothing;
 *  - someone else than the organiser is on the list, not withdrawn and not a
 *    guest: a solo round has nobody to wait for.
 *
 * ONE RULE, THREE PLACES: the route's candidate query and the cron gate in
 * 0242 select the rounds this can say yes to. Change all three together.
 */
export function isEveningNoticeDue(
  game: EveningGame,
  roster: readonly EveningRosterRow[],
  now: number,
): boolean {
  if (game.status !== 'scheduled' || !game.scheduled_tee_off_at) return false;
  if (!organizerNoticesApply(game) || game.league_round_id != null) return false;
  if (game.organizer_evening_notice_sent_at != null) return false;

  const eveningKey = dayBefore(osloDateKey(Date.parse(game.scheduled_tee_off_at)));
  if (osloDateKey(now) !== eveningKey) return false;
  const dueAt = noticeHourOn(eveningKey, EVENING_NOTICE_HOUR);
  if (now < dueAt) return false;
  if (Date.parse(game.created_at) >= dueAt) return false;

  return roster.some((r) => r.user_id !== game.created_by && r.withdrawn_at == null && !r.is_guest);
}

/**
 * Is the round tomorrow, on the Oslo calendar, seen from `now`? «Klar for i
 * morgen?» says «i morgen» only then, and «Klar for runden?» otherwise.
 */
export function isTomorrowInOslo(teeOffIso: string, now: number): boolean {
  return osloDateKey(now) === dayBefore(osloDateKey(Date.parse(teeOffIso)));
}

/**
 * What the sweep asks the database for at `now`. Closed before
 * EVENING_NOTICE_HOUR Oslo. The tee-off range is a superset (the next 48
 * hours) so a 23- or 25-hour day is never cut short; `isEveningNoticeDue`
 * decides per round.
 */
export function eveningSweepWindow(now: number): {
  open: boolean;
  teeOffAfter: string;
  teeOffBefore: string;
  createdBefore: string;
} {
  return {
    open: osloParts(new Date(now)).hour >= EVENING_NOTICE_HOUR,
    teeOffAfter: new Date(now).toISOString(),
    teeOffBefore: new Date(now + 48 * 60 * 60 * 1000).toISOString(),
    createdBefore: new Date(noticeHourOn(osloDateKey(now), EVENING_NOTICE_HOUR)).toISOString(),
  };
}

/**
 * Who has confirmed and who has not answered. Everyone not withdrawn counts
 * in `total`. A guest counts as confirmed: the organiser vouched for them, and
 * they cannot answer or be reminded (#1009). The organiser counts when on the
 * list. Email invitations without an account are not on the list, so not here.
 */
export function eveningCounts<T extends EveningRosterRow>(
  roster: readonly T[],
): { confirmed: T[]; unanswered: T[]; total: number } {
  const active = roster.filter((r) => r.withdrawn_at == null);
  return {
    confirmed: active.filter((r) => r.accepted_at != null || r.is_guest),
    unanswered: active.filter((r) => r.accepted_at == null && !r.is_guest),
    total: active.length,
  };
}

/**
 * The names the varsel carries for those who have not answered: up to
 * UNANSWERED_NAMES_MAX, the rest as a count. A missing name is counted, not
 * shown, so the payload never holds a placeholder in the sender's language.
 */
export function summarizeUnanswered(names: readonly (string | null)[]): {
  unanswered_names: string[];
  unanswered_more: number;
} {
  const shown = names
    .filter((n): n is string => n != null && n.trim() !== '')
    .slice(0, UNANSWERED_NAMES_MAX);
  return { unanswered_names: shown, unanswered_more: names.length - shown.length };
}

/** The game fields the players' rule reads (#2450). */
export type PlayerReminderGame = {
  status: string;
  scheduled_tee_off_at: string | null;
  created_at: string;
  evening_reminder: boolean;
  tournament_id: string | null;
  source_game_id: string | null;
  league_round_id: string | null;
  player_evening_reminder_sent_at: string | null;
};

/**
 * Is the players' reminder due for this round now (#2450)? All of:
 *  - the round is scheduled and has a tee-off;
 *  - the organiser's switch is on (`evening_reminder`);
 *  - not a cup match, not a derived game, not a league flight: those have
 *    their own messages;
 *  - it has not been sent (`player_evening_reminder_sent_at` is null);
 *  - it is the Oslo day before the tee-off, at or after PLAYER_REMINDER_HOUR;
 *  - the round was set up at least 24 hours before the tee-off: a round set
 *    up less than a day before gets none.
 * Who gets it is `playerReminderTargets`; a round with nobody is still due, so
 * the sweep stamps it and it leaves the candidates.
 *
 * ONE RULE, THREE PLACES: the route's second candidate query and the cron
 * gate in 0272 select the rounds this can say yes to. Change all three
 * together.
 */
export function isPlayerReminderDue(game: PlayerReminderGame, now: number): boolean {
  if (game.status !== 'scheduled' || !game.scheduled_tee_off_at) return false;
  if (!game.evening_reminder) return false;
  if (game.tournament_id != null || game.source_game_id != null || game.league_round_id != null) {
    return false;
  }
  if (game.player_evening_reminder_sent_at != null) return false;

  const teeOff = Date.parse(game.scheduled_tee_off_at);
  const eveningKey = dayBefore(osloDateKey(teeOff));
  if (osloDateKey(now) !== eveningKey) return false;
  if (now < noticeHourOn(eveningKey, PLAYER_REMINDER_HOUR)) return false;
  return Date.parse(game.created_at) <= teeOff - PLAYER_REMINDER_MIN_LEAD_MS;
}

/**
 * What the players' pass asks the database for at `now` (#2450). Closed before
 * PLAYER_REMINDER_HOUR Oslo. The tee-off range is tomorrow's Oslo date, with
 * PLAYER_WINDOW_MARGIN_MS on each side, so overmorrow's rounds and the rest of
 * tonight never take a place in the batch. `isPlayerReminderDue` decides per
 * round, also the 24 hours since the round was set up (a comparison of two
 * columns, which the query cannot make).
 */
export function playerReminderSweepWindow(now: number): {
  open: boolean;
  teeOffAfter: string;
  teeOffBefore: string;
} {
  const tomorrow = dayAfter(osloDateKey(now));
  const start = Date.parse(parseOsloDateTimeLocal(`${tomorrow}T00:00`)) - PLAYER_WINDOW_MARGIN_MS; // Oslo med vilje, #3099
  const end = Date.parse(parseOsloDateTimeLocal(`${dayAfter(tomorrow)}T00:00`)) + PLAYER_WINDOW_MARGIN_MS; // Oslo med vilje, #3099
  return {
    open: osloParts(new Date(now)).hour >= PLAYER_REMINDER_HOUR,
    teeOffAfter: new Date(Math.max(now, start)).toISOString(),
    teeOffBefore: new Date(end).toISOString(),
  };
}

/**
 * Who gets the players' reminder (#2450): everyone on the list who has not
 * withdrawn and is not a guest, but not the organiser, who had their own
 * status at EVENING_NOTICE_HOUR. A player who has not answered the invitation
 * is on the list, so is reminded. Email invitations without an account are not
 * on the list, so not here.
 */
export function playerReminderTargets<T extends EveningRosterRow>(
  roster: readonly T[],
  createdBy: string | null,
): T[] {
  return roster.filter((r) => r.user_id !== createdBy && r.withdrawn_at == null && !r.is_guest);
}

/**
 * The player's start group and the others in it (#2450): «flight 1 med Marte,
 * Jonas og Anders». The group is the one the round goes out in
 * (`startGroupsOf`), which is the side or the team in some formats, not always
 * `flight_number`. Withdrawn players are left out; guests are in, they play.
 * `null` when the round goes out as one group, or the player has no group.
 */
export function flightOf<P extends TeeTimePlayer>(
  round: TeeTimeRound<P>,
  userId: string,
): { flight: number; mates: P[] } | null {
  const group = startGroupsOf(round).find((g) => g.players.some((p) => p.user_id === userId));
  if (!group) return null;
  return { flight: group.group, mates: group.players.filter((p) => p.user_id !== userId) };
}

/**
 * The flight mates the reminder names (#2450): up to UNANSWERED_NAMES_MAX first
 * names, the rest as a count, like the organiser's status. A missing name is
 * counted, not shown.
 */
export function summarizeFlightMates(names: readonly (string | null)[]): {
  flight_mates: string[];
  flight_mates_more: number;
} {
  const { unanswered_names, unanswered_more } = summarizeUnanswered(names);
  return { flight_mates: unanswered_names, flight_mates_more: unanswered_more };
}
