import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import {
  computeScoreDifferential,
  type DifferentialHole,
} from '@/lib/scoring/scoreDifferential';
import { getRatingForGender, playerTee, type TeeGender } from '@/lib/games/teeRating';
import { selectAllRowsResult } from '@/lib/supabase/selectAllRows';
import { cardModeOf, sharesBallOnSomeHole, type GameMode } from '@/lib/scoring/modes/types';
import {
  indexCandidates,
  planFullCourseHandicap,
  roundStart,
} from '@/lib/games/fullCourseHandicapBackfill';

/**
 * Beregner og lagrer WHS score-differensial for hvert kvalifisert spillerpar i
 * et (nettopp) avsluttet spill (#941).
 *
 * Differensialen fryses én gang ved avslutning og endres aldri retroaktivt —
 * selv om baneens slope/CR justeres i ettertid. Verdien leses fra `game_players`
 * av historikk-siden for å vise trending-grafen uten å gjenkjøre formelen.
 *
 * **Service-role-bypass:** kjøres med admin-klienten (ingen JWT-sub), som passerer
 * guard_game_players_score_differential-triggeren uten friksjon. Innloggede
 * spillere er blokkert av triggeren — de kan aldri PATCH-e kolonnen direkte.
 *
 * **Best-effort:** all feil svelges og logges (`Promise.allSettled` + console.error),
 * akkurat som persistResultSummaries og Resend-helperne — en feil her skal ALDRI
 * blokkere at spillet avsluttes. Returnerer antall spillerrader som faktisk fikk
 * en differensial skrevet.
 *
 * **Lagball-runder (#2273):** der laget deler én ball (`modeCollapsesToTeamCard`
 * på hull 18 — scramble-familien, foursomes-familien, patsome) ligger alle lagets
 * slag på kapteinen. De 18 «egne» hullene er lagets ball, så ingen får en
 * personlig differensial. Samme regel som Kavalkaden (`isTeamBallRound`).
 *
 * **Affected-rows-sjekk:** hvert UPDATE chains `.select('user_id')` og feiler
 * eksplisitt på 0 returnerte rader (0-rad-skriv = feil, ikke suksess, per AGENTS.md
 * trap #2). Feilmeldingen logges men kaster ikke ut av best-effort-løkken.
 *
 * Brukes av alle tre ende-spill-actionene:
 *   - `endGame`                (`app/[locale]/admin/games/[id]/actions.ts`)
 *   - `endGameWithSideWinners` (`app/[locale]/admin/games/[id]/avslutt/actions.ts`)
 *   - `endGameMarkingWithdrawals` delegerer til `endGame`, og dekkes dermed.
 */
export async function persistScoreDifferentials(gameId: string): Promise<number> {
  try {
    const admin = getAdminClient();

    // Fetch game metadata, players, and scores in parallel.
    const [gameRes, playersRes, scoresRes] = await Promise.all([
      admin
        .from('games')
        .select(
          'course_id, tee_box_id, game_mode, mode_config, hcp_allowance_pct, hcp_max_strokes, started_at, scheduled_tee_off_at, created_at',
        )
        .eq('id', gameId)
        .single(),
      admin
        .from('game_players')
        // #3105: and the player's own tee, when it is not the game's.
        .select(
          'user_id, tee_gender, course_handicap, full_course_handicap, tee_box_id, tee_box:tee_boxes!game_players_tee_box_id_fkey(slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors)',
        )
        .eq('game_id', gameId),
      selectAllRowsResult(
        (from, to) =>
          admin
            .from('scores')
            .select('user_id, hole_number, strokes')
            .eq('game_id', gameId)
            .order('id')
            .range(from, to),
        'persistScoreDifferentials scores',
      ),
    ]);

    if (gameRes.error) {
      console.error('[persistScoreDifferentials] game fetch failed', {
        gameId,
        error: gameRes.error,
      });
      return 0;
    }

    const game = gameRes.data;
    // #2273: the team's ball is not anyone's own round — nothing to freeze.
    // A round card with team ball on some holes (#3174) has no 18 own ones.
    if (sharesBallOnSomeHole(cardModeOf(game.game_mode as GameMode, game.mode_config))) return 0;

    if (!game.course_id || !game.tee_box_id) {
      console.error('[persistScoreDifferentials] missing course_id or tee_box_id', {
        gameId,
      });
      return 0;
    }

    if (playersRes.error) {
      console.error('[persistScoreDifferentials] players fetch failed', {
        gameId,
        error: playersRes.error,
      });
      return 0;
    }

    if (scoresRes.error) {
      console.error('[persistScoreDifferentials] scores fetch failed', {
        gameId,
        error: scoresRes.error,
      });
      return 0;
    }

    // Fetch course holes and tee box in parallel now that we have the IDs.
    const [holesRes, teeRes] = await Promise.all([
      admin
        .from('course_holes')
        .select('hole_number, par_mens, par_ladies, par_juniors, stroke_index')
        .eq('course_id', game.course_id),
      admin
        .from('tee_boxes')
        .select(
          'slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors',
        )
        .eq('id', game.tee_box_id)
        .single(),
    ]);

    if (holesRes.error) {
      console.error('[persistScoreDifferentials] course_holes fetch failed', {
        gameId,
        courseId: game.course_id,
        error: holesRes.error,
      });
      return 0;
    }

    if (teeRes.error) {
      console.error('[persistScoreDifferentials] tee_box fetch failed', {
        gameId,
        teeBoxId: game.tee_box_id,
        error: teeRes.error,
      });
      return 0;
    }

    const roundTee = teeRes.data;
    const holes = holesRes.data ?? [];
    // #3105: each player's differential uses the tee they played from.
    const players = (playersRes.data ?? []).map((p) => ({
      ...p,
      tee: playerTee(p.tee_box, roundTee) ?? roundTee,
    }));
    const scores = scoresRes.data ?? [];

    // Build a per-user score lookup: user_id → hole_number → strokes.
    const scoresByUser = new Map<string, Map<number, number | null>>();
    for (const s of scores) {
      let byHole = scoresByUser.get(s.user_id);
      if (!byHole) {
        byHole = new Map();
        scoresByUser.set(s.user_id, byHole);
      }
      byHole.set(s.hole_number, s.strokes);
    }

    // Rows without the frozen full number (a round started by an app build from
    // before #2215, whose bundled start code does not write it): recover it the
    // way the backfill does, or leave the row without a differential.
    const recovered = await recoverFullCourseHandicaps(admin, game, players);

    // Compute and write a differential per player. Best-effort via Promise.allSettled.
    // Each task resolves to true if a row was written, false if skipped (null differential
    // or missing data), and rejects on a DB error.
    const writes = await Promise.allSettled(
      players.map(async (player): Promise<boolean> => {
        const differential = computePlayerDifferential({
          tee: player.tee,
          holes,
          gender: player.tee_gender ?? 'mens',
          scoresByHole: scoresByUser.get(player.user_id),
          // F1 (NGF 3.1b, s. 31): the full course handicap (100 %) sets every
          // net double bogey, not the playing handicap after the game's share
          // and cap. Null and not recoverable gives no differential rather
          // than a wrong one.
          fullCourseHandicap: player.full_course_handicap ?? recovered.get(player.user_id) ?? null,
        });

        if (differential === null) {
          // Round doesn't qualify (< 18 scored holes, missing metadata or no
          // frozen full course handicap).
          return false;
        }

        // Write the frozen differential. Chain .select() to detect 0-row writes
        // (trap #2: PostgREST returns error==null even on 0-row updates).
        const result = await admin
          .from('game_players')
          .update(
            recovered.has(player.user_id)
              ? {
                  score_differential: differential,
                  full_course_handicap: recovered.get(player.user_id) as number,
                }
              : { score_differential: differential },
          )
          .eq('game_id', gameId)
          .eq('user_id', player.user_id)
          .select('user_id');

        if (result.error) {
          throw result.error;
        }
        if (!result.data || result.data.length === 0) {
          throw new Error(
            `persistScoreDifferentials: 0-row write for user ${player.user_id} in game ${gameId}`,
          );
        }

        return true;
      }),
    );

    let written = 0;
    for (const w of writes) {
      if (w.status === 'fulfilled' && w.value === true) {
        written += 1;
      } else if (w.status === 'rejected') {
        console.error('[persistScoreDifferentials] row write failed', {
          gameId,
          reason: w.reason,
        });
      }
    }

    return written;
  } catch (err) {
    console.error('[persistScoreDifferentials] failed', { gameId, err });
    return 0;
  }
}

type DifferentialHoleRow = {
  hole_number: number;
  par_mens: number | null;
  par_ladies: number | null;
  par_juniors: number | null;
  stroke_index: number;
};

/**
 * One player's WHS differential from the course's holes, the tee and their own
 * strokes, or null when the round does not qualify (no rating for the tee
 * class, a hole without par, fewer than 18 scored holes, no full course
 * handicap). The freeze above and `scripts/backfillFullCourseHandicap.ts` both
 * call it, so the backfill's preview is the number the freeze writes.
 */
export function computePlayerDifferential(input: {
  tee: Parameters<typeof getRatingForGender>[0];
  holes: DifferentialHoleRow[];
  gender: TeeGender;
  scoresByHole: Map<number, number | null> | undefined;
  fullCourseHandicap: number | null;
}): number | null {
  const { tee, holes, gender, scoresByHole, fullCourseHandicap } = input;
  const rating = getRatingForGender(tee, gender);
  if (!rating) return null; // Tee box has no ratings for this gender.

  const holeByNumber = new Map(holes.map((h) => [h.hole_number, h]));
  const differentialHoles: DifferentialHole[] = [];
  for (let holeNumber = 1; holeNumber <= 18; holeNumber++) {
    const hole = holeByNumber.get(holeNumber);
    // A hole without metadata: the course setup is incomplete.
    if (!hole) return null;
    const par =
      gender === 'ladies'
        ? hole.par_ladies
        : gender === 'juniors'
          ? hole.par_juniors
          : hole.par_mens;
    if (par === null || par === undefined) return null;
    differentialHoles.push({
      strokes: scoresByHole?.get(holeNumber) ?? null,
      par,
      strokeIndex: hole.stroke_index,
    });
  }

  return computeScoreDifferential({
    holes: differentialHoles,
    courseHandicap: fullCourseHandicap,
    slope: rating.slope,
    courseRating: rating.courseRating,
  });
}

/**
 * The full course handicap for rows that reached the finish without one,
 * keyed by user. Same rule as `scripts/backfillFullCourseHandicap.ts`
 * (`planFullCourseHandicap`): an index (handicap_history at the round's start,
 * the profile, older history) counts only when it reproduces the frozen
 * playing handicap exactly, and only when every such index agrees on the full
 * number. Anything else, or a failed read, leaves the row out. Reads nothing
 * when every row already has the number.
 */
async function recoverFullCourseHandicaps(
  admin: ReturnType<typeof getAdminClient>,
  game: {
    game_mode: string;
    hcp_allowance_pct: number;
    hcp_max_strokes: number | null;
    started_at: string | null;
    scheduled_tee_off_at: string | null;
    created_at: string;
  },
  players: Array<{
    user_id: string;
    tee_gender: TeeGender | null;
    course_handicap: number | null;
    full_course_handicap: number | null;
    /** #3105: the tee the player played from. */
    tee: Parameters<typeof getRatingForGender>[0];
  }>,
): Promise<Map<string, number>> {
  const recovered = new Map<string, number>();
  const missing = players.filter(
    (p) => p.full_course_handicap === null && p.course_handicap !== null,
  );
  if (missing.length === 0) return recovered;

  const userIds = missing.map((p) => p.user_id);
  const [usersRes, historyRes] = await Promise.all([
    admin.from('users').select('id, hcp_index').in('id', userIds),
    // Every page: a disagreeing index cut off at PostgREST's row limit would
    // let the finish freeze a number the full history rules out.
    selectAllRowsResult(
      (from, to) =>
        admin
          .from('handicap_history')
          .select('user_id, hcp_index, recorded_at')
          .in('user_id', userIds)
          .order('id')
          .range(from, to),
      'persistScoreDifferentials handicap_history',
    ),
  ]);
  if (usersRes.error || historyRes.error) {
    console.error('[persistScoreDifferentials] full course handicap lookup failed', {
      error: usersRes.error ?? historyRes.error,
    });
    return recovered;
  }
  const profileIndex = new Map((usersRes.data ?? []).map((u) => [u.id, u.hcp_index]));
  const startedAt = roundStart(game);
  for (const player of missing) {
    const plan = planFullCourseHandicap({
      gameMode: game.game_mode,
      storedPct: game.hcp_allowance_pct,
      storedMaxStrokes: game.hcp_max_strokes,
      frozenCourseHandicap: player.course_handicap,
      rating: getRatingForGender(player.tee, player.tee_gender ?? 'mens'),
      candidates: indexCandidates({
        startedAt,
        history: (historyRes.data ?? []).filter((h) => h.user_id === player.user_id),
        profileIndex: profileIndex.get(player.user_id) ?? null,
      }),
    });
    if (plan?.status === 'resolved') recovered.set(player.user_id, plan.fullCourseHandicap);
  }
  return recovered;
}
