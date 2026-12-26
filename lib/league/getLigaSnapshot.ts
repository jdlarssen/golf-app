import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { COURSE_HOLES_SELECT, SCORES_SELECT } from '@/lib/supabase/queryFragments';
import type { TeeGender } from '@/lib/games/teeRating';
import { computeLeagueStandings } from './computeLeagueStandings';
import { computeFlightRoundValues } from './roundScoring';
import { isPointsBasedFormat } from './flightFormat';
import { roundPlayerLocks, type RoundFlight } from './roundLocks';
import { countingCards } from './countingCards';
import { closedRoundBefore } from './roundSummary';
import {
  normalizeSimSettings,
  roundSimSettings,
  type SimSettingKey,
  type SimSettings,
} from './simSettings';
import type {
  LeagueFormat,
  LeagueRoundInput,
  LeagueRoundPlayerScore,
  LeagueStandingsByScoring,
  LeagueStandingsConfig,
  StandingsMetric,
} from './types';
import { selectAllRows, selectAllRowsResult } from '@/lib/supabase/selectAllRows';

/**
 * Server-side snapshot for a league (#453). Mirrors `getCupSnapshot`: loads the
 * league + rounds + flight-games + scores via the admin client (RLS-bypass so it
 * works from the public `/liga/[id]` server component), runs solo-strokeplay
 * scoring per finished flight, converts each player's net total to net-to-par
 * against the tee's par, and aggregates the season table via
 * `computeLeagueStandings`.
 *
 * Counting guardrails (contract #453; the first three live in `countingCards`,
 * which the card view's gate shares, #2815):
 *  - only `finished` flights count;
 *  - a flight needs ≥2 non-withdrawn submitted players (the marker rule), or
 *    one in a simulator league (`meetsFlightMinimum`, #2638);
 *  - in a simulator league a card counts only once its marker approved it
 *    (#2661). The flight cannot finish before that anyway (finishGate under
 *    require_peer_approval); this is the second guard;
 *  - a player only counts with a complete card (holesPlayed === course holes);
 *  - withdrawn players are excluded.
 */

export type LeagueParticipant = {
  userId: string;
  name: string | null;
  nickname: string | null;
  /** #463: null = lagt til av arrangør, ikke bekreftet ennå. */
  acceptedAt: string | null;
  /** #452 Fase 3: true når deltakeren har levert et scorekort i en liga-flight. */
  hasPlayed: boolean;
};

export type LeagueRoundView = {
  id: string;
  sequence: number;
  label: string;
  courseId: string | null;
  teeBoxId: string | null;
  opensAt: string;
  closesAt: string;
  originalClosesAt: string;
  windowOverriddenAt: string | null;
  /** Flights in this round delivered after the original window (admin flag). */
  flaggedFlights: number;
  flightCount: number;
  /**
   * #740: User IDs who have a finished, non-withdrawn flight on this round.
   * Same rule as the server gate in startLeagueRoundFlight (roundPlayerLocks,
   * #2214). A withdrawn player is NOT in this set (they can start a new
   * flight). A started-but-not-finished player is in `inProgressUserIds`.
   */
  deliveredUserIds: string[];
  /**
   * The ones in `deliveredUserIds` whose card gave no result: not handed in,
   * too few cards in the flight (`countingCards`), or a hole without a score.
   * For display only: the start gate still reads `deliveredUserIds`.
   */
  notCountingUserIds: string[];
  /**
   * #2214: User IDs in a scheduled or active, non-withdrawn flight on this
   * round. They cannot be put in another flight until it is finished or they
   * withdraw (roundPlayerLocks).
   */
  inProgressUserIds: string[];
  /**
   * #2638: the round's tee box name. The settings card shows the tee from the
   * course selection, not as a setting of its own (orchestrator's choice 24.10).
   */
  teeName: string | null;
  /** #2666: the round's course name, shown with the tee in the setup checklist. */
  courseName: string | null;
  /** #2638: the round's own override, normalised (only the keys that differ). */
  simOverride: SimSettings;
  /**
   * #2661: cards in an active flight of this round that are delivered and wait
   * for their marker (simulator league). Drives «Venter på godkjenning fra …»
   * for the player and «Venter på deg som markør» for the marker.
   */
  awaitingMarker: Array<{ gameId: string; userId: string; markerUserId: string; submittedBy: string | null }>;
  /**
   * #2638: the settings that apply to the round — `roundSimSettings`: the
   * override over the default frozen at the first start (or today's default
   * before it), the one rule every view reads.
   */
  simSettings: SimSettings;
  /** #2638: the keys the organiser overrode for this round («Endret denne runden»). */
  overriddenKeys: SimSettingKey[];
  /**
   * #2638: a player has started the round (any game exists for it), so its
   * settings are fixed. The database guard uses the same test.
   */
  settingsLocked: boolean;
};

export type LeagueRow = {
  id: string;
  name: string;
  season_start: string;
  season_end: string;
  format: string;
  scoring: string;
  standings_model: string;
  missed_round_policy: string;
  penalty_kind: string;
  penalty_fixed_over_par: number | null;
  /** #452 Fase 2a: antall beste runder som teller under 'best_n'. */
  best_n_count: number | null;
  course_scope: string;
  course_id: string | null;
  tee_box_id: string | null;
  status: string;
  created_by: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  /** #480: klubb-tilknytning. null = frittstående liga. */
  group_id: string | null;
  /** #1024: embed-token. null = embed av. */
  spectate_token: string | null;
  /** #2662: the code in the shareable join link. null = link off (or a club league). */
  join_code: string | null;
  /** #2638: simulator league — a flight counts with one delivered player. */
  is_simulator: boolean;
  /** #2638: the league's default round settings, raw (read via normalizeSimSettings). */
  sim_settings: unknown;
  /** #2660: the share of the course handicap the flights play on (100 before #2660). */
  hcp_allowance_pct: number;
  /** #2660: the cap on the strokes after the share; null = no cap. */
  hcp_max_strokes: number | null;
};

export type LeagueSnapshot = {
  league: LeagueRow;
  rounds: LeagueRoundView[];
  participants: LeagueParticipant[];
  /** Per scoring; `.net`/`.gross` is null when the league doesn't rank on it. */
  standings: LeagueStandingsByScoring;
  /**
   * #2983: the table without some of the results, only when `opts.baseline`
   * asked for it (see `LigaSnapshotBaseline`). Null when the round it is
   * measured from does not exist or has not closed.
   */
  baseline?: LeagueStandingsByScoring | null;
};

/**
 * #2983: which table to work out next to the one now, with the same
 * arithmetic on the same results, the ones left out removed.
 *  - `beforeRoundBefore`: the table as it stood before the round that closed
 *    before this opening round (`closedRoundBefore`), from the rounds with a
 *    lower sequence than the closed one;
 *  - `withoutGameId`: the table without the cards of this flight.
 */
export type LigaSnapshotBaseline = { beforeRoundBefore: string } | { withoutGameId: string };

type UserRel = { name: string | null; nickname: string | null };

export async function getLigaSnapshot(
  leagueId: string,
  opts?: { baseline?: LigaSnapshotBaseline },
): Promise<LeagueSnapshot | null> {
  const supabase = getAdminClient();

  const { data: leagueRow, error: lErr } = await supabase
    .from('leagues')
    .select(
      'id, name, season_start, season_end, format, scoring, standings_model, missed_round_policy, penalty_kind, penalty_fixed_over_par, best_n_count, course_scope, course_id, tee_box_id, status, created_by, created_at, started_at, finished_at, group_id, spectate_token, join_code, is_simulator, sim_settings, hcp_allowance_pct, hcp_max_strokes',
    )
    .eq('id', leagueId)
    .maybeSingle();
  if (lErr) throw lErr;
  if (!leagueRow) return null;
  const league = leagueRow as LeagueRow;
  // DB CHECK (0087) garanterer en av de tre støttede verdiene.
  const leagueFormat = league.format as LeagueFormat;

  const [roundsRes, participantsRes] = await Promise.all([
    supabase
      .from('league_rounds')
      .select(
        'id, sequence, label, course_id, tee_box_id, opens_at, closes_at, original_closes_at, window_overridden_at, sim_settings, sim_frozen_default, tee_boxes!league_rounds_tee_box_id_fkey(name), courses!league_rounds_course_id_fkey(name)',
      )
      .eq('league_id', leagueId)
      .order('sequence', { ascending: true }),
    supabase
      .from('league_players')
      .select('user_id, accepted_at, users!league_players_user_id_fkey(name, nickname)')
      .eq('league_id', leagueId),
  ]);
  if (roundsRes.error) throw roundsRes.error;
  if (participantsRes.error) throw participantsRes.error;

  const rounds = (roundsRes.data ?? []) as Array<{
    id: string;
    sequence: number;
    label: string;
    course_id: string | null;
    tee_box_id: string | null;
    opens_at: string;
    closes_at: string;
    original_closes_at: string;
    window_overridden_at: string | null;
    sim_settings: unknown;
    sim_frozen_default?: unknown;
    tee_boxes?: { name: string | null } | null;
    courses?: { name: string | null } | null;
  }>;
  const roundIds = rounds.map((r) => r.id);

  // ── flight-games for these rounds ───────────────────────────────────────────
  // #2214: paged. Flights grow with players × rounds (150 players over 26
  // weekly rounds is past 1 000), and PostgREST cuts at 1 000 rows without
  // saying so. Ordered on the primary key so no row repeats or goes missing
  // between pages; the finishing order is applied below.
  const gameRows = roundIds.length
    ? await selectAllRows(
        (from, to) =>
          supabase
            .from('games')
            .select(
              'id, status, course_id, tee_box_id, league_round_id, delivered_outside_window, ended_at',
            )
            .in('league_round_id', roundIds)
            .order('id')
            .range(from, to),
        'getLigaSnapshot games',
      )
    : [];

  // #2214: flights in finishing order (ended_at, then id; no ended_at last), so
  // «the earliest finished flight counts» in computeLeagueStandings is
  // deterministic however the rows came back.
  const games = (
    gameRows as Array<{
      id: string;
      status: string;
      course_id: string | null;
      tee_box_id: string | null;
      league_round_id: string | null;
      delivered_outside_window: boolean;
      ended_at: string | null;
    }>
  ).sort((a, b) => {
    const at = a.ended_at === null ? Number.POSITIVE_INFINITY : Date.parse(a.ended_at);
    const bt = b.ended_at === null ? Number.POSITIVE_INFINITY : Date.parse(b.ended_at);
    if (at !== bt) return at < bt ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const gameIds = games.map((g) => g.id);
  const courseIds = Array.from(
    new Set(games.map((g) => g.course_id).filter((id): id is string => Boolean(id))),
  );
  const teeBoxIds = Array.from(
    new Set(games.map((g) => g.tee_box_id).filter((id): id is string => Boolean(id))),
  );

  const [playersRes, scoresRes, holesRes, teesRes] = await Promise.all([
    gameIds.length
      ? selectAllRowsResult(
          (from, to) =>
            supabase
              .from('game_players')
              .select(
                'game_id, user_id, course_handicap, tee_gender, submitted_at, submitted_by_user_id, approved_at, marker_user_id, withdrawn_at',
              )
              .in('game_id', gameIds)
              .order('game_id')
              .order('user_id')
              .range(from, to),
          'getLigaSnapshot game_players',
        )
      : Promise.resolve({ data: [], error: null }),
    gameIds.length
      ? selectAllRowsResult(
          (from, to) =>
            supabase
              .from('scores')
              .select(`game_id, ${SCORES_SELECT}`)
              .in('game_id', gameIds)
              .order('id')
              .range(from, to),
          'getLigaSnapshot scores',
        )
      : Promise.resolve({ data: [], error: null }),
    courseIds.length
      ? supabase
          .from('course_holes')
          // `par` ble droppet i migrasjon 0040 til fordel for per-kjønn-kolonner.
          // Map til `par` nedstrøms via par_mens (samme som buildModeResultForGame).
          .select(`course_id, ${COURSE_HOLES_SELECT}`)
          .in('course_id', courseIds)
      : Promise.resolve({ data: [], error: null }),
    teeBoxIds.length
      ? supabase
          .from('tee_boxes')
          .select('id, par_total_mens, par_total_ladies, par_total_juniors')
          .in('id', teeBoxIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (playersRes.error) throw playersRes.error;
  if (scoresRes.error) throw scoresRes.error;
  if (holesRes.error) throw holesRes.error;
  if (teesRes.error) throw teesRes.error;

  type PlayerRow = {
    game_id: string;
    user_id: string;
    course_handicap: number | null;
    tee_gender: TeeGender;
    submitted_at: string | null;
    submitted_by_user_id?: string | null;
    approved_at: string | null;
    marker_user_id: string | null;
    withdrawn_at: string | null;
  };
  type ScoreRow = { game_id: string; user_id: string; hole_number: number; strokes: number | null };

  const gamePlayers = (playersRes.data ?? []) as PlayerRow[];
  const gameScores = (scoresRes.data ?? []) as ScoreRow[];

  // #452 Fase 3: a participant has "played" once they delivered a scorecard in
  // any of the league's flights — gates the self-leave button + RPC.
  const playedUserIds = new Set(
    gamePlayers.filter((p) => p.submitted_at !== null).map((p) => p.user_id),
  );
  const participants: LeagueParticipant[] = (
    (participantsRes.data ?? []) as Array<{
      user_id: string;
      accepted_at: string | null;
      users: UserRel | null;
    }>
  ).map((p) => {
    const u = p.users;
    return {
      userId: p.user_id,
      name: u?.name ?? null,
      nickname: u?.nickname ?? null,
      acceptedAt: p.accepted_at,
      hasPlayed: playedUserIds.has(p.user_id),
    };
  });

  const holesByCourse = new Map<
    string,
    Array<{
      number: number;
      par: number;
      parByGender: { mens: number; ladies: number; juniors: number };
      strokeIndex: number;
    }>
  >();
  for (const h of (holesRes.data ?? []) as Array<{
    course_id: string;
    hole_number: number;
    par_mens: number;
    par_ladies: number;
    par_juniors: number;
    stroke_index: number;
  }>) {
    const arr = holesByCourse.get(h.course_id) ?? [];
    // #677: carry per-gender par so stableford resolves each player's points
    // against THEIR tee par via parFor(hole, teeGender) — not men's par for all.
    arr.push({
      number: h.hole_number,
      par: h.par_mens,
      parByGender: { mens: h.par_mens, ladies: h.par_ladies, juniors: h.par_juniors },
      strokeIndex: h.stroke_index,
    });
    holesByCourse.set(h.course_id, arr);
  }

  const teeParByGender = new Map<string, Record<TeeGender, number | null>>();
  for (const t of (teesRes.data ?? []) as Array<{
    id: string;
    par_total_mens: number | null;
    par_total_ladies: number | null;
    par_total_juniors: number | null;
  }>) {
    teeParByGender.set(t.id, {
      mens: t.par_total_mens,
      ladies: t.par_total_ladies,
      juniors: t.par_total_juniors,
    });
  }

  const playersByGame = new Map<string, PlayerRow[]>();
  for (const p of gamePlayers) {
    const arr = playersByGame.get(p.game_id) ?? [];
    arr.push(p);
    playersByGame.set(p.game_id, arr);
  }
  // #740/#2214: per-round locks (delivered / in progress), the same rule the
  // server gate in startLeagueRoundFlight applies (roundPlayerLocks).
  const flightsByRound = new Map<string, RoundFlight[]>();
  // #2661: delivered cards in active flights that wait for their marker.
  const awaitingByRound = new Map<string, LeagueRoundView['awaitingMarker']>();
  for (const game of games) {
    if (!game.league_round_id) continue;
    if (game.status === 'active') {
      for (const gp of playersByGame.get(game.id) ?? []) {
        if (gp.withdrawn_at || !gp.submitted_at || gp.approved_at || !gp.marker_user_id) continue;
        const waiting = awaitingByRound.get(game.league_round_id) ?? [];
        waiting.push({
          gameId: game.id,
          userId: gp.user_id,
          markerUserId: gp.marker_user_id,
          submittedBy: gp.submitted_by_user_id ?? null,
        });
        awaitingByRound.set(game.league_round_id, waiting);
      }
    }
    const arr = flightsByRound.get(game.league_round_id) ?? [];
    arr.push({
      status: game.status,
      players: (playersByGame.get(game.id) ?? []).map((gp) => ({
        userId: gp.user_id,
        withdrawnAt: gp.withdrawn_at,
      })),
    });
    flightsByRound.set(game.league_round_id, arr);
  }
  const scoresByGame = new Map<string, ScoreRow[]>();
  for (const s of gameScores) {
    const arr = scoresByGame.get(s.game_id) ?? [];
    arr.push(s);
    scoresByGame.set(s.game_id, arr);
  }

  // ── score each finished flight → per-round net-to-par ────────────────────────
  const roundScores = new Map<string, LeagueRoundPlayerScore[]>();
  const flaggedByRound = new Map<string, number>();
  const flightCountByRound = new Map<string, number>();

  for (const game of games) {
    const roundId = game.league_round_id;
    if (!roundId) continue;
    flightCountByRound.set(roundId, (flightCountByRound.get(roundId) ?? 0) + 1);
    if (game.delivered_outside_window) {
      flaggedByRound.set(roundId, (flaggedByRound.get(roundId) ?? 0) + 1);
    }
    // The counting rule (finished flight, delivered and not withdrawn, approved
    // in a simulator league #2661, the marker rule #2638) has one home,
    // `countingCards`, which the card view's gate reads too (#2815).
    const eligible = countingCards(game.status, playersByGame.get(game.id) ?? [], league.is_simulator);
    if (eligible.length === 0) continue;
    if (!game.course_id || !game.tee_box_id) continue;

    const holes = holesByCourse.get(game.course_id) ?? [];
    if (holes.length === 0) continue;
    const teePar = teeParByGender.get(game.tee_box_id);

    const gScores = scoresByGame.get(game.id) ?? [];
    // Tee-totalpar per spiller (kjønns-oppslått). Kun slagspill leser dette;
    // stableford regner poeng mot hull-par internt.
    const parByUser = new Map<string, number | null>(
      eligible.map((p) => [p.user_id, teePar ? teePar[p.tee_gender] : null]),
    );

    // Score flighten med liga-formatet (slagspill → mot-par, stableford → poeng).
    const flightValues = computeFlightRoundValues({
      format: leagueFormat,
      gameId: game.id,
      players: eligible.map((p) => ({
        userId: p.user_id,
        teamNumber: 1,
        flightNumber: 1,
        courseHandicap: p.course_handicap ?? 0,
        teeGender: p.tee_gender,
      })),
      holes: holes.map((h) => ({
        number: h.number,
        par: h.par,
        parByGender: h.parByGender,
        strokeIndex: h.strokeIndex,
      })),
      scores: gScores.map((s) => ({ userId: s.user_id, holeNumber: s.hole_number, gross: s.strokes })),
      parByUser,
      deliveredOutsideWindow: game.delivered_outside_window,
      finishedAt: game.ended_at,
    });

    if (flightValues.length > 0) {
      const arr = roundScores.get(roundId) ?? [];
      arr.push(...flightValues);
      roundScores.set(roundId, arr);
    }
  }

  // #2638 (artboard 7a): in an active simulator league, a player who has not
  // played a round whose window is still open is not charged for it
  // (computeLeagueStandings). Only there: in a regular stroke-play league with
  // a total, the one who has not played would rank first (the orchestrator's
  // choice), and a finished league never waits for anyone.
  const now = Date.now();
  const waitsForPlayers = league.is_simulator && league.status === 'active';
  const roundInputs: LeagueRoundInput[] = rounds.map((r) => ({
    roundId: r.id,
    sequence: r.sequence,
    scores: roundScores.get(r.id) ?? [],
    windowOpen: waitsForPlayers && now < new Date(r.closes_at).getTime(),
  }));

  const config: LeagueStandingsConfig = {
    standingsModel:
      league.standings_model === 'average'
        ? 'average'
        : league.standings_model === 'best_n'
          ? 'best_n'
          : league.standings_model === 'points'
            ? 'points'
            : 'total',
    missedRoundPolicy: league.missed_round_policy === 'must_play_all' ? 'must_play_all' : 'penalty',
    penaltyKind: league.penalty_kind === 'fixed' ? 'fixed' : 'worst_plus_one',
    penaltyFixedOverPar: league.penalty_fixed_over_par,
    bestNCount: league.best_n_count,
    pointsBased: isPointsBasedFormat(leagueFormat),
  };

  const playerIds = participants.map((p) => p.userId);
  const standingsFor = (inputs: LeagueRoundInput[], metric: StandingsMetric) =>
    computeLeagueStandings(config, inputs, playerIds, metric);

  // `scoring` decides which tables to compute: net, gross, or both in parallel.
  const tablesFor = (inputs: LeagueRoundInput[]): LeagueStandingsByScoring => ({
    net: league.scoring === 'gross' ? null : standingsFor(inputs, 'net'),
    gross: league.scoring === 'gross' || league.scoring === 'both' ? standingsFor(inputs, 'gross') : null,
  });
  const standings = tablesFor(roundInputs);

  const roundViews: LeagueRoundView[] = rounds.map((r) => {
    const locks = roundPlayerLocks(flightsByRound.get(r.id) ?? []);
    const counted = new Set((roundScores.get(r.id) ?? []).map((s) => s.userId));
    // #2638: a started round (any game) shows its override over the default
    // frozen at its first start; a later default change does not move it.
    const settingsLocked = (flightCountByRound.get(r.id) ?? 0) > 0;
    const effective = roundSimSettings({
      leagueDefault: league.sim_settings,
      override: r.sim_settings,
      frozenDefault: r.sim_frozen_default ?? null,
      started: settingsLocked,
    });
    return {
      id: r.id,
      sequence: r.sequence,
      label: r.label,
      courseId: r.course_id,
      teeBoxId: r.tee_box_id,
      opensAt: r.opens_at,
      closesAt: r.closes_at,
      originalClosesAt: r.original_closes_at,
      windowOverriddenAt: r.window_overridden_at,
      flaggedFlights: flaggedByRound.get(r.id) ?? 0,
      flightCount: flightCountByRound.get(r.id) ?? 0,
      deliveredUserIds: Array.from(locks.delivered),
      notCountingUserIds: Array.from(locks.delivered).filter((id) => !counted.has(id)),
      inProgressUserIds: Array.from(locks.inProgress),
      awaitingMarker: awaitingByRound.get(r.id) ?? [],
      teeName: r.tee_boxes?.name ?? null,
      courseName: r.courses?.name ?? null,
      simOverride: normalizeSimSettings(r.sim_settings),
      simSettings: effective.values,
      overriddenKeys: effective.overriddenKeys,
      settingsLocked,
    };
  });

  const snapshot: LeagueSnapshot = { league, rounds: roundViews, participants, standings };
  if (!opts?.baseline) return snapshot;
  const inputs = baselineInputs(roundInputs, roundViews, opts.baseline, now);
  return { ...snapshot, baseline: inputs ? tablesFor(inputs) : null };
}

/**
 * #2983: the round inputs of the baseline. The same rounds and windows; only
 * the results left out are gone (a round without results is ignored by
 * computeLeagueStandings). Null when the round to measure from does not exist
 * or has not closed.
 */
function baselineInputs(
  roundInputs: LeagueRoundInput[],
  rounds: LeagueRoundView[],
  asked: LigaSnapshotBaseline,
  now: number,
): LeagueRoundInput[] | null {
  if ('withoutGameId' in asked) {
    return roundInputs.map((r) => ({
      ...r,
      scores: r.scores.filter((s) => s.gameId !== asked.withoutGameId),
    }));
  }
  const closed = closedRoundBefore(rounds, asked.beforeRoundBefore, now);
  return closed ? roundInputs.map((r) => (r.sequence < closed.sequence ? r : { ...r, scores: [] })) : null;
}
