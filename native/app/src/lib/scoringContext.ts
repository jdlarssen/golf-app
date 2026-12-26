// Native N4 (#1828): broen fra appens data til den DELTE scoring-motoren.
//
// Appen regner ingenting selv. Den bygger `ScoringContext` — bundelen fra
// `cache_entries` for spillere/hull, den lokale SQLite-basen for slag — og
// sender den inn i `computeLeaderboard`, nøyaktig samme funksjon webbens
// leaderboard kaller. Får de to samme input, gir de samme tall.
//
// Tre valg bærer fila:
//
//  1. **Kartleggingen bor i de delte `build*Context`-hjelperne.** Nassau vil ha
//     `teamNumber: null`, round robin vil ha slot-nummeret, stableford vil ha
//     laget kun i par-varianten. De reglene har ETT hjem (`lib/scoring/context/`),
//     og appen oversetter derfor camelCase → rå rad og lar hjelperen svare — samme
//     grep som `roster.ts` bruker mot flight-reglene. Også format-switchen er
//     delt: `buildContextForMode` i `lib/scoring/buildModeResultFromData.ts`,
//     den samme webbens resultat-bygger kaller (#2228). Appen legger bare
//     `missing-choices`-sjekken foran (se `ScoringExtras`).
//  2. **Trukne spillere filtreres av byggerne, ikke her (#1846).** Adapteren
//     sender `withdrawn_at` videre som den står og lar hver delte hjelper
//     avgjøre, nøyaktig som webbens resultat-bygger
//     (`buildModeResultForGame`, den sammendrag, referat, cup og statistikk
//     leser) gjør. `buildStablefordContext`, `buildSoloStrokeplayContext` og
//     `buildUniformContext` (lag-, matchplay- og scramble-familien) luker ut de
//     trukne selv, både fra spillerne og fra slagene deres. Wolf, skins, nines,
//     nassau, round robin, acey deucey og BBB beholder dem — webbens tavle-ruter
//     mater dem med ufiltrerte `game_players`, og byggerne har ingen WD-regel.
//     Et filter her ville gitt appen andre tall enn nettsiden i den familien: i
//     wolf styrer antallet n både rotasjonslengden (R = floor(18/n)·n) og
//     lone/blind-potten, så én trukket spiller mindre flyttet både wolfen på
//     trailing-hullene og poengsummen.
//     Kjent rest (#1958): webbens LIVE-tavle for matchplay- og scramble-
//     familien bygger konteksten inline UTEN WD-filter, i strid med sin egen
//     resultat-bygger. Appen følger resultat-byggeren; den tvisten er webbens.
//  3. **Ingen kast.** Et spill uten bane, uten spillere eller med en `mode_config`
//     appen ikke kjenner igjen gir et typet «nei» tilbake, ikke et unntak. En
//     leaderboard-skjerm som krasjer midt i runden er verre enn en som sier at
//     tabellen kommer på nettsiden.
import { isUnknownMiniCupSetup } from '../../../../lib/games/miniCup';
import { isUnknownMixedRoundSetup } from '../../../../lib/games/mixedRound';
import { computeLeaderboard } from '../../../../lib/scoring';
import {
  matchStrokeField,
  matchStrokeHandicap,
  playerStrokeHandicap,
  type MatchStrokeField,
  type MatchStrokeInput,
} from '../../../../lib/scoring/allocatedStrokes';
import { toScoringHoles } from '../../../../lib/scoring/context/scoringHoles';
import { strokesForHole } from '../../../../lib/scoring/strokeAllocation';
import { buildContextForMode } from '../../../../lib/scoring/buildModeResultFromData';
import type {
  BingoBangoBongoHoleInput,
  GameMode,
  GameModeConfig,
  ModeResult,
  ScoringContext,
  ScoringGender,
  WolfHoleChoice,
} from '../../../../lib/scoring/modes/types';
import type { LocalScore } from '../data/db';
import type { BundleGame, BundlePlayer, GameBundle } from '../data/gameBundle';
import { gameHoleNumbers, gameHoles } from './segmentRound';

/**
 * Hvorfor appen ikke kan regne ut et resultat.
 *
 *  - `unknown-mode`   — `games.game_mode` er en verdi denne app-versjonen ikke
 *                       kjenner. Skjer hvis serveren får et nytt format før
 *                       appen er oppdatert.
 *  - `missing-config` — `mode_config.kind` peker på et ANNET format enn
 *                       `game_mode`. Raden gir da to motstridende svar på hva
 *                       runden er, og motoren narrower på `kind` — en gjetning
 *                       her ville gitt tall som ser riktige ut. En config som
 *                       bare MANGLER (`{}`, som er kolonnens egen default) er
 *                       ikke dette: den utledes fra `game_mode`, slik webben
 *                       gjør (#1976).
 *  - `unknown-setup`  — en minicup (#3199) eller Byttelag (#3209) med et oppsett
 *                       denne app-versjonen ikke kjenner.
 *                       Et senere oppsett skal ikke bli til gale matcher her.
 *  - `missing-choices`— wolf/BBB: halve regnestykket bor i per-hull-tabeller,
 *                       og kalleren har ikke tredd dem inn. Se `ScoringExtras`
 *                       for hvorfor svaret er «nei» og ikke en tom liste.
 *  - `no-course`      — bundelen har ingen hull (banen er ikke satt ennå).
 *  - `no-players`     — den ferdig bygde konteksten har ingen spillere: tomt
 *                       roster, eller et format der byggeren luker ut de trukne
 *                       (stableford, solo, lag-familien) og alle er trukket. I
 *                       hull-for-hull-familien beholder byggeren de trukne, så
 *                       et helt trukket felt gir en gyldig kontekst der.
 */
export type ScoringContextProblem =
  | 'unknown-mode'
  | 'missing-config'
  | 'unknown-setup'
  | 'missing-choices'
  | 'no-course'
  | 'no-players';

export type ScoringContextOutcome =
  | { ok: true; ctx: ScoringContext }
  | { ok: false; problem: ScoringContextProblem };

export type LeaderboardOutcome =
  | { ok: true; result: ModeResult }
  | { ok: false; problem: ScoringContextProblem };

/**
 * Input som IKKE ligger i bundelen eller i den lokale slag-basen: wolf- og
 * BBB-valgene fra sine egne per-hull-tabeller (`data/choices.ts`).
 *
 * **`undefined` og `[]` betyr to helt ulike ting, og det er hele poenget.**
 * `[]` = hentet, ingen har valgt ennå — et gyldig mellomresultat, samme som på
 * web før første valg. `undefined` = ikke hentet (kaldstart offline, nettfeil).
 * De to må ikke kollapse: bygger vi en wolf-kontekst med tom liste fordi
 * hentingen feilet, får spilleren en tabell der hvert hull står uavgjort — som
 * ser autoritativ ut og er ren fiksjon. Det var grunnen til at formatet var
 * gatet i det hele tatt.
 *
 * Derfor svarer adapteren `missing-choices` i stedet for å gjette. Selve
 * TEKSTEN spilleren får eies av skjermen (`PROBLEM_MESSAGES`), på linje med
 * `no-course` og `no-players` — dette laget sier bare hvilket input som mangler.
 */
export interface ScoringExtras {
  /** Alle wolf-valg i spillet. `undefined` = ikke hentet, ikke «ingen valg». */
  wolfChoices?: WolfHoleChoice[];
  /** Alle BBB-hullrader i spillet. Samme `undefined`-semantikk som over. */
  bingoBangoBongoHoles?: BingoBangoBongoHoleInput[];
}

/**
 * Rå `game_players`-rad slik de delte hjelperne leser den. Alle feltene de
 * enkelte hjelperne krever ligger her samlet; strukturell typing gjør at hver
 * hjelper plukker sine egne.
 */
interface ContextPlayerRow {
  user_id: string;
  team_number: number;
  course_handicap: number | null;
  /** #2997: det urundede banehandicapet starten frøs, eller null. */
  raw_course_handicap: number | null;
  tee_gender: ScoringGender;
  withdrawn_at: string | null;
  /**
   * Alltid satt. Hjelperne filtrerer på `users != null` fordi PostgREST-joinen
   * deres kan gi null for en slettet bruker — bundelen har alt kollapset det
   * til `name: null`, så et null her ville kastet ut navnløse spillere som
   * faktisk er med i runden.
   */
  users: { name: string | null; nickname: string | null };
}

interface ContextHoleRow {
  hole_number: number;
  par_mens: number;
  par_ladies: number;
  par_juniors: number;
  stroke_index: number;
}

interface ContextScoreRow {
  user_id: string;
  hole_number: number;
  strokes: number | null;
}

const KNOWN_MODES: readonly GameMode[] = [
  'best_ball',
  'stableford',
  'modified_stableford',
  'singles_matchplay',
  'solo_strokeplay',
  'texas_scramble',
  'ambrose',
  'florida_scramble',
  'fourball_matchplay',
  'foursomes_matchplay',
  'greensome_matchplay',
  'chapman_matchplay',
  'gruesome_matchplay',
  'wolf',
  'nassau',
  'skins',
  'bingo_bango_bongo',
  'nines',
  'round_robin',
  'acey_deucey',
  'shamble',
  'patsome',
  'mini_cup',
  'mixed_round',
];

const GENDERS: readonly ScoringGender[] = ['mens', 'ladies', 'juniors'];

function asGameMode(raw: string): GameMode | null {
  return KNOWN_MODES.includes(raw as GameMode) ? (raw as GameMode) : null;
}

/**
 * `tee_gender` er en DB-enum, men bundelen bærer den som `string`.
 * `'mens'` er samme fallback som scoring-lagets egen `parFor`.
 */
function asGender(raw: string): ScoringGender {
  return GENDERS.includes(raw as ScoringGender) ? (raw as ScoringGender) : 'mens';
}

/**
 * Verdiene webbens motor lander på når `mode_config.kind` IKKE er modusens
 * egen — else-grenene i `lib/scoring/modes/*.ts`, tall for tall.
 *
 * Bare de seks modiene der motoren leser feltet DIREKTE etter en kind-sjekk
 * står her. De øvrige gir samme svar uten en eneste rad:
 *
 *  - greensome/foursomes/fourball/round_robin har BÅDE en kind-vakt og en
 *    `typeof raw === 'number'`-vakt med samme tall, så et utledet objekt uten
 *    feltet lander på nøyaktig den samme defaulten (100/100/100/85);
 *  - skins, nassau, nines, acey_deucey, shamble og patsome caster configen og
 *    sjekker verdien, ikke `kind`;
 *  - stableford/modified_stableford leser `team_size`, og `undefined` faller
 *    til `computeSolo` akkurat som webbens `1` gjør;
 *  - best_ball, singles_matchplay, solo_strokeplay og bingo_bango_bongo leser
 *    aldri configen.
 *
 * MERK at scramble-radene betyr BRUTTO (`0`), ikke den golf-riktige 25/10 %.
 * Det er ikke en feil her: det er nøyaktig det tornygolf.no viser for samme
 * rad i dag, og paritet er hele poenget. Skal defaulten endres, endres den på
 * webben først.
 *
 * #3002: `team_handicap_rule` (scramble) og `fourball_allowance_pct` (patsome)
 * trenger ingen rad her. Motoren leser en manglende nøkkel som den gamle
 * regelen, både på webben og i appen.
 */
const MODE_CONFIG_FALLBACK_FIELDS: Partial<Record<GameMode, Record<string, unknown>>> = {
  wolf: { wolf_scoring: 'net' },
  texas_scramble: { team_handicap_pct: 0 },
  ambrose: { team_handicap_pct: 0 },
  florida_scramble: { team_handicap_pct: 0 },
  gruesome_matchplay: { allowance_pct: 50 },
  chapman_matchplay: { allowance_pct: 100 },
};

/**
 * `mode_config` kommer inn som `unknown` (kolonnen er `jsonb`).
 *
 * Kolonnen er `not null default '{}'::jsonb` (0030), så et TOMT objekt er
 * DB-ens egen default — ikke et ødelagt spill. Webben behandler det som en
 * ren fraværssak: `computeLeaderboard` ruter på `games.game_mode`, og hver
 * `compute()` leser sine felt bak en defensiv vakt. Derfor UTLEDER vi `kind`
 * fra `game_mode` når den mangler, og legger på nøyaktig de verdiene webben
 * ville brukt (over) — så tavla i appen blir den samme som på nettsiden.
 *
 * En `kind` som ER satt og peker på et ANNET format er noe helt annet: da har
 * raden to motstridende svar på hva runden er, og motorens `kind ===`-vakter
 * ville stille valgt game_mode-grenen med en fremmed configs felter. Tall som
 * ser autoritative ut og er oppspinn. Den svarer fortsatt `null`.
 *
 * Felt som ligger ved siden av en manglende `kind` tas IKKE med: ingen leser
 * har noensinne sett dem (alle vaktene narrower på kind først), så å plukke
 * dem opp nå ville gitt appen andre tall enn nettsiden.
 */
export function asModeConfig(mode: GameMode, raw: unknown): GameModeConfig | null {
  const derived = { kind: mode, ...MODE_CONFIG_FALLBACK_FIELDS[mode] } as GameModeConfig;
  if (typeof raw !== 'object' || raw === null) return derived;
  const kind = (raw as { kind?: unknown }).kind;
  if (kind === undefined || kind === null) return derived;
  return kind === mode ? (raw as GameModeConfig) : null;
}

/**
 * En minicup (#3199) eller Byttelag (#3209) med et oppsett denne app-versjonen
 * ikke kjenner. Hjem, hullsiden og tavla sier det rett ut. I en minicup kan
 * slagene føres som før, for hver spiller har sin egen ball. I Byttelag kan en ny
 * del ha én ball per lag, så der er føringen stengt.
 */
export function hasUnknownSetup(game: Pick<BundleGame, 'gameMode' | 'modeConfig'>): boolean {
  return (
    isUnknownMiniCupSetup(game.gameMode, game.modeConfig) || isUnknownMixedRoundSetup(game.gameMode, game.modeConfig)
  );
}

/**
 * Slagene én spiller får på ett hull, slik motoren regner dem (#2218):
 * allowance i fourball og round robin, 0 i brutto-valgene, og forskjellen til
 * den laveste i en ny singel-, four-ball- eller Round Robin-match (revisjonen
 * 20.11, #2997). Regelen bor i den delte `allocatedStrokes.ts`
 * (`matchStrokeHandicap`) — appen skriver den ikke på nytt, den sender bare
 * inn samme config som motoren får (`asModeConfig`).
 *
 * `player` er spillerens frosne heltall og, når starten frøs det, det urundede
 * banehandicapet, og teen (#2941). `matchBases` kommer fra
 * {@link matchCourseHandicaps} over hele rosteret og hullene i spillets
 * segment; singel, four-ball og Round Robin leser det, og en ny match legger
 * til forskjellen i par.
 *
 * `null` = ukjent: configen peker på et annet format, og motoren ville ikke
 * regnet. Eller en minicup, der slagene hører til hver match (#3199). Samme «ukjent er null, aldri 0» som lagkortene. Et manglende
 * banehandicap regnes derimot som 0, som webben gjør.
 */
export function playerExtraForHole(
  game: Pick<BundleGame, 'gameMode' | 'modeConfig'>,
  player: Pick<BundlePlayer, 'courseHandicap' | 'rawCourseHandicap'> & { teeGender?: string | null },
  strokeIndex: number,
  matchBases: MatchStrokeInput,
): number | null {
  const mode = game.gameMode as GameMode;
  const cfg = asModeConfig(mode, game.modeConfig);
  if (cfg === null) return null;
  const playing = matchStrokeHandicap(mode, cfg, player, matchBases);
  return playing === null ? null : strokesForHole(playing, strokeIndex);
}

/**
 * Spillerne den laveste i matchen finnes fra, som {@link playerExtraForHole}
 * trenger — samme utvalg som motoren (`matchStrokeField`: side 1 og 2 uten
 * trukne i singel og four-ball, plass 1–4 i Round Robin), med teen og hullene
 * i spillets segment for tilleggsslagene ved ulik par (#2941). Et manglende
 * tall regnes som 0, som over.
 */
export function matchCourseHandicaps(
  bundle: Pick<GameBundle, 'game' | 'players' | 'holes'>,
): MatchStrokeField {
  return matchStrokeField(
    bundle.game.gameMode as GameMode,
    bundle.players,
    toScoringHoles(toHoleRows(bundle)),
  );
}

/**
 * Handicapen slagene over er fordelt fra: banehandicapen etter formatets
 * allowance eller brutto-valg, av det urundede tallet når starten frøs det
 * (#2997). Hodet på scorekortet (#2262) viser den, så tallet i hodet og
 * NETTO-raden kommer fra samme sted. `null` = ukjent config, som
 * {@link playerExtraForHole}.
 */
export function playerStrokeHandicapFor(
  game: Pick<BundleGame, 'gameMode' | 'modeConfig'>,
  courseHandicap: number,
  rawCourseHandicap?: number | null,
): number | null {
  const mode = game.gameMode as GameMode;
  const cfg = asModeConfig(mode, game.modeConfig);
  if (cfg === null) return null;
  return playerStrokeHandicap(mode, cfg, courseHandicap, rawCourseHandicap);
}

/**
 * HELE rosteret, trukne spillere inkludert — se punkt 2 i topptekstet.
 *
 * Eksportert (#2254) for Hjem-heltekortet, som mater tavlas `computeLiveBoard`
 * med samme rader som tabellen her får. En kopi ville vært et andre hjem for
 * kartleggingen.
 */
export function toPlayerRows(bundle: GameBundle): ContextPlayerRow[] {
  return bundle.players.map((player) => ({
    user_id: player.userId,
    // Kolonnen er nullable i prod (#844). `?? 0` er samme kollaps som
    // webbens `buildModeResultFromData` gjør på grensen.
    team_number: player.teamNumber ?? 0,
    course_handicap: player.courseHandicap,
    raw_course_handicap: player.rawCourseHandicap ?? null,
    tee_gender: asGender(player.teeGender),
    // Den EKTE verdien. Hardkodet `null` her ville gjort WD-filtrene i
    // stableford-, solo- og uniform-byggerne til død kode.
    withdrawn_at: player.withdrawnAt,
    users: { name: player.name, nickname: player.nickname },
  }));
}

/**
 * Hullene i spillets segment (#2752), samme klipp som webbens tavle
 * (`leaderboardContent.tsx`): en halvdel av en delt cup-dag er 9 hull for motoren.
 */
export function toHoleRows(bundle: Pick<GameBundle, 'game' | 'holes'>): ContextHoleRow[] {
  return gameHoles(bundle).map((hole) => ({
    hole_number: hole.holeNumber,
    par_mens: hole.parMens,
    par_ladies: hole.parLadies,
    par_juniors: hole.parJuniors,
    stroke_index: hole.strokeIndex,
  }));
}

/**
 * ALLE spillets rader fra den lokale basen, ikke bare mine.
 * `strokes` → `gross`: motoren har ikke noe puttbegrep.
 *
 * Filteret luker kun bort rader fra brukere som ikke står i rosteret i det
 * hele tatt. Slagene til trukne spillere blir med videre; byggerne som
 * filtrerer dem dropper dem selv, og de som ikke gjør det skal ha dem (web).
 */
export function toScoreRows(
  scores: readonly LocalScore[],
  rosterUserIds: ReadonlySet<string>,
): ContextScoreRow[] {
  return scores
    .filter((score) => rosterUserIds.has(score.userId))
    .map((score) => ({
      user_id: score.userId,
      hole_number: score.holeNumber,
      strokes: score.strokes,
    }));
}

/**
 * Tidspunktet slaget ble ført, for rekkefølgen hullene er spilt i
 * (`groupOrder`, #3174). En shotgun får ingen: tavla i appen følger
 * hullrekkefølgen der.
 */
export function enteredAt(game: Pick<BundleGame, 'startType'>, score: LocalScore): string | null {
  return game.startType === 'shotgun' ? null : score.clientUpdatedAt;
}

/**
 * Bygg `ScoringContext` for ett spill fra bundelen og de lokale slagene.
 *
 * Ren funksjon: ingen nett, ingen SQLite, ingen React. Kalleren har allerede
 * lest begge kildene.
 */
export function buildScoringContext(
  bundle: GameBundle,
  scores: readonly LocalScore[],
  extras: ScoringExtras = {},
): ScoringContextOutcome {
  const mode = asGameMode(bundle.game.gameMode);
  if (mode === null) return { ok: false, problem: 'unknown-mode' };
  if (hasUnknownSetup(bundle.game)) return { ok: false, problem: 'unknown-setup' };

  const modeConfig = asModeConfig(mode, bundle.game.modeConfig);
  if (modeConfig === null) return { ok: false, problem: 'missing-config' };

  const holesRows = toHoleRows(bundle);
  if (holesRows.length === 0) return { ok: false, problem: 'no-course' };

  const players = toPlayerRows(bundle);
  // Tomt roster er `no-players` uansett format, og avgjøres FØR switchen: et
  // spill uten spillere skal ikke svare `missing-choices` bare fordi det er
  // wolf. Den andre veien til `no-players` — alle trukket i et format som
  // filtrerer — kan bare avgjøres på den ferdige konteksten, under.
  if (players.length === 0) return { ok: false, problem: 'no-players' };
  const rosterUserIds = new Set(players.map((player) => player.user_id));
  const segmentHoles = new Set(gameHoleNumbers(bundle.game));
  const scoresRows = toScoreRows(scores, rosterUserIds).filter((row) =>
    segmentHoles.has(row.hole_number),
  );

  // Halve regnestykket i wolf og BBB ligger i `wolf_hole_choices` /
  // `bingo_bango_bongo_holes`. Har kalleren dem ikke, sier vi fra — aldri en
  // kontekst med tom liste (se `ScoringExtras`). Den delte switchen bygger med
  // `?? []`, så sjekken må stå her, foran kallet.
  if (mode === 'wolf' && extras.wolfChoices === undefined) {
    return { ok: false, problem: 'missing-choices' };
  }
  if (mode === 'bingo_bango_bongo' && extras.bingoBangoBongoHoles === undefined) {
    return { ok: false, problem: 'missing-choices' };
  }

  const ctx = buildContextForMode({
    gameId: bundle.game.id,
    gameMode: mode,
    modeConfig,
    sourceGameId: bundle.game.sourceGameId ?? null,
    players,
    holesRows,
    scoresRows,
    extras,
  });
  // `no-players` avgjøres på den FERDIGE konteksten, ikke på rosteret: hvilke
  // spillere motoren faktisk får er byggerens svar, ikke vårt. Tomt roster og
  // «alle trukket i et format som filtrerer» ender begge her; et helt trukket
  // wolf-felt gjør det ikke, like lite som på web.
  if (ctx.players.length === 0) return { ok: false, problem: 'no-players' };
  return { ok: true, ctx };
}

/**
 * Bundelen + de lokale slagene → ferdig `ModeResult` fra den delte motoren.
 * Skjermen kaller denne; adapteren over er skilt ut så mappingen kan testes
 * uten å gå gjennom 22 mode-moduler.
 */
export function computeGameLeaderboard(
  bundle: GameBundle,
  scores: readonly LocalScore[],
  extras: ScoringExtras = {},
): LeaderboardOutcome {
  const outcome = buildScoringContext(bundle, scores, extras);
  if (!outcome.ok) return outcome;
  return { ok: true, result: computeLeaderboard(outcome.ctx) };
}
