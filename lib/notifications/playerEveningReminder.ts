import 'server-only';
import type { getAdminClient } from '@/lib/supabase/admin';
import { firstName } from '@/lib/firstName';
import { displayNameForOthers } from '@/lib/users/displayName';
import { getPrivateUserFields } from '@/lib/users/privateUserFields';
import { sendPlayerEveningReminder } from '@/lib/mail/playerEveningReminder';
import {
  flightOf,
  isPlayerReminderDue,
  playerReminderTargets,
  summarizeFlightMates,
  type PlayerReminderGame,
} from '@/lib/games/eveningBeforeRules';
import { playerTeeOff, type TeeTimeRound } from '@/lib/games/flightTeeTimes';
import { playerTee } from '@/lib/games/teeRating';
import { expectedTeamSize } from '@/lib/games/teamScope';
import { allSettledInBatches } from '@/lib/async/allSettledInBatches';
import type { GameMode } from '@/lib/scoring/modes/types';
import { inboxPerson } from './inboxSections';
import { notify } from './notify';
import type { NotificationPayload } from './types';

// The players' reminder the evening before a scheduled round (#2450): «I
// morgen: Lørdagsrunden. 09:00 på Byneset North. Gul tee, og du går ut i
// flight 1 med Marte, Jonas og Anders.» The rule lives in
// `lib/games/eveningBeforeRules.ts`; this file reads the list, claims the stamp
// and sends, one varsel per player.
//
// The reminder goes once per round. The claim is the same «win the row» update
// as the organiser's (`runEveningNoticeForGame`): the stamp is set only where
// it is still null, the round still scheduled and the switch still on, and
// only a caller that got the row back sends. Two sweeps that meet therefore
// send nothing twice. Moving the tee-off clears the stamp.
//
// In the app first: `notify` stores the varsel and pushes when the player is
// away. A mail goes only when `notify` says `shouldAlsoSendMail`.

type AdminClient = ReturnType<typeof getAdminClient>;

/** The game the sweep hands over, read by the route. */
export type PlayerReminderSweepGame = PlayerReminderGame & {
  id: string;
  name: string;
  created_by: string | null;
  tee_box_id: string | null;
  game_mode: GameMode;
  mode_config: { team_size?: number } | null;
  tee_interval_minutes: number | null;
  timezone: string;
  courses: { name: string } | null;
};

/** One row of the list as the reminder needs it. */
export type PlayerReminderRosterRow = {
  user_id: string;
  withdrawn_at: string | null;
  accepted_at: string | null;
  flight_number: number | null;
  team_number: number | null;
  tee_box_id: string | null;
  users: { name: string | null; nickname: string | null; email: string | null; is_guest: boolean } | null;
};

const LOG_PREFIX = 'eveningBefore';

/**
 * The reminder one player gets (#2450), from what the sweep read. Pure.
 *  - `tee_off_at`: the player's own start time when the round has start times
 *    per flight (`playerTeeOff`), else the round's tee-off;
 *  - `tee_name`: the player's effective tee (`playerTee`): their own, else the
 *    round's;
 *  - `flight_number` and `flight_mates`: the start group and the first names of
 *    the others in it (`flightOf`), none when the round goes out as one group.
 */
export function playerReminderPayload(input: {
  game: PlayerReminderSweepGame;
  roster: readonly PlayerReminderRosterRow[];
  player: PlayerReminderRosterRow;
  teeNames: ReadonlyMap<string, string>;
}): NotificationPayload<'player_evening_reminder'> {
  const { game, roster, player, teeNames } = input;
  const round: TeeTimeRound<PlayerReminderRosterRow> = {
    game_mode: game.game_mode,
    team_size: expectedTeamSize(game.mode_config),
    scheduled_tee_off_at: game.scheduled_tee_off_at,
    tee_interval_minutes: game.tee_interval_minutes,
    players: roster,
  };
  const teeId = playerTee(player.tee_box_id, game.tee_box_id);
  const flight = flightOf(round, player.user_id);
  // First names as the inbox shows them; a nameless player by the masked
  // address (#2271), never the whole of it.
  const mateNames = (flight?.mates ?? []).map((m) =>
    m.users ? (inboxPerson(displayNameForOthers(m.users))?.short ?? null) : null,
  );
  return {
    game_id: game.id,
    game_name: game.name,
    tee_off_at: playerTeeOff(round, player)?.teeOffAt ?? game.scheduled_tee_off_at!,
    timezone: game.timezone,
    course_name: game.courses?.name ?? null,
    tee_name: teeId ? (teeNames.get(teeId) ?? null) : null,
    flight_number: flight?.flight ?? null,
    ...summarizeFlightMates(mateNames),
  };
}

/**
 * The players' reminder for one round: ask `isPlayerReminderDue`, read the list
 * and the tees, claim the stamp, and send `player_evening_reminder` to every
 * player `playerReminderTargets` names. Answers how many varsler landed.
 *
 * Throws on a failed read or claim, so the route can catch and count it per
 * round and one round never costs the others their reminder. The reads come
 * before the claim, so a failed read never leaves a stamp with nothing sent.
 * The sends are best-effort: one player's failure is logged and the others
 * still get theirs. A round with nobody to remind keeps its stamp, so it
 * leaves the candidates.
 *
 * The varsler go out together, 20 at a time (`allSettledInBatches`, #1544),
 * and the mails after them with one read of names and addresses: a club round
 * of 150 players must be done well inside the route's 60 seconds, since the
 * stamp is already set and a list cut short is never sent again.
 */
export async function runPlayerReminderForGame(
  admin: AdminClient,
  game: PlayerReminderSweepGame,
  now: number,
): Promise<{ notified: number }> {
  if (!isPlayerReminderDue(game, now)) return { notified: 0 };

  const { data, error } = await admin
    .from('game_players')
    .select(
      'user_id, withdrawn_at, accepted_at, flight_number, team_number, tee_box_id, users!game_players_user_id_fkey(name, nickname, email, is_guest)',
    )
    .eq('game_id', game.id)
    .returns<PlayerReminderRosterRow[]>();
  if (error) throw new Error(`${LOG_PREFIX} players roster: ${error.message}`);
  const roster = data ?? [];
  const targets = playerReminderTargets(
    roster.map((r) => ({ ...r, is_guest: r.users?.is_guest === true })),
    game.created_by,
  );

  const teeIds = [
    ...new Set(
      targets
        .map((r) => playerTee(r.tee_box_id, game.tee_box_id))
        .filter((id): id is string => id != null),
    ),
  ];
  const teeNames = new Map<string, string>();
  if (teeIds.length > 0) {
    const { data: tees, error: teesError } = await admin
      .from('tee_boxes')
      .select('id, name')
      .in('id', teeIds)
      .returns<{ id: string; name: string }[]>();
    if (teesError) throw new Error(`${LOG_PREFIX} players tees: ${teesError.message}`);
    for (const tee of tees ?? []) teeNames.set(tee.id, tee.name);
  }

  const stamp = new Date(now).toISOString();
  const { data: won, error: claimError } = await admin
    .from('games')
    .update({ player_evening_reminder_sent_at: stamp })
    .eq('id', game.id)
    .is('player_evening_reminder_sent_at', null)
    .eq('status', 'scheduled')
    .eq('evening_reminder', true)
    .select('id');
  if (claimError) throw new Error(`${LOG_PREFIX} players claim: ${claimError.message}`);
  if (!won || won.length === 0) return { notified: 0 };
  if (targets.length === 0) return { notified: 0 };

  const sends = targets.map((player) => ({
    userId: player.user_id,
    payload: playerReminderPayload({ game, roster, player, teeNames }),
  }));
  const results = await allSettledInBatches(sends, ({ userId, payload }) =>
    notify({ userId, kind: 'player_evening_reminder', payload }),
  );
  let notified = 0;
  const mail: typeof sends = [];
  results.forEach((r, i) => {
    const { userId } = sends[i];
    if (r.status === 'rejected') {
      console.error(`[${LOG_PREFIX}] player reminder notify failed`, { gameId: game.id, userId, err: r.reason });
      return;
    }
    if (r.value.inserted === false) {
      console.error(`[${LOG_PREFIX}] player reminder did not land`, { gameId: game.id, userId });
      return;
    }
    notified += 1;
    if (r.value.shouldAlsoSendMail) mail.push(sends[i]);
  });
  if (notified > 0) {
    await sendMails(admin, game.id, mail);
    return { notified };
  }

  // No varsel landed: give the stamp back (only this run's own), so the next
  // sweep tries again while the evening lasts.
  const { error: releaseError } = await admin
    .from('games')
    .update({ player_evening_reminder_sent_at: null })
    .eq('id', game.id)
    .eq('player_evening_reminder_sent_at', stamp);
  if (releaseError) {
    console.error(`[${LOG_PREFIX}] players release failed`, { gameId: game.id, error: releaseError });
  }
  return { notified: 0 };
}

/**
 * The mail to the players `notify` found off-app, after their varsel landed.
 * One read of names, locales and addresses for all of them, then the mails
 * together. Best-effort: never throws; a failed read or send is logged.
 */
async function sendMails(
  admin: AdminClient,
  gameId: string,
  mail: readonly { userId: string; payload: NotificationPayload<'player_evening_reminder'> }[],
): Promise<void> {
  if (mail.length === 0) return;
  const ids = mail.map((m) => m.userId);
  try {
    const [usersRes, privateFields] = await Promise.all([
      admin
        .from('users')
        .select('id, name, locale')
        .in('id', ids)
        .returns<{ id: string; name: string | null; locale: string | null }[]>(),
      getPrivateUserFields(ids),
    ]);
    if (usersRes.error) throw usersRes.error;
    const users = new Map((usersRes.data ?? []).map((u) => [u.id, u]));
    const results = await allSettledInBatches(mail, async ({ userId, payload }) => {
      const email = privateFields.get(userId)?.email;
      if (!email) return;
      const user = users.get(userId);
      await sendPlayerEveningReminder({
        to: email,
        recipientFirstName: firstName(user?.name ?? null),
        reminder: payload,
        locale: user?.locale ?? null,
      });
    });
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.error(`[${LOG_PREFIX}] player reminder mail failed`, { gameId, userId: ids[i], err: r.reason });
      }
    });
  } catch (err) {
    console.error(`[${LOG_PREFIX}] player reminder mail read failed`, { gameId, err });
  }
}
