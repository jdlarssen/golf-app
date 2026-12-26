import { foldTeamScoreRows } from '../scoring/context/foldTeamRows';
import { rowModeOf, type GameMode } from '../scoring/modes/types';
import type { ResultSummary } from '../scoring/resultSummary';

/**
 * Radene og spørringene bak en spillbundel (#2752). Appen bygger `GameBundle` av
 * disse (`native/app/src/data/gameBundle.ts`), og tavla til andres ferdige kamper
 * får samme rader fra serveren. Ett hjem, så de to ikke kan drive fra hverandre.
 *
 * Bare typer, strenger og rene funksjoner: appen importerer fila med relativ sti.
 */

// Rå PostgREST-fasonger. Som i `db.ts` bor snake_case → camelCase-mappingen kun
// i denne fila; ingen skjerm ser en rå rad.
export interface GameRow {
  id: string;
  name: string;
  status: string;
  game_mode: string;
  mode_config: unknown;
  course_id: string | null;
  tee_box_id: string | null;
  require_peer_approval: boolean;
  scheduled_tee_off_at: string | null;
  /** Read by the app builds from before #3174; this app reads `hole_from` / `hole_to`. */
  hole_segment: string;
  hole_from: number;
  hole_to: number;
  /** Valgfri: cup-kampens rute (`GET /api/cup/…/board`) sender den ikke. */
  start_type?: string | null;
  source_game_id: string | null;
  created_by: string | null;
  score_visibility: string;
  tournament_id: string | null;
  league_round_id: string | null;
  /** Valgfri: cup-kampens rute (`GET /api/cup/…/board`) sender den ikke. */
  ended_at?: string | null;
  foursomes_side1_tee_starter_user_id: string | null;
  foursomes_side2_tee_starter_user_id: string | null;
  patsome_tee_starters?: { team_number: number; tee_starter_user_id: string }[] | null;
  side_tournament_enabled: boolean;
  side_ld_count: number;
  side_ctp_count: number;
  side_disabled_categories: string[];
  /**
   * #2283: the hole for each LD/CTP slot (`holeForSlot`, `lib/games/sideContest.ts`).
   * Valgfri: kode som bygger en rad uten dem (testene, tavla) står som før.
   */
  side_ld_holes?: (number | null)[] | null;
  side_ctp_holes?: (number | null)[] | null;
  hcp_allowance_pct: number;
  hcp_max_strokes?: number | null;
  spectate_token?: string | null;
  round_report?: string | null;
  /**
   * #2749: startkontingenten, betalingslenka (fritekst: URL eller Vipps-nummer)
   * og premiebordet (jsonb). Valgfri: kode som bygger en rad uten dem (testene)
   * står som før.
   */
  entry_fee_kr?: number;
  payment_link?: string | null;
  prizes?: unknown;
  /**
   * #2840 del 3: påmeldingskoden og påmeldingstypen, så runden før start kan vise raden
   * til lagsiden. Valgfri: kode som bygger en rad uten dem (testene, tavla) står som før.
   */
  short_id?: string | null;
  registration_type?: string | null;
  /**
   * #2840 del 4: hvordan spillerne kommer. Arrangøren av en lagrunde med påmelding får
   * kortet «Meld på laget ditt» på runden. Valgfri, som de to over.
   */
  registration_mode?: string | null;
  /**
   * #2451: minutes between the start groups (8, 10 or 12), null when everyone
   * goes out at the tee-off. Optional, like the fields above.
   */
  tee_interval_minutes?: number | null;
  /**
   * #2479: the teams' names (`games.team_names`, jsonb), read with
   * `parseTeamNames`. Optional, like the fields above.
   */
  team_names?: unknown;
  /** `nine_holes` (#3198) is optional: a bundle cached before the field has none. */
  courses: { name: string; nine_holes?: boolean; course_holes: CourseHoleRow[] } | null;
  tee_boxes: TeeBoxRow | null;
}

// `course_rating_*` er `numeric` i basen, og PostgREST kan levere den som tekst.
export interface TeeBoxRow {
  name: string;
  length_meters: number | null;
  slope_mens: number | null;
  course_rating_mens: number | string | null;
  par_total_mens: number | null;
  slope_ladies: number | null;
  course_rating_ladies: number | string | null;
  par_total_ladies: number | null;
  slope_juniors: number | null;
  course_rating_juniors: number | string | null;
  par_total_juniors: number | null;
}

export interface CourseHoleRow {
  hole_number: number;
  par_mens: number;
  par_ladies: number;
  par_juniors: number;
  stroke_index: number;
}

export interface PlayerRow {
  user_id: string;
  team_number: number | null;
  flight_number: number | null;
  course_handicap: number | null;
  /**
   * #2997: the unrounded course handicap frozen at start (0258); null = not
   * frozen. Optional: a bundle cached before the column has none.
   */
  raw_course_handicap?: number | null;
  /**
   * #3042 K16-5: the full course handicap (100 %) frozen at start (0254);
   * null = not frozen. Optional: a bundle cached before the column has none.
   */
  full_course_handicap?: number | null;
  tee_gender: string;
  accepted_at: string | null;
  submitted_at: string | null;
  submitted_by_user_id: string | null;
  approved_at: string | null;
  approved_by_user_id: string | null;
  marker_user_id?: string | null;
  rejection_reason: string | null;
  withdrawn_at: string | null;
  withdrawn_by_user_id?: string | null;
  result_summary?: ResultSummary | null;
  users: { name: string | null; nickname: string | null; is_guest: boolean | null } | null;
  /**
   * #3105: the player's own tee, when it is not the game's. Null = the game's.
   * Optional: a bundle cached before the column has none.
   */
  tee_box_id?: string | null;
  tee_box?: TeeBoxRow | null;
}

// `users!game_players_user_id_fkey`: game_players har TRE fremmednøkler mot
// users (user_id, approved_by_user_id, withdrawn_by_user_id, og fra 0191
// submitted_by_user_id), så et bart `users(...)` er tvetydig og feiler. Samme
// hint som webben bruker.
export const PLAYER_SELECT =
  'user_id, team_number, flight_number, course_handicap, raw_course_handicap, full_course_handicap, tee_gender, accepted_at, submitted_at, submitted_by_user_id, approved_at, approved_by_user_id, marker_user_id, rejection_reason, withdrawn_at, withdrawn_by_user_id, result_summary, users!game_players_user_id_fkey(name, nickname, is_guest), tee_box_id, tee_box:tee_boxes!game_players_tee_box_id_fkey(name, length_meters, slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors)';

// Bane, tee og hullene rir med på games-raden som embeds. Det gjør hele
// metadata-hentingen til to spørringer i én Promise.all i stedet for en kjede
// der hullene må vente på at course_id kommer tilbake.
export const GAME_SELECT =
  'id, name, status, game_mode, mode_config, course_id, tee_box_id, require_peer_approval, scheduled_tee_off_at, hole_segment, hole_from, hole_to, start_type, source_game_id, created_by, score_visibility, tournament_id, league_round_id, ended_at, foursomes_side1_tee_starter_user_id, foursomes_side2_tee_starter_user_id, patsome_tee_starters(team_number, tee_starter_user_id), side_tournament_enabled, side_ld_count, side_ctp_count, side_disabled_categories, side_ld_holes, side_ctp_holes, hcp_allowance_pct, hcp_max_strokes, spectate_token, round_report, entry_fee_kr, payment_link, prizes, short_id, registration_type, registration_mode, tee_interval_minutes, team_names, courses(name, nine_holes, course_holes(hole_number, par_mens, par_ladies, par_juniors, stroke_index)), tee_boxes(name, length_meters, slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors)';

/** Svaret fra `GET /api/cup/[id]/matches/[gameId]/board`: en ferdig kamp, bare for lesing. */
export type CupMatchBoardResponse = {
  game: GameRow;
  players: PlayerRow[];
  /** Spillernes slag, lest fra verten når kampen er avledet. */
  scores: { user_id: string; hole_number: number; strokes: number | null }[];
};

/**
 * Slagene tavla får: bare kampens egne spillere når den leser en vert, og lagets
 * slag på den som eier raden. Foldingen skjer her fordi `cupBoardRows` fjerner
 * `source_game_id`: appen kan ikke se at kampen leser et rundekort (#3174), og
 * ville talt bare kapteinens egne slag.
 */
export function cupBoardScores(
  game: GameRow,
  players: readonly PlayerRow[],
  scores: CupMatchBoardResponse['scores'],
): CupMatchBoardResponse['scores'] {
  const own = new Set(players.map((player) => player.user_id));
  return foldTeamScoreRows({
    roster: players,
    rows: game.source_game_id ? scores.filter((row) => own.has(row.user_id)) : scores,
    mode: rowModeOf(game.game_mode as GameMode, game.source_game_id !== null),
  });
}

/** Tavla ser bare om noen har trukket seg, aldri når. Tidspunktet blir hos serveren. */
const WITHDRAWN_MARK = '1970-01-01T00:00:00.000Z';

/**
 * Radene tavla til andres ferdige kamper får (#2752): bare det tavla leser, så ruta
 * ikke gir mer enn nettets tavle. Det som står igjen, er kampens regler, navnene,
 * hvem som spilte på hvilket lag med hvilket handicap, og banen. `user_id` er det
 * som kobler slag til spiller.
 *
 * `CupMatchBoard.sameBoard.test.tsx` låser at tavla blir den samme med og uten det
 * som fjernes her. Begynner tavla å lese et av feltene, blir den rød.
 */
export function cupBoardRows(
  game: GameRow,
  players: readonly PlayerRow[],
): Pick<CupMatchBoardResponse, 'game' | 'players'> {
  return {
    game: {
      ...game,
      course_id: null,
      tee_box_id: null,
      require_peer_approval: false,
      scheduled_tee_off_at: null,
      source_game_id: null,
      created_by: null,
      tournament_id: null,
      foursomes_side1_tee_starter_user_id: null,
      foursomes_side2_tee_starter_user_id: null,
      patsome_tee_starters: null,
      spectate_token: null,
      round_report: null,
      entry_fee_kr: 0,
      payment_link: null,
      prizes: null,
      short_id: null,
      registration_type: null,
      registration_mode: null,
    },
    players: players.map((player) => ({
      ...player,
      accepted_at: null,
      submitted_at: null,
      submitted_by_user_id: null,
      approved_at: null,
      approved_by_user_id: null,
      marker_user_id: null,
      rejection_reason: null,
      withdrawn_at: player.withdrawn_at ? WITHDRAWN_MARK : null,
      withdrawn_by_user_id: null,
      result_summary: null,
      users: player.users ? { name: player.users.name, nickname: player.users.nickname, is_guest: null } : null,
    })),
  };
}
