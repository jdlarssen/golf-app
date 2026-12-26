import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';
import type { GameMode, GameModeConfig } from '@/lib/scoring/modes/types';
import type { StartType } from './startType';
import { outsideCups } from './signupClosed';
import { notPastTerminDayFilter } from './terminliste';

/**
 * What a club round carries: «Finn turneringer»'s club list reads all of it
 * (base info only, safe to show, #1022), the Klubbhus room reads the tee-off
 * (#2493).
 */
export const UPCOMING_CLUB_GAME_SELECT =
  'id, name, short_id, scheduled_tee_off_at, registration_mode, status, signups_closed_at, signup_deadline, created_by, group_id, game_mode, mode_config, hole_segment, hole_from, hole_to, start_type, timezone, tournament_id, is_round_card, source_game_id, courses(name), groups(name)';

/** The Json/text columns the select narrows with `overrideTypes`. */
export type UpcomingClubGameFormat = {
  game_mode: GameMode;
  mode_config: GameModeConfig;
  hole_segment: string;
  hole_from: number;
  hole_to: number;
  start_type: StartType;
};

/**
 * The scheduled rounds in the given clubs, earliest tee-off first and rounds
 * without one last, 50 at most (#2493; moved out of `getDiscoverableGames`).
 * «Finn turneringer» and the Klubbhus room read it. Only `scheduled`: #2445
 * hides a draft from everyone but its organiser.
 *
 * - `openSignupsOnly` filters closed signups IN the query, so the window isn't
 *   spent on rows the caller drops (#2276). A round in a cup is closed too
 *   (#3174). Without the option it is in the list, and the caller's rule
 *   (`isSignupClosed`) reads it as closed.
 * - `excludeCreatedBy` / `excludeIds` leave out the viewer's own rounds and the
 *   ones they are already in or have asked to join.
 * - `teeOffFrom` keeps rounds whose tee-off is at or after that instant (and
 *   so drops rounds without one); `limit` replaces the 50-row window. The room
 *   asks once per club with both, so one busy club cannot push another club's
 *   next round out of a shared window.
 * - `notPastDayAt` drops rounds dated before that instant's Oslo date but, unlike
 *   `teeOffFrom`, keeps rounds without a tee-off (#3030): «Finn turneringer»
 *   lists those last as «Dato ikke satt».
 *
 * Service role: club rounds on `invite_only` are visible to members, and the
 * games-RLS only lets players and organisers read a row. The caller is the
 * gate — pass only club ids from the viewer's own memberships. Returns the
 * PostgREST result; each caller decides what a failed read means.
 */
export async function getUpcomingClubGames(
  clubIds: string[],
  opts: {
    excludeCreatedBy?: string;
    excludeIds?: readonly string[];
    openSignupsOnly?: boolean;
    teeOffFrom?: string;
    notPastDayAt?: Date;
    limit?: number;
  } = {},
) {
  const admin = getAdminClient();
  // #3174: a round that matches read is played by those in the matches. In a
  // deleted cup nothing on the round itself says so, so it is closed here. A
  // scorecard says so itself, and need not lengthen this list.
  const readBy = await selectAllRowsResult(
    (from, to) =>
      admin
        .from('games')
        .select('id, source_game_id, host:source_game_id!inner(status, is_round_card)')
        .in('group_id', clubIds)
        .not('source_game_id', 'is', null)
        .eq('host.status', 'scheduled')
        .eq('host.is_round_card', false)
        .order('id')
        .range(from, to),
    'getUpcomingClubGames',
  );
  if (readBy.error) return { data: null, error: readBy.error };
  const hosts = new Set((readBy.data ?? []).map((row) => row.source_game_id));
  const excluded = [...(opts.excludeIds ?? []), ...(opts.openSignupsOnly ? hosts : [])];

  let query = admin
    .from('games')
    .select(UPCOMING_CLUB_GAME_SELECT)
    .in('group_id', clubIds)
    .eq('status', 'scheduled')
    // A match on another game's strokes is no round of its own (#1441). A built
    // cup round (#3174) has up to 27 per group; they would fill the window.
    .is('source_game_id', null);
  if (opts.openSignupsOnly) query = outsideCups(query.is('signups_closed_at', null));
  if (opts.excludeCreatedBy) query = query.neq('created_by', opts.excludeCreatedBy);
  if (opts.teeOffFrom) query = query.gte('scheduled_tee_off_at', opts.teeOffFrom);
  if (opts.notPastDayAt) query = query.or(notPastTerminDayFilter(opts.notPastDayAt));
  let limited = query
    .order('scheduled_tee_off_at', { ascending: true, nullsFirst: false })
    .limit(opts.limit ?? 50);
  if (excluded.length > 0) limited = limited.not('id', 'in', `(${excluded.join(',')})`);
  const rounds = await limited.overrideTypes<Array<UpcomingClubGameFormat>>();
  if (rounds.error) return rounds;
  const now = new Date().toISOString();
  return {
    ...rounds,
    data: rounds.data.map((row) =>
      hosts.has(row.id) ? { ...row, signups_closed_at: row.signups_closed_at ?? now } : row,
    ),
  };
}
