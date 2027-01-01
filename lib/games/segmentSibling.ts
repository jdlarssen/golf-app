import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { DECIDED_COLUMNS, decidedBeforeStart, type DecidedRow } from './roundBundle';
import { candidatesOnSameSplitDay } from './splitDayPairing';
import {
  isSegmentSiblingCandidate,
  oppositeSegmentHalf,
  type SegmentSibling,
} from './segmentSiblingRules';
import type { GameMode } from '@/lib/scoring/modes/types';
import {
  halfForRange,
  holeRangeForGame,
  rangeForSegment,
  type HoleRange,
  type RoundHalf,
} from '@/lib/scoring/holeSegment';

export {
  isBroModus,
  isSegmentSiblingCandidate,
  oppositeSegmentHalf,
  type SegmentSibling,
} from './segmentSiblingRules';

/**
 * #1441 (owner-QA finding B): «en flight kan bruke samme scorekort hele
 * runden, uten at de må inn i en ny kamp.» Physically the flight plays 18
 * holes; the app splits a split-day cup round into a front9 host game and a
 * back9 host game. This resolves the OTHER host for a given player, so
 * hole-navigation and game-home can offer a direct bridge at the segment
 * boundary (hole 9 → hole 10 and back) instead of dead-ending at the front9
 * submit flow. Deluxe single-scorecard UI is explicitly out of scope — this
 * is navigation only, never score/data merging.
 */

/** #1466: the acting player's own membership row on a sibling candidate. */
type SiblingMembership = {
  game_id: string;
  submitted_at: string | null;
  team_number: number | null;
};

/**
 * A HOST half fetched while resolving a sibling: enough to identify the opposite
 * half, day-scope it (#1449 finding 1), and carry its mode into the match.
 */
type SegmentHostRow = DecidedRow & {
  id: string;
  game_mode: GameMode;
  hole_from: number;
  hole_to: number;
  scheduled_tee_off_at: string | null;
  created_at: string | null;
};

/**
 * Pure: given the opposite-segment HOST candidates in the tournament and the
 * acting player's active (non-withdrawn) `game_players` rows on them, picks the
 * one sibling and carries its `submitted_at` + `team_number` (#1466).
 *
 * #1535: this is ALSO where the ambiguity guard lives. A split cup day has one
 * opposite-half host PER FLIGHT, so a 3-flight cup hands us 3 candidates — the
 * count alone says nothing. What must be unambiguous is the acting player's
 * membership: they play exactly one flight, so exactly one candidate should
 * carry a row for them. Zero matches → no bridge; two or more (a malformed cup,
 * or two same-day hosts the day-bucketing couldn't separate) → no bridge either.
 * Resolving nothing is always safe; bridging to the wrong half is not.
 * Exported for direct unit coverage.
 */
export function pickSiblingCandidate(
  candidates: { id: string; game_mode: GameMode }[],
  memberships: readonly SiblingMembership[],
): {
  id: string;
  game_mode: GameMode;
  submitted_at: string | null;
  team_number: number | null;
} | null {
  const membershipByGameId = new Map(memberships.map((m) => [m.game_id, m]));
  const matches = candidates.flatMap((c) => {
    const membership = membershipByGameId.get(c.id);
    return membership
      ? [
          {
            id: c.id,
            game_mode: c.game_mode,
            submitted_at: membership.submitted_at,
            team_number: membership.team_number,
          },
        ]
      : [];
  });
  return matches.length === 1 ? matches[0] : null;
}

/**
 * I/O: resolves `userId`'s segment sibling for `game`, or `null` if there
 * isn't one (not a split-day host, no tournament, no opposite-segment host
 * in the tournament, or the user isn't an active player on it).
 *
 * Uses the admin client, mirroring `getGameWithPlayers`/`getCupSnapshot` on
 * this same hot page: the caller has already authenticated the acting user
 * as a player of `game` itself (the page's own `me = players.find(...)`
 * check) BEFORE calling this — the `userId` filter on the game_players
 * lookup below IS the authz check for the sibling half: a candidate only
 * qualifies when a row with that exact user_id (and no withdrawal) exists,
 * so this can never be used to discover a stranger's games.
 */
export async function findSegmentSibling(
  userId: string,
  game: {
    /** The source game's own id — needed to read its split-day anchor and to
     *  exclude itself from the opposite-half candidates (#1449 finding 1). */
    gameId: string;
    holeRange: HoleRange;
    sourceGameId: string | null;
    tournamentId: string | null;
  },
): Promise<SegmentSibling | null> {
  const half = halfForRange(game.holeRange);
  if (half == null || !isSegmentSiblingCandidate(game)) return null;

  const targetHalf = oppositeSegmentHalf(half);
  const supabase = getAdminClient();

  // Fetch EVERY host half in the tournament (both segments, both days), carrying
  // each host's split-day anchor. A two-day cup shares one `tournament_id`, so
  // without day-scoping a day-2 lookup could bind to a finished day-1 host
  // (#1449 finding 1). We read the source's own anchor from this same set, then
  // keep only the opposite-half hosts on the source's Oslo day — reusing the
  // pairing rule (`candidatesOnSameSplitDay`) so there is one home for it.
  //
  // No status filter: day-scoping already isolates the single opposite host of
  // the current day, and a delivered-but-not-yet-finished sibling MUST still
  // resolve — the back9→front9 cascade and the self-heal after a rejected front9
  // card both target an active (not finished) sibling, so filtering on status
  // would risk dropping a legitimately-resolvable sibling for no correctness gain.
  // #3174: a half a withdrawal decided is never played, so it is nobody's sibling.
  const { data: hostRows, error: hostsError } = await supabase
    .from('games')
    .select(`id, hole_from, hole_to, created_at, ${DECIDED_COLUMNS}`)
    .eq('tournament_id', game.tournamentId)
    .is('source_game_id', null)
    .in('hole_segment', ['front9', 'back9'])
    .returns<SegmentHostRow[]>();
  if (hostsError) throw hostsError;
  const hosts = hostRows ?? [];

  const source = hosts.find((h) => h.id === game.gameId);
  if (!source) return null; // defensive: source row not found → no bridge
  const candidates = candidatesOnSameSplitDay(
    source,
    hosts.filter((h) => halfForRange(holeRangeForGame(h)) === targetHalf && h.id !== game.gameId && !decidedBeforeStart(h)),
  );
  if (candidates.length === 0) return null;
  // #1535: NO candidate-count bail here. A cup with N flights has N
  // opposite-half hosts on the same day — the day-scope above separates days,
  // never flights — so counting candidates killed the bridge for every
  // multi-flight cup. The #1449 runde-2 "løs ingenting fremfor å gjette"-rule
  // still stands; it now lives one step later, on the acting player's own
  // memberships (`pickSiblingCandidate`), which is the level where ambiguity
  // is actually meaningful.

  const { data: membershipRows, error: membershipError } = await supabase
    .from('game_players')
    .select('game_id, submitted_at, team_number')
    .in(
      'game_id',
      candidates.map((c) => c.id),
    )
    .eq('user_id', userId)
    .is('withdrawn_at', null)
    .returns<SiblingMembership[]>();
  if (membershipError) throw membershipError;

  const match = pickSiblingCandidate(candidates, membershipRows ?? []);
  return match
    ? {
        gameId: match.id,
        gameMode: match.game_mode,
        holeSegment: targetHalf,
        mySubmittedAt: match.submitted_at,
        myTeamNumber: match.team_number,
        status: candidates.find((host) => host.id === match.id)?.status,
      }
    : null;
}

/**
 * The cup's games for `half` on the same Oslo day as `game`, without one a
 * withdrawal has decided (#3174). For the two reminders, which read a whole game
 * at a time. A failed read throws.
 */
export async function sameDayHalfHosts(
  admin: ReturnType<typeof getAdminClient>,
  game: {
    hole_from: number;
    hole_to: number;
    tournament_id: string | null;
    scheduled_tee_off_at: string | null;
    created_at: string | null;
  },
  half: RoundHalf,
): Promise<(DecidedRow & { id: string; created_at: string | null; game_mode: GameMode })[]> {
  if (game.tournament_id == null) return [];
  const { from, to } = rangeForSegment(half);
  const { data, error } = await admin
    .from('games')
    .select(`id, created_at, ${DECIDED_COLUMNS}`)
    .eq('tournament_id', game.tournament_id)
    .eq('hole_from', from)
    .eq('hole_to', to)
    .is('source_game_id', null)
    .returns<(DecidedRow & { id: string; created_at: string | null; game_mode: GameMode })[]>();
  if (error) throw new Error(`sameDayHalfHosts ${half}: ${error.message}`);
  return candidatesOnSameSplitDay(game, (data ?? []).filter((g) => !decidedBeforeStart(g)));
}

/**
 * #1466: on a split-cup front9 host, the players whose same-day back9 sibling
 * is still undelivered. One delivery covers the whole round, so they are
 * reminded via the back9 game and never from the front9 one. `undefined` for
 * anything but a front9 cup host, and when no back9 host is found.
 *
 * Batch, never a per-player loop: find the tournament's back9 host(s), then ONE
 * query for which of their players are still undelivered. A two-day cup shares
 * one `tournament_id`, so the back9 hosts are scoped to THIS front9's Oslo
 * split-day (#1449 finding 1) with the same day rule as `findSegmentSibling`.
 *
 * The one home for this set (#2200): the organiser's reminder
 * (`remindUnsubmitted`) and the delivery-reminder sweep both ask here.
 *
 * A failed read throws. Reading it as «no undelivered siblings» would remind
 * front9 players who deliver on the back9 game; the callers catch per game
 * (the sweep retries on its next run, the remind route answers 500).
 */
export async function undeliveredBack9SiblingUserIds(
  admin: ReturnType<typeof getAdminClient>,
  game: {
    hole_from: number;
    hole_to: number;
    tournament_id: string | null;
    scheduled_tee_off_at: string | null;
    created_at: string | null;
  },
): Promise<Set<string> | undefined> {
  if (halfForRange(holeRangeForGame(game)) !== 'front9' || game.tournament_id == null) return undefined;
  const back9Ids = (await sameDayHalfHosts(admin, game, 'back9')).map((g) => g.id);
  if (back9Ids.length === 0) return undefined;
  const { data: undelivered, error: undeliveredError } = await admin
    .from('game_players')
    .select('user_id')
    .in('game_id', back9Ids)
    .is('submitted_at', null)
    .is('withdrawn_at', null)
    .returns<{ user_id: string }[]>();
  if (undeliveredError) {
    throw new Error(`undeliveredBack9SiblingUserIds players: ${undeliveredError.message}`);
  }
  return new Set((undelivered ?? []).map((r) => r.user_id));
}
