import type { CourseHoleRow, ScoreRow } from '@/lib/supabase/queryFragments';
import { computeLeaderboard, holeRangeForGame, holesForRange } from '@/lib/scoring';
import type {
  ModeResult,
  ScoringContext,
  GameMode,
  GameModeConfig,
  ScoringGender,
  WolfHoleChoice,
  BingoBangoBongoHoleInput,
} from '@/lib/scoring/modes/types';
import { buildStablefordContext } from '@/lib/scoring/context/buildStablefordContext';
import { buildSoloStrokeplayContext } from '@/lib/scoring/context/buildSoloStrokeplayContext';
import { buildWolfContext } from '@/lib/scoring/context/buildWolfContext';
import { buildNassauContext } from '@/lib/scoring/context/buildNassauContext';
import { buildSkinsContext } from '@/lib/scoring/context/buildSkinsContext';
import { buildNinesContext } from '@/lib/scoring/context/buildNinesContext';
import { buildRoundRobinContext } from '@/lib/scoring/context/buildRoundRobinContext';
import { buildMiniCupContext } from '@/lib/scoring/context/buildMiniCupContext';
import { buildMixedRoundContext } from '@/lib/scoring/context/buildMixedRoundContext';
import { buildAceyDeuceyContext } from '@/lib/scoring/context/buildAceyDeuceyContext';
import { buildBingoBangoBongoContext } from '@/lib/scoring/context/buildBingoBangoBongoContext';
import { buildUniformContext } from '@/lib/scoring/context/buildUniformContext';

// Import-ren med vilje (ingen `server-only`, #2228): native-appen kaller
// `buildContextForMode` direkte, slik at format-switchen har ett hjem i stedet
// for en kopi i appen. Hentingen bor i `buildModeResultForGame.ts`.

/**
 * Game-feltene scoring trenger. Matcher `endGame`-contextet + backfill-spørringen.
 */
export interface GameForScoring {
  id: string;
  game_mode: GameMode;
  mode_config: GameModeConfig;
  course_id: string;
  /**
   * The holes the game counts (#1441, any stretch since #3174). Required, so a
   * read that forgets the columns fails to compile: a HOST on 9 holes would
   * otherwise get a result over 18 its players never played.
   */
  hole_from: number;
  hole_to: number;
  /**
   * #1441: non-null when this game is DERIVED from another game (no own
   * scores — every score read redirects to the host). Required: a match on a
   * round card also counts the teammate's strokes (#3174, `rowModeOf`), and a
   * caller that forgot the column would lose them.
   */
  source_game_id: string | null;
}

export interface GamePlayerRow {
  user_id: string;
  // Nullable in database.types.ts + live prod (#844). Defused at the single
  // normalization boundary in `buildModeResultFromData` (`team_number ?? 0`);
  // typed honestly here so future drift surfaces instead of being papered over.
  team_number: number | null;
  flight_number: number | null;
  course_handicap: number | null;
  /**
   * #2997: the unrounded course handicap frozen at start; null = not frozen.
   * `buildModeResultForGame` always selects it (`gamePlayersScoringSelects.test.ts`);
   * optional so a hand-built row reads as «not frozen».
   */
  raw_course_handicap?: number | null;
  tee_gender: ScoringGender;
  withdrawn_at: string | null;
  users: { name: string | null; nickname: string | null } | null;
}

/**
 * Spiller-raden `buildContextForMode` leser: feltene de delte
 * `build*Context`-hjelperne krever, samlet. `team_number` er alt kollapset til
 * et tall (webbens `?? 0` i `buildModeResultFromData`, appens `toPlayerRows`),
 * og `users` er nullbar fordi PostgREST-joinen kan gi null for en slettet
 * bruker. Webbens normaliserte rad og appens rad passer begge uten cast.
 */
export interface ModeContextPlayerRow {
  user_id: string;
  team_number: number;
  course_handicap: number | null;
  /** #2997: the unrounded course handicap frozen at start; null = not frozen. */
  raw_course_handicap?: number | null;
  tee_gender: ScoringGender;
  withdrawn_at: string | null;
  users: { name: string | null; nickname: string | null } | null;
}

export interface ModeResultExtras {
  wolfChoices?: WolfHoleChoice[];
  bingoBangoBongoHoles?: BingoBangoBongoHoleInput[];
}

/**
 * Ren (synkron) `ModeResult`-bygging fra allerede-hentede rader — fetch-fri delen
 * av `buildModeResultForGame`. Lar konsumenter som allerede har dataene (f.eks.
 * backfill fra en data-dump) regne uten en live Supabase-klient.
 */
export function buildModeResultFromData(
  game: GameForScoring,
  rawPlayers: GamePlayerRow[],
  holesRows: CourseHoleRow[],
  scoresRows: ScoreRow[],
  extras: ModeResultExtras = {},
): ModeResult | null {
  const players = rawPlayers.map((p) => ({
    ...p,
    team_number: p.team_number ?? 0,
  }));

  // #1441/#3174: only the holes the game counts reach the per-mode context
  // builder. The stroke index on each hole stays the course's own.
  const scopedHolesRows = holesForRange(
    holesRows.map((row) => ({ row, number: row.hole_number })),
    holeRangeForGame(game),
  ).map((wrapped) => wrapped.row);
  const scopedHoleNumbers = new Set(scopedHolesRows.map((h) => h.hole_number));
  const scopedScoresRows = scoresRows.filter((s) =>
    scopedHoleNumbers.has(s.hole_number),
  );

  // Ingen hull eller spillere → ikke noe meningsfullt resultat å lagre.
  if (scopedHolesRows.length === 0 || players.length === 0) return null;

  const ctx = buildContextForMode({
    gameId: game.id,
    gameMode: game.game_mode,
    modeConfig: game.mode_config,
    sourceGameId: game.source_game_id,
    players,
    holesRows: scopedHolesRows,
    scoresRows: scopedScoresRows,
    extras,
  });

  return computeLeaderboard(ctx);
}

/**
 * Format-switchen: ruter hvert `game_mode` til sin `build*Context`-hjelper.
 * Webbens resultat-bygger og native-appens tavle kaller begge denne.
 *
 * Wolf og BBB bygger med `extras.* ?? []`. Appen skiller «ikke hentet» fra
 * «ingen valg» og svarer `missing-choices` FØR den kaller hit
 * (`native/app/src/lib/scoringContext.ts`).
 */
export function buildContextForMode(args: {
  gameId: string;
  gameMode: GameMode;
  modeConfig: GameModeConfig;
  /** The round card the rows come from, or `null` (`buildUniformContext`). */
  sourceGameId: string | null;
  players: ModeContextPlayerRow[];
  holesRows: CourseHoleRow[];
  scoresRows: ScoreRow[];
  extras: ModeResultExtras;
}): ScoringContext {
  const { gameId, gameMode: mode, modeConfig, sourceGameId, players, holesRows, scoresRows, extras } =
    args;

  switch (mode) {
    case 'stableford':
    case 'modified_stableford':
      return buildStablefordContext({
        gameId,
        gameMode: mode,
        modeConfig,
        players,
        holesRows,
        scoresRows,
      });
    case 'solo_strokeplay':
      return buildSoloStrokeplayContext({ gameId, modeConfig, players, holesRows, scoresRows });
    case 'nassau':
      return buildNassauContext({ gameId, modeConfig, players, holesRows, scoresRows });
    case 'skins':
      return buildSkinsContext({ gameId, modeConfig, players, holesRows, scoresRows });
    case 'nines':
      return buildNinesContext({ gameId, modeConfig, players, holesRows, scoresRows });
    case 'round_robin':
      return buildRoundRobinContext({ gameId, modeConfig, players, holesRows, scoresRows });
    case 'mini_cup':
      return buildMiniCupContext({ gameId, modeConfig, players, holesRows, scoresRows });
    case 'mixed_round':
      return buildMixedRoundContext({ gameId, modeConfig, players, holesRows, scoresRows });
    case 'acey_deucey':
      return buildAceyDeuceyContext({ gameId, modeConfig, players, holesRows, scoresRows });
    case 'wolf':
      return buildWolfContext({
        gameId,
        modeConfig,
        players,
        holesRows,
        scoresRows,
        wolfChoices: extras.wolfChoices ?? [],
      });
    case 'bingo_bango_bongo':
      return buildBingoBangoBongoContext({
        gameId,
        modeConfig,
        players,
        holesRows,
        scoresRows,
        bingoBangoBongoHoles: extras.bingoBangoBongoHoles ?? [],
      });
    // Lag-/side-format uten dedikert builder — uniform context, team_number er
    // alltid satt på disse, så WD-filtrering + felt-map er nok.
    case 'best_ball':
    case 'singles_matchplay':
    case 'fourball_matchplay':
    case 'foursomes_matchplay':
    case 'greensome_matchplay':
    case 'chapman_matchplay':
    case 'gruesome_matchplay':
    case 'texas_scramble':
    case 'ambrose':
    case 'florida_scramble':
    case 'shamble':
    case 'patsome':
      return buildUniformContext({
        gameId,
        gameMode: mode,
        modeConfig,
        sourceGameId,
        players,
        holesRows,
        scoresRows,
      });
    default:
      return assertNever(mode);
  }
}

function assertNever(x: never): never {
  throw new Error(`Unhandled game_mode in buildModeResultForGame: ${String(x)}`);
}
