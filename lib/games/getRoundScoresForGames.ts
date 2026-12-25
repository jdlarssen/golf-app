import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { holeRangeForGame, type HoleRange } from '@/lib/scoring/holeSegment';
import {
  cardModeOf,
  type CardMode,
  type GameMode,
} from '@/lib/scoring/modes/types';
import { hasOwnRoundTotal, isTeamBallRound } from '@/lib/stats/ownRoundScores';
import { isHoleInRange } from './holeScope';
import { strokesBelongToMatches } from './roundScore';

/**
 * The viewer's own stroke entries + course handicap for one finished game —
 * the raw inputs `computeRoundScore` turns into brutto/netto.
 */
export type RoundScoreInputs = {
  strokes: (number | null)[];
  courseHandicap: number | null;
  /**
   * #2273: the team shared one ball (`modeCollapsesToTeamCard` on hole 18).
   * The strokes are the team's, stored on the captain, so they are nobody's
   * own round: `strokes` is always empty and the row shows «Lagrunde».
   */
  teamBall: boolean;
};

/**
 * Fetches the viewer's strokes + course handicap for a SMALL set of finished
 * games, so Hjem (#986) can show brutto/netto on the «Runder»-rows without
 * loading scores for every finished game. Mirrors the historikk fetch: scores
 * scoped to the viewer with non-null strokes, `course_handicap` from the
 * viewer's `game_players` row. Returns an entry for every requested id (empty
 * strokes / null handicap when the player has none), so callers can map without
 * null-checking the map.
 *
 * #1441: a DERIVED game (e.g. a back9 singles match) has no own scores rows
 * — without a redirect, its entry would fall back to `strokes: []` and the
 * row would render brutto/netto as "—" (computeRoundScore's null-safe empty
 * case, not a crash — but a needlessly blank number when the real strokes
 * are one query away). Resolves each requested id's `source_game_id` first
 * and fetches scores from the host instead; `course_handicap` stays scoped
 * to the requested game's own `game_players` row (netto must use THAT
 * match's handicap, e.g. a 100%-allowance derived singles match, not the
 * host's 85%-allowance best-ball handicap).
 *
 * #3174: the host can be a round card of 18 holes that the match counts a
 * stretch of, so only the strokes on the requested game's own holes come back.
 *
 * #2273: a game where the team shares one ball gets `teamBall: true` and no
 * strokes, for every player on the team (the rule is the format, not who owns
 * the rows). A derived game follows its host's mode, since the host's rows are
 * the ones it reads. A round card (#3174) can share a ball on some holes only.
 * Then there is no brutto or netto for the round either, so the entry is empty:
 * the player's own strokes cover a part of the holes, the handicap all 18. A
 * minicup (#3199) keeps the strokes and drops the handicap
 * (`strokesBelongToMatches`): the row has a brutto and no netto.
 */
export async function getRoundScoresForGames(
  supabase: SupabaseClient<Database>,
  userId: string,
  gameIds: string[],
): Promise<Map<string, RoundScoreInputs>> {
  const result = new Map<string, RoundScoreInputs>();
  for (const id of gameIds) {
    result.set(id, { strokes: [], courseHandicap: null, teamBall: false });
  }
  if (gameIds.length === 0) return result;

  const { data: gamesRows, error: gamesError } = await supabase
    .from('games')
    .select('id, source_game_id, game_mode, mode_config, hole_from, hole_to')
    .in('id', gameIds);
  if (gamesError) throw gamesError;

  // requestedId → the game_id scores actually live under (itself, unless derived).
  const scoresGameIdFor = new Map<string, string>();
  const rangeFor = new Map<string, HoleRange>();
  for (const id of gameIds) scoresGameIdFor.set(id, id);
  for (const g of gamesRows ?? []) {
    scoresGameIdFor.set(g.id, g.source_game_id ?? g.id);
    rangeFor.set(g.id, holeRangeForGame(g));
  }
  const scoresGameIds = [...new Set(scoresGameIdFor.values())];

  const [scoresRes, playersRes, modeFor] = await Promise.all([
    supabase
      .from('scores')
      .select('game_id, hole_number, strokes')
      .eq('user_id', userId)
      .in('game_id', scoresGameIds)
      .not('strokes', 'is', null),
    supabase
      .from('game_players')
      .select('game_id, course_handicap')
      .eq('user_id', userId)
      .in('game_id', gameIds),
    markTeamBallRounds(supabase, result, gamesRows ?? [], scoresGameIdFor),
  ]);

  if (scoresRes.error) throw scoresRes.error;
  if (playersRes.error) throw playersRes.error;

  for (const p of playersRes.data ?? []) {
    const entry = result.get(p.game_id);
    const mode = modeFor.get(p.game_id);
    if (!entry || (mode && strokesBelongToMatches(mode))) continue;
    entry.courseHandicap = p.course_handicap;
  }

  // Fan each fetched score row back out to every requested id whose
  // scores redirect points at that row's game_id (usually just itself).
  const requestersByScoresGameId = new Map<string, string[]>();
  for (const [requestedId, redirectId] of scoresGameIdFor) {
    const arr = requestersByScoresGameId.get(redirectId) ?? [];
    arr.push(requestedId);
    requestersByScoresGameId.set(redirectId, arr);
  }
  const countsFor = (requestedId: string, hole: number) => {
    const range = rangeFor.get(requestedId);
    return (!range || isHoleInRange(hole, range)) && !sharesOnSomeHoles(modeFor.get(requestedId));
  };
  for (const s of scoresRes.data ?? []) {
    for (const requestedId of requestersByScoresGameId.get(s.game_id) ?? []) {
      const entry = result.get(requestedId);
      if (!entry || entry.teamBall) continue;
      if (countsFor(requestedId, s.hole_number)) entry.strokes.push(s.strokes);
    }
  }
  return result;
}

const sharesOnSomeHoles = (mode: CardMode | undefined) =>
  typeof mode === 'object' && !hasOwnRoundTotal(mode);

/**
 * #2273: sets `teamBall` on every entry. The mode that counts is the one of
 * the game whose rows hold the strokes: the host for a derived game, else the
 * game itself. Hosts that weren't requested are looked up here; a host the
 * viewer can't read falls back to the game's own mode. Returns that mode per
 * entry, for the holes a round card shares.
 */
async function markTeamBallRounds(
  supabase: SupabaseClient<Database>,
  result: Map<string, RoundScoreInputs>,
  gamesRows: { id: string; source_game_id: string | null; game_mode: string; mode_config: unknown }[],
  scoresGameIdFor: Map<string, string>,
): Promise<Map<string, CardMode>> {
  const modeById = new Map<string, CardMode>(
    gamesRows.map((g) => [g.id, cardModeOf(g.game_mode as GameMode, g.mode_config)]),
  );
  const hostIds = [...new Set(scoresGameIdFor.values())].filter(
    (id) => !modeById.has(id),
  );
  if (hostIds.length > 0) {
    const { data, error } = await supabase
      .from('games')
      .select('id, game_mode, mode_config')
      .in('id', hostIds);
    if (error) throw error;
    for (const h of data ?? []) modeById.set(h.id, cardModeOf(h.game_mode as GameMode, h.mode_config));
  }
  const modeFor = new Map<string, CardMode>();
  for (const [requestedId, entry] of result) {
    const mode =
      modeById.get(scoresGameIdFor.get(requestedId) ?? requestedId) ??
      modeById.get(requestedId);
    if (mode == null) continue;
    modeFor.set(requestedId, mode);
    entry.teamBall = isTeamBallRound(mode);
  }
  return modeFor;
}
