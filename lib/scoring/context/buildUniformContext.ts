import {
  modeCollapsesToTeamCard,
  rowModeOf,
  type ScoringContext,
  type GameMode,
  type GameModeConfig,
  type ScoringGender,
} from '@/lib/scoring/modes/types';
import { foldTeamRows } from './foldTeamRows';

/**
 * Rå spiller-rad slik den uniforme byggingen leser den. Strukturell type, som
 * hos søsknene i denne mappa — kallstedene sender sine egne rad-typer inn.
 *
 * `team_number` er `number`, ikke `number | null`: kolonnen ER nullable i prod
 * (#844), men nullen kollapses ÉN gang på normaliseringsgrensen
 * (`buildModeResultFromData`s `?? 0`, appens `toPlayerRows`). Den typen holder
 * grensen der den er, i stedet for å la nullen sive ned hit.
 */
export interface UniformContextPlayerRow {
  user_id: string;
  team_number: number;
  course_handicap: number | null;
  /**
   * #2997: the unrounded course handicap frozen at start; null = not frozen.
   * Optional so a row from before the column reads as null.
   */
  raw_course_handicap?: number | null;
  tee_gender: ScoringGender;
  withdrawn_at: string | null;
  users: { name: string | null; nickname: string | null } | null;
}

export interface UniformContextHoleRow {
  hole_number: number;
  par_mens: number;
  par_ladies: number;
  par_juniors: number;
  stroke_index: number;
}

export interface UniformContextScoreRow {
  user_id: string;
  hole_number: number;
  strokes: number | null;
}

/**
 * Uniform context for lag-/side-modi uten dedikert builder — best ball,
 * matchplay-familien, scramble-familien, shamble og patsome. Alle er
 * lag-/side-format der `team_number` alltid er satt, så WD-filtrering +
 * felt-map er nok; ingen av dem trenger mode-spesifikk lag-logikk.
 *
 * Speiler leaderboard-sidens inline-mapping (`teamNumber` verbatim,
 * `flightNumber: null`, WD-filtrert på både spillere og scores).
 *
 * **Filtreringen bor her** (#1831): trukne spillere og rader uten `users`-join
 * lukes ut i hjelperen, ikke hos kalleren, så både webbens
 * `buildModeResultForGame` og native-appens adapter ser nøyaktig samme felt.
 * Kallsteder som allerede filtrerer selv får et no-op — ikke en annen regel.
 *
 * Merk asymmetrien i filtrene, den er bevisst og delt med
 * `buildStablefordContext`: `players` lukes på `users != null &&
 * withdrawn_at == null`, mens `scores` lukes KUN på de trukne. En
 * `users == null`-rad som ikke er trukket mister altså spiller-raden, men
 * beholder scorene sine.
 *
 * **Unntak: én-ball-formatene** (#2067, `modeCollapsesToTeamCard(mode, 18)`:
 * scramble-familien, alternate-shot-matchplay, patsome). Laget spiller én
 * ball, og en kontosletting midt i runden trekker medlemmet (0174). Et trukket
 * medlem blir da stående på laget så lenge minst ett medlem fortsatt spiller:
 * lag-handicapet og sidestørrelsen (foursomes krever nøyaktig to) er som før
 * slettingen. Lagets delte rader foldes med `foldTeamRows` inn på kapteinen
 * modusene leser (lex-min av hele laget), med den nye eierens rader først.
 * Det trukne medlemmets egen ball (patsome hull 1–6) lukes som før. Er hele
 * laget trukket, er laget ute, som før.
 *
 * Import-ren med vilje (ingen `server-only`): native-appen importerer denne
 * modulen direkte, slik at regelen har ett hjem i stedet for to.
 */
export function buildUniformContext(opts: {
  gameId: string;
  gameMode: GameMode;
  modeConfig: GameModeConfig;
  /**
   * `source_game_id`: the round card the rows come from, or `null`. Required, so
   * a caller can not forget it: a match on a round card counts the teammate's
   * strokes where the captain has none (`rowModeOf`).
   */
  sourceGameId: string | null;
  players: UniformContextPlayerRow[];
  holesRows: UniformContextHoleRow[];
  scoresRows: UniformContextScoreRow[];
}): ScoringContext {
  const { gameId, gameMode, modeConfig, sourceGameId, players, holesRows, scoresRows } = opts;

  const withdrawnIds = new Set(
    players.filter((p) => p.withdrawn_at != null).map((p) => p.user_id),
  );

  // #2067: i én-ball-formatene blir et trukket medlem stående på et lag som
  // fortsatt har et aktivt medlem.
  // Regnes over spillerne konteksten kan beholde (users-join satt), så
  // foldingen aldri legger lagets rader på en id modusene ikke leser.
  const oneBall = modeCollapsesToTeamCard(gameMode, 18);
  const joined = players.filter((p) => p.users != null);
  const teamsInPlay = new Set(
    joined.filter((p) => p.withdrawn_at == null).map((p) => p.team_number),
  );
  const keptWithdrawnIds = new Set(
    oneBall
      ? joined
          .filter((p) => p.withdrawn_at != null && teamsInPlay.has(p.team_number))
          .map((p) => p.user_id)
      : [],
  );
  const scores = foldTeamRows({
    roster: joined,
    rows: scoresRows.map((s) => ({
      userId: s.user_id,
      holeNumber: s.hole_number,
      strokes: s.strokes,
    })),
    mode: rowModeOf(gameMode, sourceGameId !== null),
    onto: 'teamCaptain',
  });

  return {
    game: { id: gameId, game_mode: gameMode, mode_config: modeConfig },
    players: players
      .filter(
        (p) =>
          p.users != null &&
          (p.withdrawn_at == null || keptWithdrawnIds.has(p.user_id)),
      )
      .map((p) => ({
        userId: p.user_id,
        teamNumber: p.team_number,
        flightNumber: null,
        courseHandicap: p.course_handicap ?? 0,
        rawCourseHandicap: p.raw_course_handicap ?? null,
        teeGender: p.tee_gender,
      })),
    holes: holesRows.map((h) => ({
      number: h.hole_number,
      par: h.par_mens,
      parByGender: {
        mens: h.par_mens,
        ladies: h.par_ladies,
        juniors: h.par_juniors,
      },
      strokeIndex: h.stroke_index,
    })),
    scores: scores
      .filter(
        (s) =>
          !withdrawnIds.has(s.userId) ||
          (keptWithdrawnIds.has(s.userId) &&
            modeCollapsesToTeamCard(gameMode, s.holeNumber)),
      )
      .map((s) => ({
        userId: s.userId,
        holeNumber: s.holeNumber,
        gross: s.strokes,
      })),
  };
}
