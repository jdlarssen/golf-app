import 'server-only';
import { inBundle } from '@/lib/games/roundBundle';
import { gameOrganiserAccess } from '@/lib/api/appAuth';
import { isMiniCupRosterLocked } from '@/lib/games/miniCupGuard';
import { clampGenderToTee } from '@/lib/games/clampGenderToTee';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { findGuestIds, type GuestTee } from '@/lib/games/createGuestPlayer';
import { findForeignGuestIds } from '@/lib/games/guestOwnership';
import { TEE_EMBED } from '@/lib/games/joinTeeGenders';
import { isRosterFull, organizerPlayerCap, TEAM_FORMAT_PLAYER_CAP } from '@/lib/games/teamFormatLimits';
import { teeAvailabilityOf, teeChoiceToDb } from '@/lib/games/teeChoice';
import type { TeeBoxRatings } from '@/lib/games/teeRating';
import { getAdminClient } from '@/lib/supabase/admin';

/**
 * Guest rows on a planned round, for the native app (#3097): the wizard's
 * guests at publish, and «+ Gjest» under «Styr spillere».
 *
 * A guest row must go in with the service role: the insert guard (0115, now
 * `is_invite_eligible` in 0259) refuses a guest for a signed-in client,
 * because a guest is neither a friend, a co-player nor a club member. The
 * web's publish action writes its guest rows the same way
 * (`createGameInternal`), after the same two lookups as here. Since the
 * service role passes every database guard, this file IS the guard on this
 * path:
 *
 * 1. the caller organises the round (`gameOrganiserAccess`);
 * 2. the round is planned (`status = 'scheduled'`): a started round has frozen
 *    its handicaps, and a draft is the web's; and it is not a cup group's
 *    scorecard or a match that reads another round (`bundleLock`);
 * 3. every id is a guest (`findGuestIds`), and one the caller may use
 *    (`findForeignGuestIds`, the SQL rule `guest_usable_by`);
 * 4. the format has room (`organizerPlayerCap`, `isRosterFull`).
 *
 * The write is an upsert on `(game_id, user_id)`: when the app's first try
 * saved the rows but the answer never came back, the next try overwrites them
 * instead of failing or adding a second row. `accepted_at` is set, because a
 * guest can never confirm for themselves (`createGuestPlayer`). The tee
 * category is clamped to the round's tee, like every other join path (#2437).
 */

export type GuestRowInput = {
  user_id: string;
  team_number: number | null;
  flight_number: number | null;
  tee: GuestTee;
};

export type AddGuestRowsRefusal =
  | 'invalid_body'
  | 'not_found'
  | 'forbidden'
  | 'not_guest'
  | 'foreign_guest'
  | 'game_locked'
  | 'cup_roster_locked'
  | 'game_full'
  | 'db_players';

export type AddGuestRowsResult =
  | { ok: true; added: number }
  | { ok: false; reason: AddGuestRowsRefusal };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function slotNumber(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : undefined;
}

/**
 * The body's rows, or `null` when the body is not a list of 1–40 distinct
 * guests with a uuid, a tee category and an optional team and flight.
 */
export function parseGuestRows(raw: unknown): GuestRowInput[] | null {
  if (raw === null || typeof raw !== 'object') return null;
  const players = (raw as { players?: unknown }).players;
  if (!Array.isArray(players) || players.length === 0 || players.length > TEAM_FORMAT_PLAYER_CAP) {
    return null;
  }
  const rows: GuestRowInput[] = [];
  for (const entry of players) {
    if (entry === null || typeof entry !== 'object') return null;
    const row = entry as Record<string, unknown>;
    const userId = row.user_id;
    const tee = row.tee;
    const team = slotNumber(row.team_number);
    const flight = slotNumber(row.flight_number);
    if (typeof userId !== 'string' || !UUID.test(userId)) return null;
    if (tee !== 'M' && tee !== 'D' && tee !== 'J') return null;
    if (team === undefined || flight === undefined) return null;
    if (rows.some((r) => r.user_id === userId)) return null;
    rows.push({ user_id: userId, team_number: team, flight_number: flight, tee });
  }
  return rows;
}

export async function addGuestRowsCore({
  gameId,
  actorUserId,
  players,
}: {
  gameId: string;
  actorUserId: string;
  players: readonly GuestRowInput[];
}): Promise<AddGuestRowsResult> {
  const access = await gameOrganiserAccess(actorUserId, gameId);
  if (access === 'game_not_found') return { ok: false, reason: 'not_found' };
  if (access === 'not_organiser') return { ok: false, reason: 'forbidden' };

  const admin = getAdminClient();
  const { data: game, error: gameError } = await admin
    .from('games')
    .select(`id, status, game_mode, mode_config, is_round_card, source_game_id, tournament_id, ${TEE_EMBED}`)
    .eq('id', gameId)
    .maybeSingle<{
      id: string;
      status: string;
      game_mode: string;
      mode_config: { team_size?: number } | null;
      is_round_card: boolean;
      source_game_id: string | null;
      tournament_id: string | null;
      tee_boxes: TeeBoxRatings | null;
    }>();
  if (gameError) {
    console.error('[addGuestRowsCore] game read failed', { gameId, error: gameError });
    return { ok: false, reason: 'db_players' };
  }
  if (!game) return { ok: false, reason: 'not_found' };
  if (game.status !== 'scheduled') return { ok: false, reason: 'game_locked' };
  if (await inBundle(admin, gameId, game)) return { ok: false, reason: 'cup_roster_locked' };

  const ids = players.map((p) => p.user_id);
  const guestIds = await findGuestIds(ids);
  // A failed lookup gives an empty set, so it refuses here too.
  if (ids.some((id) => !guestIds.has(id))) return { ok: false, reason: 'not_guest' };
  try {
    const foreign = await findForeignGuestIds(actorUserId, ids);
    if (foreign.size > 0) return { ok: false, reason: 'foreign_guest' };
  } catch (lookupError) {
    console.error('[addGuestRowsCore] guest lookup failed', { gameId, error: lookupError });
    return { ok: false, reason: 'db_players' };
  }

  const cap = organizerPlayerCap(game.game_mode, game.mode_config);
  if (cap !== null) {
    const { data: active, error: countError } = await admin
      .from('game_players')
      .select('user_id')
      .eq('game_id', gameId)
      .is('withdrawn_at', null);
    if (countError) {
      console.error('[addGuestRowsCore] roster read failed', { gameId, error: countError });
      return { ok: false, reason: 'db_players' };
    }
    // A guest already on the roster (an earlier try) is not counted twice.
    const incoming = new Set(ids);
    const others = (active ?? []).filter((r) => !incoming.has(r.user_id)).length;
    // Full when there is no room for the last of them.
    if (isRosterFull(cap, others + ids.length - 1)) return { ok: false, reason: 'game_full' };
  }

  const avail = teeAvailabilityOf(game.tee_boxes ?? null);
  const acceptedAt = new Date().toISOString();
  const rows = players.map((p) => ({
    game_id: gameId,
    user_id: p.user_id,
    team_number: p.team_number,
    flight_number: p.flight_number,
    // A guest has no gender (J stores none): `null` keeps the first-available set.
    tee_gender: teeChoiceToDb(clampGenderToTee(p.tee, avail, null)),
    course_handicap: null,
    accepted_at: acceptedAt,
  }));
  const { data: written, error: writeError } = await admin
    .from('game_players')
    .upsert(rows, { onConflict: 'game_id,user_id' })
    .select('user_id');
  // Trap 2: no error and fewer rows than sent is a failure too.
  if (writeError || (written ?? []).length !== rows.length) {
    console.error('[addGuestRowsCore] guest rows not written', {
      gameId,
      sent: rows.length,
      written: (written ?? []).length,
      error: writeError,
    });
    // #3199: the minicup started after the status was read above.
    return { ok: false, reason: isMiniCupRosterLocked(writeError) ? 'game_locked' : 'db_players' };
  }

  expireGameCache(gameId);
  return { ok: true, added: rows.length };
}
