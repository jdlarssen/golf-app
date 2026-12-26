// Felles types for mode-router (lib/scoring/index.ts) og mode-modules
// (lib/scoring/modes/*). Discriminated union på `kind` matcher
// games.game_mode-discriminator i DB.

import type { MiniCupConfig } from '@/lib/games/miniCup';
import type { MixedRoundConfig } from '@/lib/games/mixedRound';
import type { HoleRange } from '../holeSegment';
import type { TieDecider } from '../tiebreaker';
import type { MiniCupResult } from './miniCup';
import type { MixedRoundResult } from './mixedRound';

export type GameMode =
  | 'best_ball'
  | 'stableford'
  | 'modified_stableford'
  | 'singles_matchplay'
  | 'solo_strokeplay'
  | 'texas_scramble'
  | 'ambrose'
  | 'florida_scramble'
  | 'fourball_matchplay'
  | 'foursomes_matchplay'
  | 'greensome_matchplay'
  | 'chapman_matchplay'
  | 'wolf'
  | 'nassau'
  | 'skins'
  | 'bingo_bango_bongo'
  | 'nines'
  | 'round_robin'
  | 'acey_deucey'
  | 'shamble'
  | 'patsome'
  | 'gruesome_matchplay'
  | 'mini_cup'
  | 'mixed_round';

/**
 * Norske visnings-labels for hver spillmodus. Brukes av ModeChip i admin-
 * surfaces og av detail-pages som viser «Spillform: …». Holdt som single
 * source of truth slik at vi ikke driver ulike norske oversettelser per
 * call-site. Speilet `STATUS_LABELS` i `lib/games/status.ts`.
 */
export const MODE_LABELS: Record<GameMode, string> = {
  best_ball: 'Best ball',
  stableford: 'Stableford',
  modified_stableford: 'Modifisert Stableford',
  singles_matchplay: 'Matchplay',
  solo_strokeplay: 'Slagspill',
  texas_scramble: 'Texas scramble',
  ambrose: 'Ambrose',
  florida_scramble: 'Florida Scramble',
  fourball_matchplay: 'Fourball',
  foursomes_matchplay: 'Foursomes',
  greensome_matchplay: 'Greensome',
  chapman_matchplay: 'Chapman',
  wolf: 'Wolf',
  nassau: 'Nassau',
  skins: 'Skins',
  bingo_bango_bongo: 'Bingo Bango Bongo',
  nines: 'Nines / Split Sixes',
  round_robin: 'Round Robin',
  acey_deucey: 'Acey Deucey',
  shamble: 'Shamble / Champagne Scramble',
  patsome: 'Patsome',
  gruesome_matchplay: 'Gruesome',
  mini_cup: 'Sluttspill',
  mixed_round: 'Byttelag',
};

/**
 * True for stableford-familien (standard + modified). Begge deler all UI-,
 * wizard-, scorekort- og leaderboard-oppførsel — eneste forskjellen er poeng-
 * tabellen. Brukes på `game_mode`-baserte routing-/display-sjekker som ellers
 * bare så `=== 'stableford'`. For `mode_config.kind`-narrows (der TS må narrowe
 * til varianter med `team_size`) brukes en inline `kind === 'stableford' ||
 * kind === 'modified_stableford'`-sjekk i stedet (#281).
 */
export function isStablefordFamily(mode: GameMode): boolean {
  return mode === 'stableford' || mode === 'modified_stableford';
}

/**
 * True for scramble-familien (Texas scramble + Ambrose + Florida Scramble).
 * Alle deler struktur: én ball per lag, lag-kaptein (lex-min userId) eier
 * scores-radene, lag-grid i wizard/game-home, samme leaderboard-/podium-/
 * mail-visning (alle returnerer `kind: 'texas_scramble'` fra scoring-laget).
 * Eneste forskjeller er lagstørrelse, default-lag-handicap og format-navn.
 * Brukes på `game_mode`-baserte routing-/display-sjekker. Speiler
 * `isStablefordFamily`. #284 (Ambrose), #283 (Florida Scramble).
 *
 * NB: hold mode-spesifikke greiner der default-pct eller copy avviker (Texas
 * 4-mann 10 %, Ambrose 12,5 %, Florida 3-mann 15 %/4-mann 10 %; ulik
 * format-label/helper-tekst; Florida har step-aside-påminnelse).
 */
export function isScrambleFamily(mode: GameMode): boolean {
  return mode === 'texas_scramble' || mode === 'ambrose' || mode === 'florida_scramble';
}

/**
 * True for alternate-shot matchplay-familien (foursomes + greensome + chapman).
 * Alle tre er 2v2 med én ball per lag, kaptein eier scores-radene, Layout B
 * head-to-head-scorekort, cup-snapshot, foursomes-view/podium (alle returnerer
 * `kind: 'foursomes_matchplay'` fra scoring-laget). Forskjellene er lag-handicap-
 * formelen (foursomes = sum/50; greensome + chapman = 60/40/100) og on-course-
 * mekanikken (greensome velger beste utslag; chapman bytter ball, så velger).
 * Brukes på `game_mode`-baserte routing-/display-sjekker. #289, #290.
 *
 * NB: hold mode-spesifikke greiner der oppførsel avviker:
 *  - tee-starter-banner er foursomes-eksklusiv — bruk eksakt
 *    `game_mode === 'foursomes_matchplay'`-sjekk for banner-gating (greensome
 *    og chapman har begge utslag hvert hull, ingen fast rotasjon)
 *  - chapman har en egen phase-stripe (bytt → velg → annenhver)
 */
export function isAlternateShotMatchplay(mode: GameMode): boolean {
  return (
    mode === 'foursomes_matchplay' ||
    mode === 'greensome_matchplay' ||
    mode === 'chapman_matchplay' ||
    mode === 'gruesome_matchplay'
  );
}

/**
 * True for hele matchplay-familien (1v1 singles + 2v2 fourball + alternate-shot-
 * familien foursomes/greensome/chapman/gruesome). Alle deler duell-baseline:
 * hull-for-hull W/L/T mellom to sider, ingen podium/leaderboard og bevisst ingen
 * reveal-props. Single source of truth for «er dette et matchplay-format» på
 * `game_mode`-baserte routing-/display-sjekker.
 *
 * Brukes til å skjule sideturnering-bryteren i veiviseren for matchplay —
 * duell-kortet har ingen tabs-flate å henge en LD/CTP-fane på (#576 utsatte
 * dette til egen sak). Leaderboardet trenger ingen eksplisitt skip: matchplay-
 * grenene returnerer sin egen duell-visning før side-grenen nås.
 */
export function isMatchplayFamily(mode: GameMode): boolean {
  return (
    mode === 'singles_matchplay' ||
    mode === 'fourball_matchplay' ||
    isAlternateShotMatchplay(mode)
  );
}

/**
 * True for formater der spillet kan telle færre enn 18 hull (#1441, D11; et
 * hvilket som helst strekk siden #3174). TS-motparten til CHECK-en
 * `games_hole_range_modes` (0274, tidligere `games_hole_segment_matchplay_only`
 * i 0151/0152); `holeSegmentDbCheck.test.ts` leser migrasjonen som fasit og
 * forventer at denne funksjonen er enig for hver `game_mode`.
 *
 * = hele matchplay-familien (duell-hull-for-hull, D2: motoren regner mot
 * antall hull i `ctx.holes` i stedet for hardkodet 18) PLUSS `best_ball`.
 * Best ball er tatt inn fordi splittet cup-dags back9-host er nettopp et
 * best ball-spill (individuell føring, netto lagtotal på 85 % allowance) —
 * singles-matchene på back9 avleder scores derfra via `source_game_id`
 * (D3/D11). Øvrige strokeplay-formater (stableford, texas/ambrose/florida,
 * shamble, patsome, wolf/nassau/skins/nines/bbb/round_robin/acey_deucey)
 * forblir strukturelt 18-hulls — de har ikke fått en segment-aware motor.
 *
 * Eksplisitt sammensetning (ikke egen switch): arver `isMatchplayFamily` og
 * legger kun `best_ball` på toppen, slik at de to predikatene ikke kan drive
 * fra hverandre uten en eksplisitt kodeendring her.
 */
export function supportsHoleSegment(mode: GameMode): boolean {
  return isMatchplayFamily(mode) || mode === 'best_ball';
}

/**
 * True for formater der hele laget deler ÉN scores-rad, eid av lag-kapteinen
 * (lex-min userId, se `pickTeamCaptain` i `lib/games/teamCaptain.ts`). Single
 * source of truth for «hvem eier radene her» — hull-siden bygger ett kort per
 * lag i stedet for ett per spiller, og Hjem-kortet må telle kapteinens rader
 * for å se makkerens reelle fremdrift (#1538).
 *
 * Uten dette hjemmet lekker regelen: makkeren i et greensome har null egne
 * rader, så Hjem-kortet leste `filled.size = 0` og sendte hele laget tilbake
 * til hull 1 uansett hvor langt de var kommet.
 *
 * Eksplisitt sammensetning (ikke egen switch), etter mønsteret fra
 * `supportsHoleSegment`: scramble-familien (texas + ambrose + florida — alle
 * tre kollapser, ikke bare texas) PLUSS alternate-shot-matchplay-familien
 * (foursomes/greensome/chapman/gruesome) PLUSS patsome fra hull 7.
 *
 * `holeNumber` er kun nødvendig for patsome, som bytter form midtveis: hull
 * 1–6 er 4BBB (hver spiller sin egen ball og sin egen rad), hull 7–18 er
 * foursomes (delt lag-ball). Utelatt hull-nummer betyr «ikke kollapset» for
 * patsome — 4BBB-halvdelen er det trygge defaultet, siden en feilaktig
 * kollaps ville pekt på feil rad.
 *
 * NB: IKKE `formatPlayStyle(mode) === 'team'` — den er for bred og tar med
 * best_ball, fourball og shamble, der hver spiller fører sin egen ball.
 */
export function modeCollapsesToTeamCard(
  mode: CardMode,
  holeNumber?: number,
): boolean {
  if (typeof mode === 'object') {
    return holeNumber !== undefined && teamBallOnHole(mode, holeNumber) !== null;
  }
  return (
    isScrambleFamily(mode) ||
    isAlternateShotMatchplay(mode) ||
    (mode === 'patsome' && (holeNumber ?? 0) >= 7)
  );
}

/** The formats a built cup round (#3174) can play with one ball per team. */
export type TeamBallFormat = 'greensome_matchplay' | 'foursomes_matchplay';

/** Holes of a round card where each team plays one ball, and how. */
export type TeamBallStretch = HoleRange & { readonly format: TeamBallFormat };

/**
 * What decides who owns the row on a hole: the game mode, and on a round card
 * (#3174) with team ball the stretches too. Everything that asks
 * {@link modeCollapsesToTeamCard} takes this, and {@link cardModeOf} makes it
 * from a game row. A bare `GameMode` is right only where the game can not be a
 * round card: there the stretches are lost and every hole reads as own ball.
 */
export type CardMode =
  | GameMode
  | { readonly mode: 'solo_strokeplay'; readonly teamBall: readonly TeamBallStretch[] };

function readTeamBallStretch(raw: unknown): TeamBallStretch[] {
  if (typeof raw !== 'object' || raw === null) return [];
  const { from, to, format } = raw as { from?: unknown; to?: unknown; format?: unknown };
  if (typeof from !== 'number' || typeof to !== 'number') return [];
  if (format !== 'greensome_matchplay' && format !== 'foursomes_matchplay') return [];
  return [{ from, to, format }];
}

/**
 * The {@link CardMode} of a game row. `modeConfig` is the raw column, so the
 * app can ask from its stored bundle. `team_ball` is set on round cards only, but
 * it outlives `is_round_card`: deleting the cup clears the flag (0274) and leaves
 * the stretches, so an object here does not prove the game is a card today. Every
 * other game comes back as its bare mode.
 */
export function cardModeOf(mode: GameMode, modeConfig: unknown): CardMode {
  if (mode !== 'solo_strokeplay' || typeof modeConfig !== 'object' || modeConfig === null) return mode;
  const raw = (modeConfig as { team_ball?: unknown }).team_ball;
  const teamBall = Array.isArray(raw) ? raw.flatMap(readTeamBallStretch) : [];
  return teamBall.length > 0 ? { mode, teamBall } : mode;
}

/**
 * Whose rows a game READS. A match on a round card (#3174) has no strokes of its
 * own: it reads the card's, and a match that shares the ball reads the stretch
 * where the card does too. So it follows the card's rule for who owned the row
 * before (`formerTeamRowOwnerIds`). Every other game reads its own rows.
 *
 * `derived`: the game has a `source_game_id`. Only a round card has matches in
 * these two formats; the older split cup day has singles on a best ball.
 */
export function rowModeOf(mode: CardMode, derived: boolean): CardMode {
  if (!derived) return mode;
  if (mode !== 'greensome_matchplay' && mode !== 'foursomes_matchplay') return mode;
  return { mode: 'solo_strokeplay', teamBall: [{ from: 1, to: 18, format: mode }] };
}

/** How the teams share a ball on this hole of a round card, or `null`. Other games answer `null`. */
export function teamBallOnHole(mode: CardMode, holeNumber: number): TeamBallFormat | null {
  if (typeof mode !== 'object') return null;
  return mode.teamBall.find((s) => holeNumber >= s.from && holeNumber <= s.to)?.format ?? null;
}

/**
 * Does the team share a row on any hole? The question a query or a cascade
 * asks once per game. Patsome is the only mode that changes on the way, and its
 * shared part runs to 18, so hole 18 answers for every bare mode. A round card
 * can share holes 1-9 and end on own ball.
 */
export function sharesBallOnSomeHole(mode: CardMode): boolean {
  return typeof mode === 'object' ? mode.teamBall.length > 0 : modeCollapsesToTeamCard(mode, 18);
}

/**
 * True for individuelle formater uten lag-/flight-gruppering — spilleren er en
 * flat deltaker, ikke del av et lag eller en side. Single source of truth for
 * når UI skal skjule «Lag»/«Flight»-rader, vise hele deltaker-lista i stedet
 * for en flight-roster, og droppe lag-grid/lag-kolonner.
 *
 * Dekker pott-/individuell-formatene (solo slagspill, Wolf, Nassau, Skins,
 * Bingo Bango Bongo, Nines, Round Robin, Acey Deucey) pluss stableford-familien
 * på `team_size === 1`. Wolf/Round Robin har `team_number` som rotasjons-slot,
 * og minicupen som plass i oppsettet (ikke et lag), så de regnes også som solo
 * her.
 *
 * IKKE solo: best ball, scramble-familien, shamble, patsome (delt lag-ball),
 * matchplay-familien (sider/flight, 1v1 eller 2v2), og par-stableford
 * (`team_size === 2`).
 *
 * Erstatter tidligere `isStablefordFamily`-proxy på display-call-sites som
 * feilaktig viste tomme «Lag —/Flight —»-rader for pott-formatene. Eksplisitt
 * switch med `never`-uttømming: en ny GameMode MÅ klassifiseres her.
 */
export function isSoloFormat(mode: GameMode, teamSize: number): boolean {
  switch (mode) {
    case 'solo_strokeplay':
    case 'wolf':
    case 'nassau':
    case 'skins':
    case 'bingo_bango_bongo':
    case 'nines':
    case 'round_robin':
    case 'acey_deucey':
    case 'mini_cup':
    case 'mixed_round':
      return true;
    case 'stableford':
    case 'modified_stableford':
      return teamSize === 1;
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
      return false;
    default: {
      // `never` keeps a new GameMode a compile error. At runtime an unknown
      // mode (older app binary, seed before deploy) still lands here, and
      // returning the mode string would be truthy: fail closed (#1887).
      const _exhaustive: never = mode;
      return false;
    }
  }
}

/**
 * Spillestil for format-kortene (#478) — hvordan deltakerne er organisert,
 * vist som et lite merke i veiviseren og på /spillformater så man ser med en
 * gang hva slags spill formatet er:
 *
 *  - `solo`       — du spiller alene / øver (solo slagspill).
 *  - `individual` — flere spillere konkurrerer hver for seg, ingen lag
 *                   (pott-format som Wolf/Skins/Nassau + 1-mot-1 matchplay).
 *  - `team`       — dere er gruppert på lag eller sider (best ball, scramble-
 *                   familien, foursomes/fourball, shamble, patsome).
 *  - `flexible`   — kan spilles enten solo eller som lag (stableford-familien:
 *                   solo eller 4BBB).
 *
 * Eksplisitt switch med `never`-uttømming: en ny GameMode MÅ klassifiseres her.
 */
export type PlayStyle = 'solo' | 'individual' | 'team' | 'flexible';

export function formatPlayStyle(mode: GameMode): PlayStyle | 'unknown' {
  switch (mode) {
    case 'solo_strokeplay':
      return 'solo';
    case 'stableford':
    case 'modified_stableford':
      return 'flexible';
    case 'singles_matchplay':
    case 'wolf':
    case 'nassau':
    case 'skins':
    case 'bingo_bango_bongo':
    case 'nines':
    case 'round_robin':
    case 'acey_deucey':
    case 'mini_cup':
    case 'mixed_round':
      return 'individual';
    case 'best_ball':
    case 'texas_scramble':
    case 'ambrose':
    case 'florida_scramble':
    case 'fourball_matchplay':
    case 'foursomes_matchplay':
    case 'greensome_matchplay':
    case 'chapman_matchplay':
    case 'gruesome_matchplay':
    case 'shamble':
    case 'patsome':
      return 'team';
    default: {
      // `never` keeps a new GameMode a compile error. At runtime an unknown
      // mode (older app binary, seed before deploy) still lands here, and the
      // mode string is not a valid PlayStyle: return an explicit 'unknown'
      // that the return type names, so callers must handle it (#2034).
      const _exhaustive: never = mode;
      return 'unknown';
    }
  }
}

/**
 * Norske merke-labels per spillestil (#478). Single source of truth.
 *
 * #498: «Hver for seg» ble slått sammen til «Solo» — for spilleren er pott-/
 * 1-mot-1-format like mye «du spiller for deg selv» som rent solo-spill, og to
 * nesten-synonyme labels skapte bare støy. `flexible`-labelen er ikke lenger
 * en synlig chip (veiviseren viser «Solo» + «Lag» side om side), men beholdes
 * her for å holde Record-et uttømmende.
 */
export const PLAY_STYLE_LABELS: Record<PlayStyle, string> = {
  solo: 'Solo',
  individual: 'Solo',
  team: 'Lag',
  flexible: 'Solo eller lag',
};

/**
 * WD / «trekk spiller» (#386): hvilke format støtter at en spiller trekkes ut
 * av rangeringen (scorene teller ikke). Kun individuell-ball-totalformat der
 * eksklusjon faktisk endrer resultatet: best ball, stableford-familien, solo
 * slagspill.
 *
 * Byttelag (#3209) er også med, men der står poengene spilleren vant. Hen får
 * ingen plass, og oppsettet sier om de andre spiller videre om poengene.
 *
 * Out-of-scope (faller tilbake på «ikke levert» — scorene teller, som i dag):
 *  - scramble/shamble/patsome: delt lag-kort → WD har ingen scoring-effekt.
 *    Frafall tilbys ikke her, men en kontosletting midt i runden trekker
 *    spilleren likevel (0174). I én-ball-formatene blir den trukne da stående
 *    på laget i regnestykket, og hullene laget alt har ført, følger laget
 *    (`foldTeamRows`, #2067).
 *  - matchplay-familien og minicupen: et frafall er en walkover, egen semantikk
 *  - pott-format (wolf/nassau/skins/nines/bbb/acey-deucey/round-robin):
 *    carryover/hode-mot-hode-oppgjør, egen semantikk
 *
 * Eksplisitt switch med `never`-uttømming: en ny GameMode MÅ klassifiseres her.
 */
export function supportsWithdrawal(mode: CardMode): boolean {
  // #3174: a round card with team ball is a shared card on those holes.
  if (typeof mode === 'object') return false;
  switch (mode) {
    case 'best_ball':
    case 'stableford':
    case 'modified_stableford':
    case 'solo_strokeplay':
    case 'mixed_round':
      return true;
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
    case 'wolf':
    case 'nassau':
    case 'skins':
    case 'bingo_bango_bongo':
    case 'nines':
    case 'round_robin':
    case 'acey_deucey':
    case 'mini_cup':
      return false;
    default: {
      // `never` keeps a new GameMode a compile error. At runtime an unknown
      // mode (older app binary, seed before deploy) still lands here, and
      // returning the mode string would be truthy: fail closed (#1887).
      const _exhaustive: never = mode;
      return false;
    }
  }
}

/**
 * Putt-registrering: om hullsidene (nett og app) viser per-hull putts-feltet.
 *
 * Eieren valgte «Skjul» 2026-12-01 (#3042 funn 1): putter kunne ikke føres i
 * sollys, og ingen format fanger putter nå. Tallene i `scores.putts` og
 * serverkontrakten (`upsert_score_if_newer` med `p_putts`) står urørt, så
 * eldre appbygg virker som før. Å slå på igjen er å flytte format tilbake til
 * `return true`.
 *
 * Før det (#939, eier-valg 2026-06-29) fanget `solo_strokeplay`, `stableford`
 * og `modified_stableford` putter.
 *
 * Eksplisitt switch med `never`-uttømming: en ny GameMode MÅ klassifiseres her.
 */
export function formatCapturesPutts(mode: GameMode): boolean {
  switch (mode) {
    case 'solo_strokeplay':
    case 'stableford':
    case 'modified_stableford':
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
    case 'wolf':
    case 'nassau':
    case 'skins':
    case 'bingo_bango_bongo':
    case 'nines':
    case 'round_robin':
    case 'acey_deucey':
    case 'mini_cup':
    case 'mixed_round':
      return false;
    default: {
      // `never` keeps a new GameMode a compile error. At runtime an unknown
      // mode (older app binary, seed before deploy) still lands here, and
      // returning the mode string would be truthy: fail closed (#1887).
      const _exhaustive: never = mode;
      return false;
    }
  }
}

/**
 * #2940: `'rulebook'` counts a tie back by Committee Procedures 5A(6)(d):
 * after hole 18 on holes 4-9, 7-9 and 9 (F4), and in solo strokeplay with
 * one-half, one-third, one-sixth and one-eighteenth of the handicap instead of
 * net hole by hole (F5). Stamped on NEW games at creation
 * (`stampNewGameModeConfig`), never added to an existing game. Absent = the
 * five steps and net hole by hole (`rankTeams`). Asked via
 * `countsBackByRulebook`.
 */
export type CountbackStamp = 'rulebook';

/**
 * Mode-spesifikk config som lagres i `games.mode_config` (JSONB).
 * Diskrimineres på `kind` slik at konsumenter narrower trygt.
 *
 * Stableford-grenen har to varianter:
 *  - `team_size: 1` = solo (en spiller = en deltager, ranking på spiller-poeng)
 *  - `team_size: 2` = par-stableford / 4BBB (to spillere per lag, lag-hull-poeng
 *    = MAX av partnernes individuelle poeng, ranking på lag-poeng)
 *
 * Modified stableford (issue #281) speiler stableford-shapen, men `points_table:
 * 'modified'` velger pro-tabellen (dobbeltbogey+ = −3, bogey = −1, par = 0,
 * birdie = +2, eagle = +5, albatross+ = +8). Samme solo/par-varianter, samme
 * handicap-bruk. Returnerer `kind: 'stableford'` fra scoring-laget slik at
 * leaderboard-/podium-visningen gjenbrukes uendret.
 *
 * Singles matchplay (epic #45):
 *  - `team_size: 1` = én spiller per side (ingen aggregering)
 *  - `teams_count: 2` = nøyaktig to sider, alltid 1v1
 *
 * Solo strokeplay (epic #46):
 *  - `team_size: 1` = solo, hver spiller er sin egen «row»
 *  - Klassisk slagspill: lavest sum av netto-slag (gross − HCP-strokes) vinner
 *
 * Texas scramble (issue #44):
 *  - `team_size: 2 | 3 | 4` = antall spillere per lag (3-mannslag kom i #2009)
 *  - `teams_count` = antall lag i spillet (fri, 1+)
 *  - `team_handicap_pct` = prosent av summert lag-HCP som blir effektivt
 *    lag-handicap (startverdien: 25 for 2-mannslag, 15 for 3-mannslag,
 *    10 for 4-mannslag).
 *    0-100 — admin kan justere som i best ball. 0 = gross, 100 = full sum.
 *  - Texas lagrer ÉN score per lag per hull (ikke per spiller). I scoring-
 *    laget representeres dette ved at lag-kapteinen (først-i-rekkefølge per
 *    lag) eier scores-radene; andre lag-medlemmer har null på sine egne rader.
 */
export type GameModeConfig =
  /** Minicup: shape, limits and default live in `lib/games/miniCup.ts` (#3199). */
  | MiniCupConfig
  /** Byttelag: the setup lives in `lib/games/mixedRound.ts` (#3209). */
  | MixedRoundConfig
  | {
      kind: 'best_ball';
      team_size: 2;
      teams_count: number;
      /**
       * #2625: `'net_to_par'` ranks the teams on strokes against par over the
       * holes each team has played. Stamped on NEW games at creation
       * (`stampNewGameModeConfig`), never added to an existing game. Absent =
       * the original rule: the sum of played holes (`rankTeams`).
       */
      ranking?: 'net_to_par';
      /** #2940: see `CountbackStamp`. */
      countback?: CountbackStamp;
    }
  /*
   * #2738: `ranking: 'net_to_par'` on the stableford configs is a leftover.
   * #2625 stamped it on new points games from 21.10 to 31.10.2026; the points
   * formats rank on points only, so the engine ignores it (`ranksByNetToPar`
   * says no for them) and nothing stamps it any more. Kept in the type because
   * those games' rows still carry it.
   */
  // #2940: `countback: 'rulebook'` — see `CountbackStamp`.
  | { kind: 'stableford'; team_size: 1; points_table: 'standard'; ranking?: 'net_to_par'; countback?: CountbackStamp }
  | { kind: 'stableford'; team_size: 2; points_table: 'standard'; ranking?: 'net_to_par'; countback?: CountbackStamp }
  | { kind: 'modified_stableford'; team_size: 1; points_table: 'modified'; ranking?: 'net_to_par'; countback?: CountbackStamp }
  | { kind: 'modified_stableford'; team_size: 2; points_table: 'modified'; ranking?: 'net_to_par'; countback?: CountbackStamp }
  | {
      kind: 'singles_matchplay';
      team_size: 1;
      teams_count: 2;
      /**
       * Owner-ordered audit 2026-11-20: `'difference'` gives the higher
       * handicap the difference between the two, spread over SI, and the
       * lower handicap no strokes (`singlesStrokeHandicap`). Stamped on NEW
       * games at creation (`stampNewGameModeConfig`, and the cup's singles),
       * never added to an existing game. Absent = the original rule: each
       * side gets strokes off its own full handicap, so a finished match is
       * never recalculated.
       */
      match_strokes?: 'difference';
      /**
       * #2941 (F17): `'difference'` gives the player on the higher par extra
       * strokes equal to the difference in par over the holes in scope, after the
       * allowance, and the lowest then plays off zero (NGF 6.2b(i) s. 56, vedlegg C
       * s. 76; `parDifferenceStrokes` and `withParDifference`). Stamped on NEW
       * matches only (`stampNewMatchConfig`); absent = no extra strokes, so a
       * match created before is never recalculated.
       */
      par_strokes?: 'difference';
    }
  | {
      kind: 'solo_strokeplay';
      team_size: 1;
      /**
       * #2253: `'net_to_par'` ranks on net strokes against each player's own
       * par over the holes they have played («thru»). Stamped on NEW games at
       * creation (`stampNewGameModeConfig`), never added to an existing game,
       * so a game keeps the rule it was created with. Absent = the original
       * rule: net sum, unplayed holes padded (`soloStrokeplay.ts`).
       */
      ranking?: 'net_to_par';
      /** #2940: see `CountbackStamp`. */
      countback?: CountbackStamp;
      /**
       * #3174: only on a built cup round's scorecard (`games.is_round_card`).
       * On these holes each team keeps one score, on its captain's row; on the
       * others each player keeps their own. Read it with `cardModeOf`. Absent =
       * own ball on every hole.
       */
      team_ball?: TeamBallStretch[];
    }
  | {
      kind: 'texas_scramble';
      team_size: 2 | 3 | 4;
      teams_count: number;
      team_handicap_pct: number;
      /**
       * #3002 (F23): `'ngf_weighted'` weighs each player by NGF vedlegg C
       * s. 75 (`scrambleTeamHandicapFor`); `'sum_pct'` takes
       * `team_handicap_pct` of the sum. Written by the create and edit forms,
       * never stamped. Absent = `'sum_pct'`: every game created before #3002,
       * and by an app build from before it, keeps its numbers.
       */
      team_handicap_rule?: 'ngf_weighted' | 'sum_pct';
      /**
       * #2580 «Hvem sitt utslag»: minimum tee shots per player over the round
       * (`lib/games/teeShots.ts`). Absent = off, every older game unchanged.
       * Never read by the scoring.
       */
      min_tee_shots?: 3 | 4 | 5 | 6;
      /**
       * #2625: `'net_to_par'` ranks the teams on strokes against par over the
       * holes each team has played. Stamped on NEW games at creation
       * (`stampNewGameModeConfig`), never added to an existing game. Absent =
       * the original rule: the sum of played holes (`rankTeams`).
       */
      ranking?: 'net_to_par';
      /** #2940: see `CountbackStamp`. */
      countback?: CountbackStamp;
    }
  | {
      /**
       * Ambrose (issue #284) — net scramble, mekanisk identisk med Texas
       * scramble (én ball per lag, kaptein eier scores-radene, lavest lag-netto
       * vinner). Eneste forskjell er default-lag-handicapet: standard Ambrose-
       * formel `combinedCH ÷ (2 × team_size)` (2-mann 25 %, 4-mann 12,5 %) i
       * stedet for Texas' startverdi (2-mann 25 %, 4-mann 10 %).
       *
       * `team_handicap_pct` er justerbar (0–100) som i Texas — Ambrose-reglene
       * er en klubb-konvensjon, ikke strengt regelbundet. Kan være fraksjonell
       * (4-mann-default = 12,5). Scoring-laget (`ambrose.ts`) gjenbruker Texas-
       * motoren og returnerer `kind: 'texas_scramble'` slik at all leaderboard-/
       * podium-/mail-visning rendres uendret.
       */
      kind: 'ambrose';
      team_size: 2 | 3 | 4;
      teams_count: number;
      team_handicap_pct: number;
      /**
       * #3002 (F23): `'ngf_weighted'` weighs each player by NGF vedlegg C
       * s. 75 (`scrambleTeamHandicapFor`); `'sum_pct'` takes
       * `team_handicap_pct` of the sum. Written by the create and edit forms,
       * never stamped. Absent = `'sum_pct'`: every game created before #3002,
       * and by an app build from before it, keeps its numbers.
       */
      team_handicap_rule?: 'ngf_weighted' | 'sum_pct';
      /**
       * #2580 «Hvem sitt utslag»: minimum tee shots per player over the round
       * (`lib/games/teeShots.ts`). Absent = off, every older game unchanged.
       * Never read by the scoring.
       */
      min_tee_shots?: 3 | 4 | 5 | 6;
      /**
       * #2625: `'net_to_par'` ranks the teams on strokes against par over the
       * holes each team has played. Stamped on NEW games at creation
       * (`stampNewGameModeConfig`), never added to an existing game. Absent =
       * the original rule: the sum of played holes (`rankTeams`).
       */
      ranking?: 'net_to_par';
      /** #2940: see `CountbackStamp`. */
      countback?: CountbackStamp;
    }
  | {
      /**
       * Florida Scramble (issue #283) — Texas-variant med step-aside-regel.
       * Mekanisk identisk med Texas scramble (én ball per lag, kaptein eier
       * scores-radene, lavest lag-netto vinner). Eneste forskjeller:
       *  1. Lagstørrelser: 3 eller 4 (ikke 2 som Texas/Ambrose).
       *  2. Default-lag-handicap: fast startverdi (3-mann 15 %, 4-mann 10 %).
       *  3. Step-aside-regel (honor-system, kun UI-påminnelse, ingen tracking).
       *
       * `team_handicap_pct` er justerbar (0–100) som i Texas/Ambrose.
       * Scoring-laget (`floridaScramble.ts`) gjenbruker Texas-motoren og
       * returnerer `kind: 'texas_scramble'` slik at all leaderboard-/podium-/
       * mail-visning rendres uendret. #283.
       */
      kind: 'florida_scramble';
      team_size: 3 | 4;
      teams_count: number;
      team_handicap_pct: number;
      /**
       * #3002 (F23): `'ngf_weighted'` weighs each player by NGF vedlegg C
       * s. 75 (`scrambleTeamHandicapFor`); `'sum_pct'` takes
       * `team_handicap_pct` of the sum. Written by the create and edit forms,
       * never stamped. Absent = `'sum_pct'`: every game created before #3002,
       * and by an app build from before it, keeps its numbers.
       */
      team_handicap_rule?: 'ngf_weighted' | 'sum_pct';
      /**
       * #2580 «Hvem sitt utslag»: minimum tee shots per player over the round
       * (`lib/games/teeShots.ts`). Absent = off, every older game unchanged.
       * Never read by the scoring.
       */
      min_tee_shots?: 3 | 4 | 5 | 6;
      /**
       * #2625: `'net_to_par'` ranks the teams on strokes against par over the
       * holes each team has played. Stamped on NEW games at creation
       * (`stampNewGameModeConfig`), never added to an existing game. Absent =
       * the original rule: the sum of played holes (`rankTeams`).
       */
      ranking?: 'net_to_par';
      /** #2940: see `CountbackStamp`. */
      countback?: CountbackStamp;
    }
  | {
      kind: 'fourball_matchplay';
      team_size: 2;
      teams_count: 2;
      /**
       * HCP-allowance for fourball matchplay (0..100). NGF-default = 90 %
       * (vedlegg C s. 75; #2997). `compute()` tar andelen per spiller via
       * `matchDifferenceStrokes` før SI-allokering. 0 = brutto (gross-only matchplay),
       * 100 = full handicap. Validatoren i `lib/games/gamePayload.ts` håndhever
       * range; scoring-laget faller defensivt tilbake til 100 hvis feltet
       * mangler i draft-state.
       */
      allowance_pct: number;
      /**
       * #1814: arrangørens «makkeren spiller alene»-valg på en cup-fourball der
       * én spiller har trukket seg. Fravær/false = kampen avgjøres etter
       * 30-minutters-regelen; `true` = siden spiller videre med én ball mot to.
       *
       * Skrives kun av cup-trekk-flyten (`lib/cup/withdrawalActions.ts`) — aldri
       * av edit-skjemaet, som derfor bærer nøkkelen over uendret via
       * `PRESERVED_MODE_CONFIG_KEYS`.
       */
      withdrawal_play_on?: boolean;
      /**
       * #2997 (F15): `'difference'` gives the lowest of the four 0 strokes and
       * the others `allowance_pct` of the difference to the lowest (NGF
       * vedlegg C s. 76, s. 8; `matchDifferenceStrokes`). Stamped on NEW games
       * at creation (`stampNewGameModeConfig`, and the cup's four-ball), never
       * added to an existing game. Absent = the original rule: each player
       * gets `allowance_pct` of their own handicap.
       */
      match_strokes?: 'difference';
      /**
       * #2941 (F17): `'difference'` gives the player on the higher par extra
       * strokes equal to the difference in par over the holes in scope, after the
       * allowance, and the lowest then plays off zero (NGF 6.2b(i) s. 56, vedlegg C
       * s. 76; `parDifferenceStrokes` and `withParDifference`). Stamped on NEW
       * matches only (`stampNewMatchConfig`); absent = no extra strokes, so a
       * match created before is never recalculated.
       */
      par_strokes?: 'difference';
    }
  | {
      kind: 'foursomes_matchplay';
      team_size: 2;
      teams_count: 2;
      /**
       * HCP-allowance for foursomes matchplay (0..100). WHS-default = 50 %.
       * Diff-basert formel: `highSideExtraHCP = round(|side1CombinedCH -
       * side2CombinedCH| × allowance_pct / 100)`. Lavlaget får 0 strokes;
       * høylaget får `highSideExtraHCP` strokes allokert via SI. 0 = brutto
       * (gross-only matchplay), 100 = full HCP-differanse. Validatoren i
       * `lib/games/gamePayload.ts` håndhever range; scoring-laget faller
       * defensivt tilbake til 100 hvis feltet mangler i draft-state.
       */
      allowance_pct: number;
      /**
       * #2941 (F17): `'difference'` gives the player on the higher par extra
       * strokes equal to the difference in par over the holes in scope, after the
       * allowance, and the lowest then plays off zero (NGF 6.2b(i) s. 56, vedlegg C
       * s. 76; `parDifferenceStrokes` and `withParDifference`). Stamped on NEW
       * matches only (`stampNewMatchConfig`); absent = no extra strokes, so a
       * match created before is never recalculated.
       */
      par_strokes?: 'difference';
    }
  | {
      /**
       * Greensome matchplay (issue #289) — 2v2 velg-beste-tee + alternate.
       * Begge slår ut, paret velger beste utslag, spiller alternate derfra.
       * Scoring-laget returnerer `kind: 'foursomes_matchplay'` (gjenbruker
       * FoursomesMatchplayResult + all visning). Config-kind er 'greensome_matchplay'
       * for validator/form-routing.
       *
       * Lag-handicap: 0,6×laveste + 0,4×høyeste (WHS-greensome-blanding).
       * Allowance: WHS-default 100 % (full differanse — ett blandet enkelt-tall
       * per side sammenliknes som individuelle spillere). Justerbar 0..100.
       *
       * `team_strokes_override` (#1441, D10 — splittet cup-dag): valgfritt
       * `{team1, team2}`-par som ERSTATTER `greensomeTeamHandicap(ch1, ch2)`
       * for hver side når feltet er satt. Løsning på at arrangørformelen
       * (40 % av høyeste spillers spillehandicap) ikke lar seg uttrykke via
       * allowance-% på 60/40-formelen. Kun det 60/40-beregnede lag-CH-steget
       * byttes ut — resten av rørledningen (diff × allowance_pct/100 →
       * high-side får differansen via SI, lavsiden 0) kjører uendret på
       * override-tallene som om de var beregnet lag-CH. `team1`/`team2` matcher
       * `game_players.team_number` (→ `sideNumber` 1/2, som ellers i familien).
       * Fravær av feltet = dagens 60/40+allowance-oppførsel, bit for bit.
       */
      kind: 'greensome_matchplay';
      team_size: 2;
      teams_count: 2;
      allowance_pct: number;
      team_strokes_override?: { team1: number; team2: number };
      /**
       * `team_strokes_override_auto` (#1628): forslaget cup-genereringen selv
       * regnet ut (`greensomeTeamHandicap` på spillernes spillehandicap i
       * genereringsøyeblikket), lagret ved siden av overstyringen. Motoren
       * leser det ALDRI — det er utelukkende et spor som gjør «har arrangøren
       * rørt feltet?» avgjørbart for en `scheduled` kamp, der det ennå ikke
       * finnes frosne banehandicap å utlede svaret fra.
       *
       * Ved runde-start re-deriverer `startScheduledGame` en side der
       * `team_strokes_override` fortsatt er bit-for-bit lik dette tallet — da
       * er forslaget urørt, og et handicap rettet mellom generering og start
       * skal slå gjennom. Er tallene ulike, er verdien arrangørens egen og
       * står. Fravær av feltet (kamper generert før #1628) = ingen
       * re-derivering, bit for bit som før.
       */
      team_strokes_override_auto?: { team1: number; team2: number };
      /**
       * #2941 (F17): `'difference'` gives the player on the higher par extra
       * strokes equal to the difference in par over the holes in scope, after the
       * allowance, and the lowest then plays off zero (NGF 6.2b(i) s. 56, vedlegg C
       * s. 76; `parDifferenceStrokes` and `withParDifference`). Stamped on NEW
       * matches only (`stampNewMatchConfig`); absent = no extra strokes, so a
       * match created before is never recalculated.
       */
      par_strokes?: 'difference';
    }
  | {
      kind: 'chapman_matchplay';
      team_size: 2;
      teams_count: 2;
      /**
       * HCP-allowance for Chapman matchplay (0..100). Default = 100. Identisk
       * lag-handicap-formel som greensome (60/40-blanding på side-nivå:
       * side-HCP = round(0.6×lav + 0.4×høy)) — Chapman og Greensome skiller
       * seg kun i on-course-mekanikk (Chapman bytter ball først). Høylaget får
       * `round(|side1Hcp − side2Hcp| × allowance_pct / 100)` strokes via SI;
       * lavlaget får 0. 0 = brutto, 100 = full differanse. Validatoren
       * håndhever range; scoring-laget faller defensivt tilbake til 100.
       */
      allowance_pct: number;
      /**
       * #2941 (F17): `'difference'` gives the player on the higher par extra
       * strokes equal to the difference in par over the holes in scope, after the
       * allowance, and the lowest then plays off zero (NGF 6.2b(i) s. 56, vedlegg C
       * s. 76; `parDifferenceStrokes` and `withParDifference`). Stamped on NEW
       * matches only (`stampNewMatchConfig`); absent = no extra strokes, so a
       * match created before is never recalculated.
       */
      par_strokes?: 'difference';
    }
  | {
      /**
       * Gruesome matchplay (issue #291) — 2v2 motstander-velger-tee + alternate.
       * Begge slår ut, motstanderlaget velger hvilken tee-ball paret MÅ spille
       * (typisk den dårligste), deretter alternate shot som foursomes.
       * Scoring-laget returnerer `kind: 'foursomes_matchplay'` (gjenbruker
       * FoursomesMatchplayResult + all visning). Config-kind er 'gruesome_matchplay'
       * for validator/form-routing.
       *
       * Lag-handicap: sum av begge partneres CH (WHS-standard for foursomes —
       * motstanderens tee-valg endrer IKKE handicapet). Allowance: WHS-default
       * 50 % (identisk med foursomes). Justerbar 0..100.
       */
      kind: 'gruesome_matchplay';
      team_size: 2;
      teams_count: 2;
      allowance_pct: number;
      /**
       * #2941 (F17): `'difference'` gives the player on the higher par extra
       * strokes equal to the difference in par over the holes in scope, after the
       * allowance, and the lowest then plays off zero (NGF 6.2b(i) s. 56, vedlegg C
       * s. 76; `parDifferenceStrokes` and `withParDifference`). Stamped on NEW
       * matches only (`stampNewMatchConfig`); absent = no extra strokes, so a
       * match created before is never recalculated.
       */
      par_strokes?: 'difference';
    }
  | {
      kind: 'wolf';
      team_size: 1;
      /** #465: antall spillere (3-5), = antall rotation-slots. */
      teams_count: number;
      /**
       * Brutto vs netto for Wolf. 'net' = hver spillers per-hull-score er
       * gross − strokesForHole(courseHandicap, strokeIndex). 'gross' =
       * ren gross-score (HCP ignoreres).
       *
       * Admin velger ved opprett. Default 'net' speiler Tørny's resten-av-
       * appen-ethos. `games.hcp_allowance_pct` brukes IKKE for Wolf — vi
       * bruker enten full HCP eller ingen.
       */
      wolf_scoring: 'gross' | 'net';
      /** #937: valgfri kr-verdi per enhet for pengeoppgjør. Udefinert/0 = av. */
      kr_per_unit?: number;
      /**
       * #2314: `'catch_up'` gives the last holes (16–18 with three or five
       * players, 17–18 with four) to the player in last place only when they
       * trail the leader by at least n points; otherwise the rotation goes on
       * (`wolfForHole` in `wolfTurn.ts`). Stamped on NEW games at creation
       * (`stampNewGameModeConfig`), never added to an existing game. Absent =
       * the original rule: the last holes go to whoever is last, at any gap.
       */
      wolf_rotation?: 'catch_up';
    }
  | {
      kind: 'nassau';
      team_size: 1;
      /**
       * Brutto vs netto for Nassau. 'net' = hver spillers per-hull-score er
       * gross − strokesForHole(courseHandicap, strokeIndex). 'gross' = ren
       * gross-score (HCP ignoreres). Speiler Wolf-mønstret.
       */
      nassau_scoring: 'gross' | 'net';
      /** #937: valgfri kr-verdi per enhet for pengeoppgjør. Udefinert/0 = av. */
      kr_per_unit?: number;
      /**
       * #2625: `'net_to_par'` ranks each section on strokes against par over
       * the holes each player has played in it. Stamped on NEW games at
       * creation (`stampNewGameModeConfig`), never added to an existing game.
       * Absent = the original rule: the sum, unplayed holes padded.
       */
      ranking?: 'net_to_par';
      /** #2940: see `CountbackStamp`. */
      countback?: CountbackStamp;
    }
  | {
      kind: 'skins';
      team_size: 1;
      /**
       * Brutto vs netto for Skins. 'net' = hver spillers per-hull-score er
       * gross − strokesForHole(courseHandicap, strokeIndex). 'gross' = ren
       * gross-score (HCP ignoreres). Speiler Wolf/Nassau-mønstret.
       */
      skins_scoring: 'gross' | 'net';
      /** #937: valgfri kr-verdi per enhet for pengeoppgjør. Udefinert/0 = av. */
      kr_per_unit?: number;
    }
  | {
      /**
       * Bingo Bango Bongo: individuelt format, 2–16 spillere (#460), ingen lag. Tre
       * prestasjons-poeng per hull (bingo/bango/bongo). Slag registreres via
       * vanlig scorekort, men teller ikke for BBB-poeng. Speiler
       * `solo_strokeplay`-config (team_size: 1, ingen ekstra felt).
       */
      kind: 'bingo_bango_bongo';
      team_size: 1;
      /** #937: valgfri kr-verdi per enhet for pengeoppgjør. Udefinert/0 = av. */
      kr_per_unit?: number;
    }
  | {
      /**
       * Nines / Split Sixes (issue #278): individuelt 3-spiller-format. Poeng
       * fordeles per hull etter effective-score-rangering. To varianter:
       *  - 'nines': 9 poeng per hull (5–3–1)
       *  - 'split_sixes': 6 poeng per hull (4–2–0)
       * Likt på et hull → poengene for de delte plassene legges sammen og deles
       * likt. Strokeplay-utledet (leser ctx.scores, ingen egen input-tabell).
       * team_size: 1 (ingen lag). Speiler skins-config med en variant-flag i tillegg.
       */
      kind: 'nines';
      team_size: 1;
      nines_variant: 'nines' | 'split_sixes';
      /** 'net' = gross − strokesForHole(CH, SI). 'gross' = rå gross. Speiler skins_scoring. */
      nines_scoring: 'gross' | 'net';
      /** #937: valgfri kr-verdi per enhet for pengeoppgjør. Udefinert/0 = av. */
      kr_per_unit?: number;
    }
  | {
      /**
       * Round Robin: 4-spiller roterende-partner 4BBB-matchplay (issue #280).
       * Runden deles i tre 6-hulls-segmenter; partner-konstellasjonen roterer
       * deterministisk slik at hver spiller spiller med + mot alle andre én gang.
       * Seg1 (h1–6): [slot1,slot2] vs [slot3,slot4].
       * Seg2 (h7–12): [slot1,slot3] vs [slot2,slot4].
       * Seg3 (h13–18): [slot1,slot4] vs [slot2,slot3].
       *
       * Per hull: beste netto per side (bestBallForHole), sammenlign som matchplay
       * (classifyMatchplayHole). Vinnende side: +1 hull-seire til hver spiller.
       * Delt hull: 0 til alle. Rangering: flest hull-seire vinner.
       *
       * `allowance_pct`: NGF 90 % som four-ball (vedlegg C s. 75; #2997). 0 = brutto.
       * Speiler fourball_matchplay-config-shapen for allowance-feltet.
       */
      kind: 'round_robin';
      team_size: 1;
      teams_count: 4;
      allowance_pct: number;
      /**
       * #2997 (F15): as four-ball. `'difference'` gives the lowest of the four
       * 0 strokes and the others `allowance_pct` of the difference to the
       * lowest. Stamped on NEW games only; absent = each player's own share.
       */
      match_strokes?: 'difference';
      /**
       * #2941 (F17): `'difference'` gives the player on the higher par extra
       * strokes equal to the difference in par over the holes in scope, after the
       * allowance, and the lowest then plays off zero (NGF 6.2b(i) s. 56, vedlegg C
       * s. 76; `parDifferenceStrokes` and `withParDifference`). Stamped on NEW
       * matches only (`stampNewMatchConfig`); absent = no extra strokes, so a
       * match created before is never recalculated.
       */
      par_strokes?: 'difference';
    }
  | {
      /**
       * Acey Deucey: individuelt format, EKSAKT 4 spillere, ingen lag. Per
       * hull: lavest unique effective score → +3 (ace), høyest unique → −3
       * (deuce), de to midtre → 0. Delt lavest/høyest → den siden deles ikke
       * ut. Hull uten score for alle 4 → 0 til alle, men ingen frys.
       * Brutto/netto-toggle speiler Wolf/Nassau/Skins-mønstret.
       */
      kind: 'acey_deucey';
      team_size: 1;
      acey_deucey_scoring: 'gross' | 'net';
      /** #937: valgfri kr-verdi per enhet for pengeoppgjør. Udefinert/0 = av. */
      kr_per_unit?: number;
    }
  | {
      /**
       * Shamble / Champagne Scramble (#285): lag-format. Delt drive, så egen
       * ball til hull. Lagets hull-score = sum av de `shamble_count` laveste
       * effective-scorene på hullet. Strokeplay-utledet (egne score-rader, som
       * best ball / nines — ingen captain-rad).
       */
      kind: 'shamble';
      team_size: 3 | 4;
      teams_count: number;
      /** 'shamble' = klassisk best-2-preset; 'champagne' = arrangør valgte antall. */
      shamble_variant: 'shamble' | 'champagne';
      /** Hvor mange laveste score som teller per hull (1/2/3). Klampes til ≤ team_size i validator. Shamble-preset = 2. */
      shamble_count: 1 | 2 | 3;
      /** 'net' = gross − strokesForHole(CH, SI). 'gross' = rå gross. Default 'net'. Speiler skins_scoring. */
      shamble_scoring: 'gross' | 'net';
      /**
       * #2580 «Hvem sitt utslag»: minimum tee shots per player over the round
       * (`lib/games/teeShots.ts`). Absent = off, every older game unchanged.
       * Never read by the scoring.
       */
      min_tee_shots?: 3 | 4 | 5 | 6;
      /**
       * #2625: `'net_to_par'` ranks the teams on strokes against par over the
       * holes each team has played. Stamped on NEW games at creation
       * (`stampNewGameModeConfig`), never added to an existing game. Absent =
       * the original rule: the sum of played holes (`rankTeams`).
       */
      ranking?: 'net_to_par';
      /** #2940: see `CountbackStamp`. */
      countback?: CountbackStamp;
    }
  | {
      kind: 'patsome';
      team_size: 2;
      /** Antall lag (2+). Som texas_scramble. */
      teams_count: number;
      /**
       * 'net' = WHS-allowance per segment (4BBB full CH, greensome 60/40,
       * foursomes 50 % av sum). 'gross' = rå gross-stableford (ingen strokes).
       * Default 'net'. Speiler Wolf/Nassau/Skins/Nines-mønstret.
       */
      patsome_scoring: 'gross' | 'net';
      /**
       * #3002 (F24): the share of each player's course handicap on holes 1–6
       * (four-ball stableford, NGF vedlegg C s. 75: 85 %), a whole 0–100.
       * Written by the create and edit forms, never stamped. Absent = 100:
       * every game created before #3002 keeps the full course handicap.
       */
      fourball_allowance_pct?: number;
      /**
       * #2738: a leftover, ignored like on the stableford configs above.
       * Patsome ranks on points only.
       */
      ranking?: 'net_to_par';
      /** #2940: see `CountbackStamp`. */
      countback?: CountbackStamp;
    };

/**
 * Tee-gender på spiller-nivå. Matcher `game_players.tee_gender`-enum-en
 * (mens/ladies/juniors) som velger hvilken par-variant en spiller spiller
 * fra på et hull med per-kjønn-overstyring. #240.
 */
export type ScoringGender = 'mens' | 'ladies' | 'juniors';

/**
 * Minimal hole-shape som scoring-laget trenger. Holder oss løse fra
 * Supabase `course_holes`-raden — kallsteder mapper sin egen form ned.
 */
export interface ScoringHole {
  number: number;
  /**
   * Felles par-verdi. Brukes som fallback når `parByGender` ikke er satt
   * (eksisterende tester og test-fixtures som ikke trenger per-kjønn-par).
   * Når `parByGender` er satt, leser scoring-laget par per spiller via
   * `parFor(hole, player.teeGender)`. #240.
   */
  par: number;
  /**
   * Valgfri per-kjønn-overstyring fra `course_holes.par_mens/_ladies/_juniors`.
   * Når NULL/undefined: alle kjønn bruker `par`. Når satt: scoring-laget
   * velger riktig variant per spiller (eller per lag-kaptein for Texas
   * scramble der laget spiller felles ball). #240.
   */
  parByGender?: { mens: number; ladies: number; juniors: number };
  /**
   * Stroke index 1..18. Brukes av allocateStrokes/strokesForHole for
   * å bestemme hvilke hull spilleren får slag på.
   */
  strokeIndex: number;
}

export interface ScoringPlayer {
  userId: string;
  /** Null for solo-spill (stableford). */
  teamNumber: number | null;
  /** Null for solo-spill (stableford). */
  flightNumber: number | null;
  courseHandicap: number;
  /**
   * #2997 (F16/F25): the unrounded course handicap the start froze in
   * `game_players.raw_course_handicap`. Null or absent = not frozen (a round
   * started before the column existed): the engines then use `courseHandicap`.
   * Only the formats with their own percentage in `mode_config` read it
   * (`strokeBasis` in `lib/scoring/courseHandicap.ts`).
   */
  rawCourseHandicap?: number | null;
  /**
   * Spillerens tee-gender (fra `game_players.tee_gender`). Brukes til å
   * velge riktig par fra `hole.parByGender`. Default `'mens'` når feltet
   * ikke er satt — bevarer eksisterende test-oppførsel og brukes også som
   * fallback når hole bare har felles `par`. #240.
   */
  teeGender?: ScoringGender;
}

export interface ScoringHoleScore {
  userId: string;
  holeNumber: number;
  gross: number | null;
}

export interface ScoringContext {
  game: {
    id: string;
    game_mode: GameMode;
    mode_config: GameModeConfig;
  };
  players: ScoringPlayer[];
  holes: ScoringHole[];
  scores: ScoringHoleScore[];
  /**
   * Wolf-mode-spesifikk input: per-hull-valget fra `wolf_hole_choices`-tabellen.
   * Kun lest av wolf-modulen — andre moduser ignorerer feltet. Optional så
   * eksisterende ScoringContext-fixtures uten Wolf-data fortsetter å funke.
   */
  wolfChoices?: WolfHoleChoice[];
  /**
   * Bingo Bango Bongo-spesifikk input: per-hull-prestasjonsvalget fra
   * `bingo_bango_bongo_holes`-tabellen. Kun lest av bingoBangoBongo-modulen —
   * andre moduser ignorerer feltet. Optional så eksisterende
   * ScoringContext-fixtures uten BBB-data fortsetter å funke.
   * Speiler `wolfChoices?`-mønstret.
   */
  bingoBangoBongoHoles?: BingoBangoBongoHoleInput[];
  /**
   * Byttelag (#3209): the players who withdrew. They stay in `players`, since the
   * points they won stand. Only read by that engine.
   */
  withdrawnUserIds?: string[];
}

/**
 * Per-spiller-rad i best-ball-resultat. Speilar shape som dagens
 * `bestBall.ts`-eksporter bruker (gross, extraStrokes, net) slik at vi
 * ikke brekker konsumenter ved migrering til mode-router.
 */
export interface BestBallPlayerCell {
  userId: string;
  gross: number | null;
  extraStrokes: number;
  net: number | null;
  isContributor: boolean;
  /**
   * Spillerens par for hullet (`parFor(hole, player.teeGender)`).
   * Per-spiller-par eksponeres slik at UI kan vise individuell par-referanse
   * når blandet-kjønn-lag spiller på hull med per-kjønn-overstyring. #240.
   */
  par: number;
}

export interface BestBallHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  teamNet: number | null;
  contributorIds: string[];
  players: BestBallPlayerCell[];
}

export interface BestBallTeamLine {
  teamNumber: number;
  playerIds: string[];
  holes: BestBallHoleRow[];
  total: number;
  missingHoles: number[];
  /**
   * #2625: Σ (the team's hole score − the team's par) over the holes the team
   * has played; `null` when it has played none. Always computed. It is what
   * the game ranks on when `ranking === 'net_to_par'`; other games rank on
   * the sum and only carry it along.
   */
  toPar: number | null;
  rank: number;
  tiedWith: number[];
  /**
   * #2579: the tie-break step that split this row from the row directly
   * above it (`rankTeams`). Optional so hand-built fixtures stay valid; the
   * modes always set it.
   */
  decidedBy?: TieDecider | null;
}

export interface BestBallResult {
  kind: 'best_ball';
  /**
   * #2625: the rule the teams are ranked on — `'net_to_par'` for a game with
   * `mode_config.ranking === 'net_to_par'`, else `'net_total'`. The surfaces
   * read it from the result and show to par exactly when it says so.
   */
  ranking: 'net_to_par' | 'net_total';
  teams: BestBallTeamLine[];
}

export interface StablefordPlayerLine {
  userId: string;
  totalPoints: number;
  rank: number;
  holesPlayed: number;
  /**
   * Tied-with: andre spilleres userIds som har EKSAKT samme tie-break-cascade
   * (totalPoints + back9 + back6 + back3 + hole18-poeng). Tom for unike rader.
   */
  tiedWith: string[];
  /**
   * #2579: the tie-break step that split this row from the row directly
   * above it (`rankTeams`). Optional so hand-built fixtures stay valid; the
   * modes always set it.
   */
  decidedBy?: TieDecider | null;
}

/**
 * Per-spiller-celle på ett solo-stableford-hull (epic #496, PR 9). `points` er
 * stableford-poeng fra den aktive tabellen (kan være negativ i modified
 * stableford). `gross` er `null` når hullet ikke er spilt — som skiller et
 * spilt 0-poengs-hull (dobbeltbogey, eller par i modified) fra et uspilt hull.
 *
 * `par` = spillerens eget par for hullet (`parFor(hole, player.teeGender)`).
 * Brukes av UI til å vise riktig birdie/bogey-farge for dame-/junior-tee. #734.
 */
export interface StablefordSoloHolePlayerCell {
  userId: string;
  gross: number | null;
  points: number;
  /** Spillerens par for hullet (`parFor(hole, player.teeGender)`). #734. */
  par: number;
}

/**
 * Per-hull-rad for solo stableford (epic #496, PR 9). Mater den format-bevisste
 * «Hull for hull»-flaten (SoloStablefordHolesView) og head-to-head-strippen.
 * `bestUserIds` = spillerne med HØYEST poeng blant de som faktisk spilte hullet
 * (tom hvis ingen; lengde > 1 ved delt). Team-varianten har sin egen
 * `StablefordTeamHoleRow`.
 */
export interface StablefordSoloHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  /**
   * Per-kjønn par-verdier fra kursen. Samme kilde som `ScoringHole.parByGender`.
   * UI bruker dette til å vise riktig par-chip for spillerens eget tee. #734.
   */
  parByGender?: { mens: number; ladies: number; juniors: number };
  perPlayer: StablefordSoloHolePlayerCell[];
  bestUserIds: string[];
}

/**
 * Solo-variant av stableford-resultatet — én rad per spiller.
 * Returnert når `mode_config.team_size === 1`.
 */
export interface StablefordSoloResult {
  kind: 'stableford';
  variant: 'solo';
  players: StablefordPlayerLine[];
  /** Per-hull per-spiller-detalj (alle hull, sortert). Epic #496, PR 9. */
  holes: StablefordSoloHoleRow[];
}

/**
 * Per-spiller per-hull-detalj i par-stableford (4BBB). Speilet best-balls
 * `BestBallPlayerCell` slik at view-laget kan rendre player-rader på
 * konsistent måte. `isContributor` flagger spillere som hadde MAX-poeng
 * på hullet (kan være begge ved tie).
 */
export interface StablefordPlayerCell {
  userId: string;
  gross: number | null;
  /**
   * Netto strokes for hullet (gross minus extra strokes). Null hvis gross
   * er null (hullet ikke spilt). Speiler `BestBallPlayerCell.net`.
   */
  netStrokes: number | null;
  points: number;
  isContributor: boolean;
}

/**
 * Per-hull-rad for et par-stableford-lag. `teamPoints` = MAX av partnernes
 * individuelle stableford-poeng (4BBB-regelen). `contributorIds` = de
 * spillerne som hadde MAX-poeng — kan være begge ved tie.
 */
export interface StablefordTeamHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  teamPoints: number;
  contributorIds: string[];
  players: StablefordPlayerCell[];
}

/**
 * Lag-rad i par-stableford. `totalPoints` = sum av per-hull `teamPoints`.
 * Ranking: høyest poeng vinner med 5-tier tie-break-cascade på lag-poeng-
 * arrays. Speilet `BestBallTeamLine` for konsistent UI-shape.
 */
export interface StablefordTeamLine {
  teamNumber: number;
  playerIds: string[];
  holes: StablefordTeamHoleRow[];
  totalPoints: number;
  rank: number;
  tiedWith: number[];
  /**
   * #2579: the tie-break step that split this row from the row directly
   * above it (`rankTeams`). Optional so hand-built fixtures stay valid; the
   * modes always set it.
   */
  decidedBy?: TieDecider | null;
}

/**
 * Team-variant av stableford-resultatet — én rad per lag (par).
 * Returnert når `mode_config.team_size === 2`.
 */
export interface StablefordTeamResult {
  kind: 'stableford';
  variant: 'team';
  teams: StablefordTeamLine[];
}

/**
 * Discriminert på `variant`: konsumenter narrower trygt på solo vs team.
 * Bevart `kind: 'stableford'` så ytre router-narrowing (på `ModeResult.kind`)
 * fortsatt fungerer for begge variantene.
 */
export type StablefordResult = StablefordSoloResult | StablefordTeamResult;

// -----------------------------------------------------------------------------
// Singles matchplay (epic #45).
//
// Matchplay er fundamentalt ulikt poeng-baserte modi: ingen totaler, men
// hull-for-hull W/L/T. Per hull sammenlignes side 1 sin netto-score mot side
// 2 sin netto-score; laveste netto vinner hullet, lik netto = tied. Match-
// status = (antall hull side 1 vant) − (antall hull side 2 vant). Matchen er
// mat-em (avgjort før 18 hull) når |holesUp| > holesRemaining.
// -----------------------------------------------------------------------------

export type MatchplayHoleResult = 'side1_wins' | 'side2_wins' | 'tied' | 'unplayed';

/**
 * Per-hull-rad i en singles matchplay-match. Inneholder begge siders gross,
 * extra strokes og netto, samt hvem som vant hullet. `unplayed` brukes når
 * minst én side mangler gross — matchplay krever begge sider for å avgjøre
 * et hull, og uplayed-hull bidrar ikke til match-status.
 */
export interface MatchplayHoleRow {
  holeNumber: number;
  /**
   * Bevart for backward-compat. Sett lik `side1Par` slik at konsumenter som
   * tidligere leste én felles par-verdi fortsatt fungerer. UI-laget bør bruke
   * `side1Par`/`side2Par` direkte når blandet-kjønn-match skal vises korrekt.
   */
  par: number;
  /**
   * Per-side par fra `parFor(hole, side.teeGender)`. Når begge sider har
   * samme teeGender (eller hullet ikke har parByGender) er `side1Par === side2Par`.
   * #240.
   */
  side1Par: number;
  side2Par: number;
  strokeIndex: number;
  /** Per-side gross. null = ikke spilt. */
  side1Gross: number | null;
  side2Gross: number | null;
  /** Per-side netto (gross − extra). null = ikke spilt. */
  side1Net: number | null;
  side2Net: number | null;
  /** Extra strokes per side på dette hullet. */
  side1Extra: number;
  side2Extra: number;
  /** Hvem vant hullet. 'unplayed' når én eller begge sider mangler gross. */
  result: MatchplayHoleResult;
}

/**
 * Én av de to sidene i en matchplay-match. `sideNumber` 1 eller 2 matcher
 * `game_players.team_number` for matchplay-spillere (validatoren i
 * gamePayload.ts håndhever denne tilordningen).
 */
export interface MatchplaySide {
  /** 1 eller 2 — matcher game_players.team_number for matchplay-spillere. */
  sideNumber: 1 | 2;
  userId: string;
  courseHandicap: number;
  /**
   * Sidens tee-gender (fra `game_players.tee_gender`). Brukes til å velge
   * riktig par via `parFor(hole, side.teeGender)` på hull med per-kjønn-
   * overstyring. Default `'mens'` når undefined (samme fallback som
   * `ScoringPlayer.teeGender`). #240.
   */
  teeGender?: ScoringGender;
}

/**
 * Resultat-meta for en avgjort match. Returneres som `null` på
 * `SinglesMatchplayResult.result` mens matchen fortsatt er live.
 */
export interface MatchplayMatchResult {
  /** Hvilken side vant. 'tied' = AS etter 18 hull. */
  winner: 'side1' | 'side2' | 'tied';
  /**
   * Holes-up i absoluttverdi ved avgjørelse. 0 for tied.
   */
  marginUp: number;
  /**
   * Hull-nummer der matchen ble mat-em (1..18). 18 for spilt ferdig
   * (X up eller AS).
   */
  decidedAtHole: number;
  /** Holes remaining ved avgjørelse. 0 hvis spilt ferdig. */
  remainingAtDecision: number;
  /**
   * Formatert resultat-streng (golf-standard):
   *  - `'AS'` når tied etter 18
   *  - `'{marginUp}up'` når avgjort etter 18 hull
   *  - `'{marginUp}&{remainingAtDecision}'` når mat-em før 18
   */
  formatted: string;
}

/**
 * Resultat fra `singlesMatchplay.compute()`. Inneholder per-hull-rader,
 * løpende match-status (`holesUp`/`holesPlayed`/`holesRemaining`) og et
 * `result`-objekt som er `null` mens matchen er live og fylles inn når
 * matchen er avgjort (mat-em eller spilt 18 hull).
 */
export interface SinglesMatchplayResult {
  kind: 'singles_matchplay';
  /** Tuple: alltid to sider, sortert side 1 så side 2. */
  sides: [MatchplaySide, MatchplaySide];
  holes: MatchplayHoleRow[];
  /**
   * Antall hull side 1 vant minus antall hull side 2 vant. Bruker spilte hull,
   * ikke uplayed. Positiv = side 1 up, negativ = side 2 up, 0 = AS.
   */
  holesUp: number;
  /** Antall hull der begge sider har gross (= avgjorte hull, inklusiv tied). */
  holesPlayed: number;
  /**
   * Antall hull igjen som kan bidra til match-utfallet. Beregnes som
   * `18 − holesPlayed` slik at "kan matchen fortsatt avgjøres"-spørsmålet
   * baserer seg på FAKTISK spilte hull (begge sider har gross), ikke
   * påbegynte hull.
   */
  holesRemaining: number;
  /**
   * `null` = matchen er ikke avgjort ennå (live, eller AS midt i runden).
   * Et `MatchplayMatchResult`-objekt = matchen er enten mat-em
   * (`decidedAtHole < 18`) eller ferdig spilt 18 hull.
   */
  result: MatchplayMatchResult | null;
}

// -----------------------------------------------------------------------------
// Solo strokeplay (epic #46).
//
// Klassisk slagspill: hver spiller fører eget scorekort, total = sum av netto-
// slag (gross − extra strokes fra HCP-fordelingen). Lavest total vinner. Hull
// uten gross («ikke spilt», pick-up) bidrar IKKE til totalen — vi teller dem
// som ikke spilte, ikke som «0 slag».
//
// Ranking bruker 5-tier tie-break-cascade på per-hull netto-arrays (samme
// `rankTeams`-helper som best-ball, ingen invertering siden lavest skal vinne
// per default). For å unngå at en spiller som har spilt færre hull får et
// urettmessig fortrinn i tie-break-cascaden, padder vi unplayed-hull med et
// stort tall (999) — pragmatisk forenkling for v1, se JSDoc i engine-modulen.
// -----------------------------------------------------------------------------

/**
 * Per-spiller-rad i solo strokeplay-resultatet.
 *
 * `totalNetStrokes` og `totalGrossStrokes` summerer kun spilte hull (gross
 * !== null). En spiller som ikke har slått ennå har `totalNetStrokes: 0` og
 * `holesPlayed: 0` — UI-laget viser typisk em-dash i den situasjonen
 * istedenfor «0» for å gjøre forskjellen på «spilte 0 hull» og «spilte 18
 * hull og fikk 0 over par» tydelig.
 */
export interface SoloStrokeplayPlayerLine {
  userId: string;
  /** Sum av netto-slag for spilte hull. */
  totalNetStrokes: number;
  /** Sum av gross-slag for spilte hull (vises på leaderboard ved siden av netto). */
  totalGrossStrokes: number;
  /** Antall hull spilt (gross !== null). */
  holesPlayed: number;
  /**
   * #2253: Σ (net − the player's own par) over played holes; `null` when no
   * hole is played. Always computed. It is what the game ranks on when
   * `mode_config.ranking === 'net_to_par'`; other games rank on
   * `totalNetStrokes` and only carry it along.
   */
  netToPar: number | null;
  rank: number;
  /**
   * Tied-with: andre spilleres userIds som har EKSAKT samme tie-break-cascade
   * (totalNet + back9 + back6 + back3 + hole18-netto). Tom for unike rader.
   */
  tiedWith: string[];
  /**
   * #2579: the tie-break step that split this row from the row directly
   * above it (`rankTeams`). Optional so hand-built fixtures stay valid; the
   * modes always set it.
   */
  decidedBy?: TieDecider | null;
}

/**
 * Per-spiller-celle på ett solo-strokeplay-hull. `net` = gross − tildelte slag.
 * Begge felt er `null` når hullet ikke er spilt (pick-up / ikke tastet) — IKKE
 * 999-padding-verdien ranking-cascaden bruker internt.
 *
 * `par` = spillerens eget par for hullet (`parFor(hole, player.teeGender)`).
 * Brukes av UI til å vise riktig birdie/bogey-farge for dame-/junior-tee. #734.
 */
export interface SoloStrokeplayHolePlayerCell {
  userId: string;
  gross: number | null;
  net: number | null;
  /** Spillerens par for hullet (`parFor(hole, player.teeGender)`). #734. */
  par: number;
  /**
   * #2625: net − the player's own par; `null` when the hole is not played. The
   * one home for the measure a game ranked on net to par wins the hole on
   * (`bestUserIds`) and orders a hole card by.
   */
  toPar: number | null;
}

/**
 * Per-hull-rad for solo strokeplay (epic #496, PR 8). Mater den format-bevisste
 * «Hull for hull»-flaten (SoloStrokeplayHolesView) og head-to-head-momentum-
 * strippen. `bestUserIds` = spillerne med lavest netto blant de som spilte
 * hullet (tom hvis ingen; lengde > 1 ved delt).
 *
 * #2625: in a game ranked on net to par (`SoloStrokeplayResult.ranking`) the
 * lowest is the cell's `toPar` (net − the player's own par), the measure the
 * game ranks on, so mixed tees do not share a hole the ranking gives to one.
 */
export interface SoloStrokeplayHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  /**
   * Per-kjønn par-verdier fra kursen. Samme kilde som `ScoringHole.parByGender`.
   * UI bruker dette til å vise riktig par-chip for spillerens eget tee. #734.
   */
  parByGender?: { mens: number; ladies: number; juniors: number };
  perPlayer: SoloStrokeplayHolePlayerCell[];
  bestUserIds: string[];
}

/**
 * Solo strokeplay-resultat — én rad per spiller. Returnert når
 * `game_mode === 'solo_strokeplay'`. Ingen variant-discriminator;
 * solo er den eneste varianten i v1.
 */
export interface SoloStrokeplayResult {
  kind: 'solo_strokeplay';
  /**
   * #2253: the rule the players are ranked on — `'net_to_par'` for a game
   * with `mode_config.ranking === 'net_to_par'`, else `'net_total'`. The
   * result surfaces (podium, duel, share card, round report) only get the
   * result, and show net to par exactly when this says so.
   */
  ranking: 'net_to_par' | 'net_total';
  players: SoloStrokeplayPlayerLine[];
  /** Per-hull per-spiller-detalj (alle hull, sortert). Epic #496, PR 8. */
  holes: SoloStrokeplayHoleRow[];
}

// -----------------------------------------------------------------------------
// Texas scramble (issue #44).
//
// Lagene velger beste slag etter hver runde og slår derfra — én ball per lag,
// én score per lag per hull. Lag-handicap = round(combinedCourseHandicap ×
// team_handicap_pct / 100) (startverdi 25 % for 2-mannslag, 10 % for
// 4-mannslag), eller NGFs vekting per spiller med `team_handicap_rule:
// 'ngf_weighted'` (#3002, `scrambleTeamHandicapFor`). Allokeres per hull via vanlig SI-allokering, så
// hardeste hull får extra strokes først.
//
// Lagring: én utvalgt «kaptein» (lexicographically minste userId) per lag
// eier scores-radene. Andre lag-medlemmer kan taste; tap fra hvem som helst
// skriver til kaptein-raden (entered_by = den som tastet). Resultatet er ett
// shared scorekort per lag, lagret uten ny tabell.
//
// Ranking: lavest totalNet vinner, med 5-tier tie-break-cascade fra
// `rankTeams` på per-hull team_net-arrays. Samme padding-strategi som
// bestBall for missing-hull (0-padding i ranking-array).
// -----------------------------------------------------------------------------

/**
 * Per-medlem-detalj på et Texas-lag. `isCaptain` flagger lexicographically
 * minste userId — den som faktisk eier scores-radene i DB. UI bruker dette
 * primært for debugging/admin-innsikt; spillere ser bare lag-kortet, ikke
 * hvem som er kaptein.
 */
export interface TexasScramblePlayerCell {
  userId: string;
  /**
   * Brukerens individuelle CH. Inngår i `combinedCourseHandicap`-summen
   * og vises i UI som dokumentasjon på hvordan lag-HCP ble beregnet.
   */
  courseHandicap: number;
  isCaptain: boolean;
}

export interface TexasScrambleHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  /** Lag-gross = scoren slått som ett lag på dette hullet. */
  teamGross: number | null;
  /** Lag-extra-strokes på dette hullet (fra lag-HCP-allokering via SI). */
  teamExtraStrokes: number;
  /** Lag-netto = teamGross − teamExtraStrokes. Null hvis teamGross null. */
  teamNet: number | null;
}

/**
 * Lag-rad i Texas-scramble-resultatet. `totalNet`/`totalGross` summerer kun
 * spilte hull (teamGross !== null); `missingHoles` lister hullene som mangler.
 * Konsumenter som sammenligner lag-totaler MÅ sjekke at `missingHoles` er
 * tomt for begge lag, ellers er sammenligningen meningsløs.
 */
export interface TexasScrambleTeamLine {
  teamNumber: number;
  /** Alle medlemmer (inkl. kaptein), sortert deterministisk for stabil UI-rendering. */
  members: TexasScramblePlayerCell[];
  /** Sum av medlemmers courseHandicap (før prosent-reduksjon). */
  combinedCourseHandicap: number;
  /** Effektiv lag-HCP = round(combinedCH × team_handicap_pct / 100). */
  teamHandicap: number;
  holes: TexasScrambleHoleRow[];
  totalNet: number;
  totalGross: number;
  missingHoles: number[];
  /**
   * #2625: Σ (the team's hole score − the team's par) over the holes the team
   * has played; `null` when it has played none. Always computed. It is what
   * the game ranks on when `ranking === 'net_to_par'`; other games rank on
   * the sum and only carry it along.
   */
  toPar: number | null;
  rank: number;
  tiedWith: number[];
  /**
   * #2579: the tie-break step that split this row from the row directly
   * above it (`rankTeams`). Optional so hand-built fixtures stay valid; the
   * modes always set it.
   */
  decidedBy?: TieDecider | null;
}

export interface TexasScrambleResult {
  kind: 'texas_scramble';
  /**
   * #2625: the rule the teams are ranked on — `'net_to_par'` for a game with
   * `mode_config.ranking === 'net_to_par'`, else `'net_total'`. The surfaces
   * read it from the result and show to par exactly when it says so.
   */
  ranking: 'net_to_par' | 'net_total';
  /** Per-lag-rader — sortert rank stigende (lavest totalNet = rank 1). */
  teams: TexasScrambleTeamLine[];
}

// -----------------------------------------------------------------------------
// Four-ball matchplay (issue #217, fase 2 av #47).
//
// 2v2 matchplay der hver spiller har egen ball, lagets score per hull = beste
// av to spilleres netto-score, sammenlikn lag1.best vs lag2.best som matchplay.
// Gjenbruker:
//  - `bestBallForHole(players)` for «best av to per hull»-aggregering
//  - `classifyMatchplayHole(side1Net, side2Net)` for per-hull-utfall (mater den
//    med lag-best-netto i stedet for individuell-netto)
//  - `computeMatchResult(holesUp, holesPlayed, holesRemaining)` for match-status
//    + format-strengen («3&2», «AS», «2up») — identisk semantikk med singles
//
// Allowance-pipeline: `compute()` leser `mode_config` for å hente cup-bredt
// allowance, kaller `applyAllowance(player.courseHandicap, pct)` per spiller før
// SI-allokering. 0% = brutto (gross-only matchplay).
//
// Re-bruker `MatchplayHoleResult` og `MatchplayMatchResult` fra singles-modusen
// — match-resultat-format-en er identisk.
// -----------------------------------------------------------------------------

/**
 * Per-spiller-detalj på et fourball-hull. `isContributor` flagger spillere som
 * hadde lag-best netto-score på hullet (kan være begge ved tie — speiler
 * `BestBallPlayerCell`-mønsteret).
 */
export interface FourballPlayerCell {
  userId: string;
  gross: number | null;
  /** Extra strokes for hullet fra SI-allokering (etter allowance). */
  extraStrokes: number;
  /** Netto = gross − extra. Null hvis gross er null. */
  net: number | null;
  isContributor: boolean;
  /**
   * Spillerens par for hullet (`parFor(hole, player.teeGender)`). Eksponeres
   * slik at blandet-kjønn-par på hull med per-kjønn-overstyring kan vises
   * korrekt. #240.
   */
  par: number;
}

/**
 * Per-hull-rad i en four-ball matchplay-match. Inneholder begge siders 2
 * spillere med per-spiller-detalj, lag-best-netto per side, og hvem som vant
 * hullet. `unplayed` = ingen partner på minst én side har gross.
 */
export interface FourballHoleRow {
  holeNumber: number;
  /**
   * Bevart for backward-compat. Sett lik `side1Par` slik at konsumenter som
   * tidligere leste én felles par-verdi fortsatt fungerer. UI-laget bør bruke
   * `side1Par`/`side2Par` direkte ved blandet-kjønn-par.
   */
  par: number;
  /**
   * Per-side par fra `parFor(hole, side.teeGender)`. Når begge sider har
   * samme teeGender (eller hullet ikke har parByGender) er `side1Par === side2Par`.
   * #240. For fourball bruker vi første medlem på hver side som side-representant.
   */
  side1Par: number;
  side2Par: number;
  strokeIndex: number;
  /** Per-spiller-detalj for side 1 (alltid 2 spillere). */
  side1Players: FourballPlayerCell[];
  /** Per-spiller-detalj for side 2 (alltid 2 spillere). */
  side2Players: FourballPlayerCell[];
  /**
   * Lag-best netto per side. Null hvis ingen av partnerne har gross på hullet.
   * Best-ball-tradisjon: én partner med gross er nok — lag-best er den ene
   * spillerens netto, hullet teller som spilt for siden. Hullet er kun
   * `unplayed` når begge sider mangler best.
   */
  side1BestNet: number | null;
  side2BestNet: number | null;
  /** UserIds som hadde lag-best netto. Tom-array når siden er unplayed. */
  side1ContributorIds: string[];
  side2ContributorIds: string[];
  /** Hvem vant hullet via `classifyMatchplayHole(side1BestNet, side2BestNet)`. */
  result: MatchplayHoleResult;
}

/**
 * Én av de to sidene i en four-ball matchplay-match. `sideNumber` 1 eller 2
 * matcher `game_players.team_number`. Inneholder alltid 2 spillere.
 */
export interface FourballSide {
  /** 1 eller 2 — matcher game_players.team_number for fourball-spillere. */
  sideNumber: 1 | 2;
  /**
   * Sidens spillere, sortert deterministisk på userId for stabil UI. Normalt
   * begge partnerne — men EN spiller er gyldig siden #1814: blir makkeren
   * stående alene etter et trekk i cupen, kan hen spille videre (én ball mot
   * to), og «best ball av én» er hens egen ball. Ingen visning kan derfor
   * indeksere `players[1]` uten å sjekke først.
   */
  players: FourballSidePlayer[];
}

/**
 * Spiller-detalj på en fourball-side. `effectiveHandicap` reflekterer
 * `applyAllowance(courseHandicap, mode_config.allowance_pct)` — det er denne
 * verdien som brukes til SI-allokering.
 */
export interface FourballSidePlayer {
  userId: string;
  /** Raw CH før allowance, bevart for transparens. */
  courseHandicap: number;
  /** Etter `applyAllowance(courseHandicap, allowance_pct)`. */
  effectiveHandicap: number;
  /**
   * Sidens spillers tee-gender (fra `game_players.tee_gender`). Brukes til
   * `parFor(hole, teeGender)` på hull med per-kjønn-overstyring. Default
   * `'mens'` når undefined. #240.
   */
  teeGender?: ScoringGender;
}

/**
 * Resultat fra `fourballMatchplay.compute()`. Speiler `SinglesMatchplayResult`
 * tett — eneste forskjell er 2 spillere per side og per-hull lag-best i tillegg
 * til per-spiller-detalj. `result`-feltet og match-format-strenger («3&2»,
 * «AS», «2up») er identisk med singles.
 */
export interface FourballMatchplayResult {
  kind: 'fourball_matchplay';
  /** Tuple: alltid to sider, sortert side 1 så side 2. */
  sides: [FourballSide, FourballSide];
  holes: FourballHoleRow[];
  /** side1-hull-vinst − side2-hull-vinst. Positiv = side 1 up. */
  holesUp: number;
  /** Antall hull der begge sider har lag-best (= avgjorte hull, inklusiv tied). */
  holesPlayed: number;
  /** `max(0, 18 − holesPlayed)`. */
  holesRemaining: number;
  /**
   * `null` = matchen er ikke avgjort ennå.
   * Et `MatchplayMatchResult`-objekt = mat-em eller spilt 18 hull. Format-
   * strengene («3&2», «AS», «2up») er identisk med singles via gjenbruk av
   * `computeMatchResult`.
   */
  result: MatchplayMatchResult | null;
}

// -----------------------------------------------------------------------------
// Foursomes matchplay (issue #218, fase 3 av #47).
//
// 2v2 alternate-shot matchplay: én ball per lag, partnerne alternerer slag.
// Lag-score per hull → matchplay-sammenligning side 1 vs side 2. Storage
// følger Texas-mønsteret: lag-kapteinen (lex-min userId) eier scores-radene,
// non-captain-partneren skriver til samme rad via UI-routing.
//
// Allowance-pipeline (skiller seg fra fourball):
//   highSideExtraHCP = round(|side1CombinedCH − side2CombinedCH| × pct / 100)
//   side1Extra = highSideNumber === 1 ? strokesForHole(highSideExtraHCP, SI) : 0
//   side2Extra = highSideNumber === 2 ? strokesForHole(highSideExtraHCP, SI) : 0
// WHS-default pct = 50. Lavlaget får 0 strokes; høylaget får diff-strokene
// allokert via SI (hardeste hull først). 0 % = brutto-matchplay.
//
// Re-bruker `MatchplayHoleResult` og `MatchplayMatchResult` fra singles —
// match-resultat-format-strenger («3&2», «AS», «2up») er identisk.
// -----------------------------------------------------------------------------

/**
 * Spiller-detalj på en foursomes-side. Begge partnere kontribuerer til
 * `combinedCourseHandicap`-summen på sidens nivå; per-spiller-strokes finnes
 * IKKE (foursomes spiller én ball per lag).
 */
export interface FoursomesSidePlayer {
  userId: string;
  courseHandicap: number;
  /**
   * Sidens spillers tee-gender (fra `game_players.tee_gender`). Kapteinens
   * teeGender brukes som side-referanse for par-display (samme forenkling
   * som Texas-scramble). #240.
   */
  teeGender?: ScoringGender;
}

/**
 * Én av de to sidene i en foursomes matchplay-match. `captainUserId` (lex-min)
 * eier scores-radene i DB; UI ruter writeScore til kapteinen uansett hvem som
 * taster. `combinedCourseHandicap` er sum av partnernes courseHandicap (før
 * allowance). `effectiveExtraHandicap` er strokene siden får ved SI-allokering
 * — 0 på lavlaget, `round(|diff| × pct/100)` på høylaget.
 */
export interface FoursomesSide {
  /** 1 eller 2 — matcher game_players.team_number for foursomes-spillere. */
  sideNumber: 1 | 2;
  /** Begge partnere, sortert deterministisk på userId for stabil UI. */
  players: [FoursomesSidePlayer, FoursomesSidePlayer];
  /** Lex-min userId av de to partnerne. Eier scores-radene. */
  captainUserId: string;
  /** Sum av partnernes courseHandicap (før allowance-reduksjon). */
  combinedCourseHandicap: number;
  /**
   * Strokes som siden får i matchplay. 0 på low-side; `round(|diff| × pct/100)`
   * på high-side. SI-allokering bruker denne verdien.
   */
  effectiveExtraHandicap: number;
}

/**
 * Per-hull-rad i en foursomes matchplay-match. Lag-gross hentes fra
 * kaptein-eide scores-rad; lag-extra-strokes kommer fra
 * `strokesForHole(effectiveExtraHandicap, SI)` for high-side, 0 for low-side.
 */
export interface FoursomesHoleRow {
  holeNumber: number;
  /**
   * Bevart for backward-compat. Sett lik `side1Par` slik at konsumenter som
   * tidligere leste én felles par-verdi fortsatt fungerer. UI-laget bør bruke
   * `side1Par`/`side2Par` direkte ved blandet-kjønn-par.
   */
  par: number;
  /**
   * Per-side par fra `parFor(hole, captain.teeGender)`. Kapteinens teeGender
   * representerer siden (samme forenkling som Texas). #240.
   */
  side1Par: number;
  side2Par: number;
  strokeIndex: number;
  /** Lag-gross per side fra kaptein-eide scores-rad. null = ikke spilt. */
  side1Gross: number | null;
  side2Gross: number | null;
  /** Extra strokes per side fra SI-allokering. 0 på low-side. */
  side1Extra: number;
  side2Extra: number;
  /** Lag-netto per side (gross − extra). null hvis gross er null. */
  side1Net: number | null;
  side2Net: number | null;
  /** Hvem vant hullet via `classifyMatchplayHole(side1Net, side2Net)`. */
  result: MatchplayHoleResult;
}

/**
 * Resultat fra `foursomesMatchplay.compute()`. Speiler `SinglesMatchplayResult`
 * og `FourballMatchplayResult` tett — 2 sider à 2 spillere, ett lag-gross per
 * side per hull. `result`-feltet og match-format-strenger («3&2», «AS», «2up»)
 * er identiske med singles og fourball via gjenbruk av `computeMatchResult`.
 */
export interface FoursomesMatchplayResult {
  kind: 'foursomes_matchplay';
  /** Tuple: alltid to sider, sortert side 1 så side 2. */
  sides: [FoursomesSide, FoursomesSide];
  holes: FoursomesHoleRow[];
  /** side1-hull-vinst − side2-hull-vinst. Positiv = side 1 up. */
  holesUp: number;
  /** Antall hull der begge sider har lag-gross. */
  holesPlayed: number;
  /** `max(0, 18 − holesPlayed)`. */
  holesRemaining: number;
  /**
   * `null` = matchen er ikke avgjort ennå.
   * Et `MatchplayMatchResult`-objekt = mat-em eller spilt 18 hull.
   */
  result: MatchplayMatchResult | null;
}

// -----------------------------------------------------------------------------
// Wolf (issue #274; #465 — 3-5-spiller rotating partner-format).
//
// Hver spiller har en `team_number` 1..n (n=3-5) som er rotation-slot (random
// permutasjon satt av wizard ved opprett). La R = floor(18/n)*n. Wolf-spilleren
// skifter per hull:
//   - Hull 1..R: wolf = player med team_number === ((holeNumber - 1) % n) + 1
//   - Hull R+1..18: wolf = lavest totalPoints etter forrige hull
//                 (tiebreak: team_number ASC, deterministisk). n=3 → ingen.
//   - #2314: nye spill (`wolf_rotation: 'catch_up'`) gir de siste hullene til
//     den som ligger sist bare med minst n poeng avstand. Regelen bor i
//     `wolfTurn.ts`.
//
// Per hull velger Wolf via `wolf_hole_choices`:
//   - 'partner': Wolf + valgt partner mot resten
//   - 'lone':    Wolf alene mot resten
//   - 'blind':   alene, deklarert FØR tee shots (honor-system)
//
// Point-tabell (justerbar via senere mode_config-utvidelse):
//   partner-side win:  2 × stake til hver av wolf+partner
//   partner-side loss: 1 × stake til hver motstander
//   lone win:          n × stake til wolf
//   lone loss:         1 × stake til hver motstander
//   blind win:         (n+2) × stake til wolf
//   blind loss:        2 × stake til hver motstander
//   tied:              0 til alle, stake carrier (+1) til neste hull
//
// Stake-mekanikk: base = 1. Tied hull → stake += 1 til neste. Avgjort hull
// → stake reset til 1 etter utbetaling. Pending hull (ikke valgt eller
// ikke spilt) bevarer stake uendret.
// -----------------------------------------------------------------------------

export type WolfChoice = 'partner' | 'lone' | 'blind';

export type WolfHoleOutcome =
  | 'wolf_side_wins'
  | 'opp_side_wins'
  | 'tied'
  | 'pending';

/**
 * Wolf-valg fra `wolf_hole_choices`-tabellen, normalisert til scoring-shape.
 * Lest av `computeLeaderboard()` for wolf-modus via en utvidet ScoringContext.
 */
export interface WolfHoleChoice {
  holeNumber: number;
  wolfUserId: string;
  choice: WolfChoice;
  /** Required når choice='partner', null ellers (CHECK håndhever det i DB). */
  partnerUserId: string | null;
}

/**
 * Per-spiller-detalj på et Wolf-hull. `side` reflekterer hvilken side
 * spilleren spilte på dette hullet (wolf-side eller opp-side); null når
 * hullet er pending eller spilleren ikke er Wolf og Wolf valgte 'lone'/'blind'
 * (alle 3 motstandere er på opp-side). `isContributor` flagger spillere
 * som hadde best score på sin side på dette hullet — kan være begge ved
 * tie innen en side (partner-modus, begge har samme netto).
 */
export interface WolfPlayerCell {
  userId: string;
  gross: number | null;
  /** Etter HCP-fordeling hvis wolf_scoring='net', ellers === gross. */
  effectiveScore: number | null;
  /** 'wolf' = Wolf-siden (Wolf+partner eller Wolf alene), 'opp' = de andre. */
  side: 'wolf' | 'opp' | null;
  /** Hadde best score på sin side på dette hullet. */
  isContributor: boolean;
}

export interface WolfHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  /** Spilleren som er Wolf på dette hullet (rotation, trailing eller catch-up). */
  wolfUserId: string;
  /**
   * #2314: catch-up-regelen ga hullet til den som ligger sist. Alltid false i
   * spill uten `wolf_rotation: 'catch_up'`.
   */
  catchUp: boolean;
  /** null = ikke valgt ennå (outcome='pending'). */
  choice: WolfChoice | null;
  /** Required når choice='partner', null ellers. */
  partnerUserId: string | null;
  /**
   * Stake-multiplier for dette hullet. Base = 1, +1 per tied carry-over fra
   * forrige hull. Reset til 1 etter et avgjort hull. Pending/unplayed hull
   * bevarer stake uendret for neste hull.
   */
  stake: number;
  outcome: WolfHoleOutcome;
  /** Per-spiller-detalj for de 4 spillere på dette hullet. */
  players: WolfPlayerCell[];
  /**
   * Poeng utdelt på dette hullet, indeksert på userId. 0-verdi for spillere
   * som ikke fikk poeng. Tom for pending/tied (alle 0). UI summerer på tvers
   * av hullene for å vise totalpoeng.
   */
  pointsByPlayer: Record<string, number>;
}

/**
 * Per-spiller-rad i Wolf-leaderboard. Ranking: høyest totalPoints vinner.
 * Tiebreak (v1): siste Wolf-hull poeng, så team_number ASC (deterministisk).
 *
 * `wolfHolesPlayed` = hvor mange SPILTE hull spilleren var Wolf (rotation +
 * eventuelle trailing-wolf-hull); et hull teller når alle spillerne har slag. `blindWolfWins` = bragging-stat for podium.
 */
export interface WolfPlayerLine {
  userId: string;
  teamNumber: number;
  totalPoints: number;
  wolfHolesPlayed: number;
  blindWolfWins: number;
  rank: number;
  tiedWith: string[];
}

export interface WolfResult {
  kind: 'wolf';
  scoring: 'gross' | 'net';
  /**
   * 'random_with_trailing': rundgang på `game_players.team_number`, og de
   * siste hullene går til den som ligger sist (spill fra før #2314).
   * 'catch_up' (#2314): spillet har `mode_config.wolf_rotation = 'catch_up'`,
   * og de siste hullene går til den som ligger sist bare med n poeng avstand.
   */
  rotation: 'random_with_trailing' | 'catch_up';
  holes: WolfHoleRow[];
  players: WolfPlayerLine[];
}

// -----------------------------------------------------------------------------
// Nassau (issue #276 — front 9 + back 9 + total 18).
//
// Tre konkurranser i én runde. Hver seksjon er sin egen strokeplay-ranking
// (lavest sum av effective-strokes vinner). En spiller som vinner en seksjon
// alene får 1 unit; tie i seksjonen = push (ingen unit deles ut). Aggregert
// ranking på unit-count med total18-cascade som tiebreak.
//
// Gross/net-toggle som Wolf: mode_config.nassau_scoring = 'gross' | 'net'.
// -----------------------------------------------------------------------------

export interface NassauSectionLine {
  userId: string;
  /** Sum av effective-strokes (net hvis scoring='net', gross hvis 'gross'). */
  totalEffectiveStrokes: number;
  /** Sum av gross-strokes (vises ved siden av effective på leaderboard). */
  totalGrossStrokes: number;
  /** Antall hull spilt i seksjonen (0-9 for front/back, 0-18 for total). */
  holesPlayed: number;
  /**
   * #2625: Σ (effective strokes − the player's own par) over the holes played
   * in the section; `null` when none is played. Always computed. It is what
   * the section ranks on when `ranking === 'net_to_par'`; other games rank on
   * the padded sum and only carry it along.
   */
  toPar: number | null;
  rank: number;
  /** Spillere med eksakt samme cascade-resultat. */
  tiedWith: string[];
}

export interface NassauSection {
  name: 'front9' | 'back9' | 'total18';
  /** Hullnumre i seksjonen: [1..9], [10..18], eller [1..18]. */
  holeNumbers: number[];
  players: NassauSectionLine[];
  /**
   * Vinnernes userIds for denne seksjonen.
   *  - Lengde 1: ren vinner, får 1 unit
   *  - Lengde >1: push (tied etter cascade) — ingen unit deles ut
   *  - Lengde 0: pending (ikke alle hull spilt ennå)
   */
  winnerUserIds: string[];
  /** True = ingen spiller har spilt alle hull i seksjonen ennå. */
  isPending: boolean;
}

export interface NassauUnitLine {
  userId: string;
  /** 0-3. Antall seksjoner spilleren vant alene. */
  units: number;
  unitBreakdown: { front9: boolean; back9: boolean; total18: boolean };
  /**
   * Total18-effective-strokes for display (rå sum av spilte hull, IKKE padded).
   * Brukes kun til visning — IKKE til rangeringen (se total18SectionRank).
   */
  total18EffectiveStrokes: number;
  /**
   * Padded rank fra total18-seksjonen (beregnet av rankTeams med 999 for
   * uspilte hull). Brukes som tiebreaker ved units-tie, slik at en spiller
   * som ikke fullførte runden IKKE rangeres foran én som har spilt alle hull.
   * Lavere = bedre (rank 1 = seksjons-vinner eller best i cascade).
   */
  total18SectionRank: number;
  rank: number;
  /** Spillere med eksakt samme (units, total18SectionRank). */
  tiedWith: string[];
}

/**
 * Per-spiller-celle på ett Nassau-hull. `effective` er net (gross − tildelte
 * slag) eller gross, avhengig av `scoring`. Begge felt er `null` når hullet
 * ikke er spilt — IKKE 999-padding-verdien ranking-cascaden bruker internt.
 */
export interface NassauHolePlayerCell {
  userId: string;
  gross: number | null;
  effective: number | null;
  /**
   * #2625: effective − the player's own par (`parFor(hole, teeGender)`);
   * `null` when the hole is not played. The one home for the measure a game
   * ranked on net to par wins the hole on (`bestUserIds`) and orders a hole
   * card by.
   */
  toPar: number | null;
}

/**
 * Per-hull-rad for Nassau (epic #496, PR 7). Mater den format-bevisste «Hull
 * for hull»-flaten (NassauHolesView) og head-to-head-momentum-strippen.
 * `section` er hull-tilhørigheten (front 9 / back 9); total18 er unionen, ikke
 * en egen hull-seksjon. `bestUserIds` = spillerne med lavest effective blant de
 * som spilte hullet (tom hvis ingen spilte; lengde > 1 ved delt).
 *
 * #2625: in a game ranked on net to par (`NassauResult.ranking`) the lowest is
 * the cell's `toPar` (effective − the player's own par), the measure the
 * sections rank on.
 */
export interface NassauHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  section: 'front9' | 'back9';
  perPlayer: NassauHolePlayerCell[];
  bestUserIds: string[];
}

export interface NassauResult {
  kind: 'nassau';
  scoring: 'gross' | 'net';
  /**
   * #2625: the rule the sections are ranked on — `'net_to_par'` for a game with
   * `mode_config.ranking === 'net_to_par'`, else `'net_total'`. The surfaces
   * read it from the result and show to par exactly when it says so.
   */
  ranking: 'net_to_par' | 'net_total';
  sections: {
    front9: NassauSection;
    back9: NassauSection;
    total18: NassauSection;
  };
  /** Aggregert unit-ranking — primær leaderboard-row på podium. */
  players: NassauUnitLine[];
  /** Per-hull per-spiller-detalj (alle 18, sortert). Epic #496, PR 7. */
  holes: NassauHoleRow[];
}

// -----------------------------------------------------------------------------
// Skins med carryover (issue #275 — hull-basert sosialt point-game).
//
// Hvert hull er verdt 1 skin. Lavest effective-score på hullet vinner skinnet.
// Blir hullet delt (≥2 spillere likt lavest), ruller skinnet videre (carryover)
// til neste hull — som da er verdt 2, så 3, osv. — til noen vinner alene og
// scooper hele potten. Carryover-state er en ren funksjon av scores (sekvensielt
// over hull i sortert rekkefølge).
//
// Pending: et hull der ikke alle spillere har score kan ikke avgjøres. Siden
// carryover er sekvensielt stopper resolving der — alle senere hull er også
// pending til gapet fylles. Potten fryses.
//
// Rundeslutt: hvis potten henger ved siste resolverte hull (delt siste hull)
// er disse skinsene uvunne — modulen eksponerer den rå `carriedPot`, og
// SkinsView avgjør label basert på gameStatus. Standard Skins, ingen omspill.
//
// Gross/net-toggle som Wolf/Nassau: mode_config.skins_scoring = 'gross' | 'net'.
// -----------------------------------------------------------------------------

export type SkinsHoleOutcome = 'won' | 'carryover' | 'pending';

export interface SkinsHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  /** Skins båret inn i dette hullet (0 = friskt hull). */
  carriedIn: number;
  /** carriedIn + 1 — skins på spill på dette hullet. */
  atStake: number;
  outcome: SkinsHoleOutcome;
  /** null hvis carryover/pending. */
  winnerUserId: string | null;
  /** = atStake hvis 'won', ellers 0. */
  skinsAwarded: number;
  perPlayer: Array<{
    userId: string;
    gross: number | null;
    /** gross hvis 'gross', netto hvis 'net'. null hvis hullet ikke spilt. */
    effectiveScore: number | null;
    /** Hadde (delt) lavest effective-score på hullet blant spilte. */
    isWinner: boolean;
  }>;
}

export interface SkinsPlayerLine {
  userId: string;
  /** Sum skins vunnet (inkl. carryover-pott scoopet). */
  totalSkins: number;
  /** Antall hull vunnet alene. */
  holesWon: number;
  rank: number;
  /** Spillere med eksakt samme (totalSkins, holesWon). */
  tiedWith: string[];
}

export interface SkinsResult {
  kind: 'skins';
  scoring: 'gross' | 'net';
  holes: SkinsHoleRow[];
  players: SkinsPlayerLine[];
  /**
   * Rå carryover-pott som henger ved siste resolverte hull — frozen
   * (pending-gap) eller ikke. Scoring-modulen kjenner ikke `gameStatus`, så
   * den eksponerer den rå verdien og lar konsumenten (SkinsView) avgjøre
   * label: «i potten» under aktivt spill vs «ikke vunnet» når spillet er
   * ferdig (delt siste spilte hull, evt. avsluttet tidlig med gap etterpå).
   * 0 når siste resolverte hull ble vunnet alene. Standard Skins, ingen omspill.
   */
  carriedPot: number;
}

// -----------------------------------------------------------------------------
// Bingo Bango Bongo (issue #277 — tres prestasjons-poeng per hull).
//
// Tre poeng per hull deles ut:
//   - Bingo: første ball på green
//   - Bango: nærmest hullet når alle baller er på green
//   - Bongo: første ball i hull
//
// Slag registreres via eksisterende scorekort (uendret maskineri), men teller
// IKKE for BBB-poeng. Poengene er rene prestasjons-poeng. Individuelt format,
// 2–16 spillere (#460), ingen lag (team_size: 1 — speiler solo_strokeplay).
//
// Tiebreak: totalPoints DESC → bingos DESC → bongos DESC → delt rank.
// Full 5-tier-cascade gjelder ikke (BBB er ikke slag-basert).
// -----------------------------------------------------------------------------

export interface BingoBangoBongoHoleInput {
  holeNumber: number;
  bingoUserId: string | null;
  bangoUserId: string | null;
  bongoUserId: string | null;
}

export interface BingoBangoBongoHoleRow {
  holeNumber: number;
  bingoUserId: string | null;
  bangoUserId: string | null;
  bongoUserId: string | null;
  /** 0–3 poeng per spiller på dette hullet. */
  pointsByPlayer: Record<string, number>;
}

export interface BingoBangoBongoPlayerLine {
  userId: string;
  bingos: number;
  bangos: number;
  bongos: number;
  /** bingos + bangos + bongos */
  totalPoints: number;
  rank: number;
  tiedWith: string[];
}

export interface BingoBangoBongoResult {
  kind: 'bingo_bango_bongo';
  holes: BingoBangoBongoHoleRow[];
  players: BingoBangoBongoPlayerLine[];
}

// -----------------------------------------------------------------------------
// Nines / Split Sixes (issue #278 — 3-spiller poeng-fordeling per hull).
//
// Hvert hull deler ut en fast pott etter effective-score-rangering blant de 3
// spillerne:
//   - Nines:       9 poeng — lavest 5, nest 3, høyest 1
//   - Split Sixes: 6 poeng — lavest 4, nest 2, høyest 0
//
// Likt deles likt: spillere med EKSAKT samme effective-score danner en gruppe;
// poengene for plassene gruppa opptar legges sammen og deles likt. F.eks. to
// delt lavest i Nines: (5+3)/2 = 4 hver, tredje får 1.
//
// Pending-hull: mangler minst én spiller gross → hullet deler ikke ut poeng
// (alle 0), teller ikke i holesScored. Ingen carryover — uavhengig per hull
// (skiller seg fra Skins). Senere hull avgjøres normalt.
//
// Net vs gross (gjenbruk av effectiveFor-mønsteret fra skins.ts):
//   - 'gross': effectiveScore = gross direkte (HCP ignoreres).
//   - 'net':   effectiveScore = gross − strokesForHole(courseHandicap, SI).
//
// Ranking: totalPoints DESC, tiebreak tiedWith på EKSAKT lik total (deterministisk
// userId-fallback for stabil rekkefølge). Full 5-tier-cascade utelates i v1
// (samme avgjørelse som Wolf/Skins).
// -----------------------------------------------------------------------------

export interface NinesHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  /** True når ikke alle spillere har gross — hullet deler ikke ut poeng. */
  pending: boolean;
  perPlayer: Array<{
    userId: string;
    gross: number | null;
    /** gross hvis 'gross', netto hvis 'net'. null hvis hullet ikke spilt. */
    effectiveScore: number | null;
    /** Poeng på dette hullet (0 når pending). */
    points: number;
  }>;
  /** Poeng per spiller på dette hullet (0 for alle når pending). */
  pointsByPlayer: Record<string, number>;
}

export interface NinesPlayerLine {
  userId: string;
  totalPoints: number;
  /** Antall ikke-pending hull spilleren bidro på. */
  holesScored: number;
  rank: number;
  /** Spillere med EKSAKT samme totalPoints. Tom for unike rader. */
  tiedWith: string[];
}

export interface NinesResult {
  kind: 'nines';
  variant: 'nines' | 'split_sixes';
  scoring: 'gross' | 'net';
  holes: NinesHoleRow[];
  players: NinesPlayerLine[];
}

// -----------------------------------------------------------------------------
// Shamble / Champagne Scramble (issue #285 — best N av M per hull).
//
// Lag-format. Delt drive, så alle spiller sin egen ball til hull. Lagets
// hull-score = sum av de N laveste individuelle effective-scorene. N er
// konfigurerbar via shamble_count (1/2/3). Strokeplay-utledet — egne score-
// rader som best ball / nines, ingen captain-rad.
//
// Shamble-preset: N låst til 2. Champagne Scramble: arrangør velger N.
// Net vs gross: speiler Wolf/Nassau/Skins/Nines-mønstret.
//
// Ranking: lavest totalScore vinner (strokeplay). 5-tier cascade via rankTeams
// på per-hull teamScore-arrays (total → back-9 → back-6 → back-3 → hull-18).
// -----------------------------------------------------------------------------

export interface ShambleHoleTeamCell {
  teamNumber: number;
  /**
   * Sum av de `count` laveste effective-scorene på hullet. Null når pending
   * (< count medlemmer har gross).
   */
  teamScore: number | null;
  /**
   * Par for de tellende ballene: summen av hver tellende spillers eget par
   * (`parFor`, tee/kjønn). Null når pending. Audit 2026-11-20.
   */
  teamPar: number | null;
  /** True når < count teammedlemmer har gross på hullet. */
  pending: boolean;
  /** Per-spiller-detalj for ALLE teammedlemmer på hullet. */
  perPlayer: Array<{
    userId: string;
    gross: number | null;
    /** gross hvis scoring='gross'; gross − strokes hvis scoring='net'. Null hvis gross er null. */
    effectiveScore: number | null;
    /** Blant de `count` laveste effective-scorene som ble summert. */
    counted: boolean;
  }>;
}

export interface ShambleHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  /** Én cell per lag, sortert teamNumber stigende. */
  teams: ShambleHoleTeamCell[];
}

export interface ShambleTeamLine {
  teamNumber: number;
  /** userIds for alle teammedlemmer. */
  members: string[];
  /** Sum av ikke-pending hull-scorer. */
  totalScore: number;
  /** Antall hull med ikke-pending teamScore. */
  holesCounted: number;
  /**
   * #2625: Σ (the team score − `count` × the hole's par) over the holes the team
   * has played; `null` when it has played none. Always computed. It is what
   * the game ranks on when `ranking === 'net_to_par'`; other games rank on
   * the sum and only carry it along.
   */
  toPar: number | null;
  rank: number;
  /** teamNumbers med eksakt samme rank etter 5-tier cascade. */
  tiedWith: number[];
  /**
   * #2579: the tie-break step that split this row from the row directly
   * above it (`rankTeams`). Optional so hand-built fixtures stay valid; the
   * modes always set it.
   */
  decidedBy?: TieDecider | null;
}

export interface ShambleResult {
  kind: 'shamble';
  /**
   * #2625: the rule the teams are ranked on — `'net_to_par'` for a game with
   * `mode_config.ranking === 'net_to_par'`, else `'net_total'`. The surfaces
   * read it from the result and show to par exactly when it says so.
   */
  ranking: 'net_to_par' | 'net_total';
  /** Hvilken variant som ble spilt. */
  variant: 'shamble' | 'champagne';
  /** Antall laveste effective-scorer som teller per hull (1/2/3). */
  count: 1 | 2 | 3;
  /** Gross/net-modus. */
  scoring: 'gross' | 'net';
  /** Antall spillere per lag (3 eller 4). */
  teamSize: 3 | 4;
  /** Per-hull-rader — én per hull i ctx.holes, sortert hull-nummer stigende. */
  holes: ShambleHoleRow[];
  /** Per-lag-rader — sortert rank stigende (lavest totalScore = rank 1). */
  teams: ShambleTeamLine[];
}

/**
 * Per-spiller-detalj på ett Round Robin-hull. Speiler `FourballPlayerCell`
 * tett — gross → extraStrokes → net pipeline og isContributor-flag.
 */
export interface RoundRobinPlayerCell {
  userId: string;
  gross: number | null;
  /** Extra strokes for hullet fra SI-allokering (etter allowance). */
  extraStrokes: number;
  /** Netto = gross − extra. Null hvis gross er null. */
  net: number | null;
  /** Hadde side-best netto på hullet (kan være begge ved tie). */
  isContributor: boolean;
  /** Spillerens par for hullet (`parFor(hole, player.teeGender)`). #240. */
  par: number;
}

/**
 * Per-hull-rad i et Round Robin-spill. Inneholder begge siders 2 spillere med
 * per-spiller-detalj, lag-best-netto per side, og hvem som vant hullet.
 * `segment` (1/2/3) forteller hvilken rotasjonsfase hullet tilhører.
 */
export interface RoundRobinHoleRow {
  holeNumber: number;
  segment: 1 | 2 | 3;
  /**
   * Bevart for backward-compat. Satt lik `side1Par` slik at konsumenter
   * som leser én felles par-verdi fortsatt fungerer. #240.
   */
  par: number;
  /** Per-side par fra `parFor(hole, side.teeGender)`. */
  side1Par: number;
  side2Par: number;
  strokeIndex: number;
  /** Hvem som utgjør side 1 på DETTE hullet (avhenger av segment). */
  side1PlayerIds: [string, string];
  /** Hvem som utgjør side 2 på DETTE hullet (avhenger av segment). */
  side2PlayerIds: [string, string];
  /** Per-spiller-detalj for side 1 (alltid 2 spillere). */
  side1Players: RoundRobinPlayerCell[];
  /** Per-spiller-detalj for side 2 (alltid 2 spillere). */
  side2Players: RoundRobinPlayerCell[];
  /**
   * Lag-best netto per side. Null hvis ingen av partnerne har gross.
   * Best-ball-tradisjon: én partner med gross holder for at siden har best.
   */
  side1BestNet: number | null;
  side2BestNet: number | null;
  /** UserIds som hadde lag-best netto. Tom-array når siden er unplayed. */
  side1ContributorIds: string[];
  side2ContributorIds: string[];
  /** Hvem vant hullet via `classifyMatchplayHole`. */
  result: MatchplayHoleResult;
  /**
   * 0 eller 1 per spiller på dette hullet.
   * 1 = spillerens side vant hullet; 0 = tapte, delte eller unplayed.
   */
  holeWinByPlayer: Record<string, number>;
}

/**
 * Per-segment-sammendrag for én spiller. Forteller hvem spilleren spilte
 * MED og MOT i segmentet, og resultater for de 6 hullene i segmentet.
 */
export interface RoundRobinSegmentLine {
  segment: 1 | 2 | 3;
  /** Hullnumre i segmentet: [1..6] | [7..12] | [13..18]. */
  holeNumbers: number[];
  /** Hvem spilleren spilte MED (partner) i dette segmentet. */
  partnerUserId: string;
  /** Hvem spilleren spilte MOT (begge to) i dette segmentet. */
  opponentUserIds: [string, string];
  /** Antall hull spillerens side vant i segmentet. */
  holesWon: number;
  holesLost: number;
  holesHalved: number;
}

/**
 * Per-spiller-rad i Round Robin-leaderboard. Primær rangering på
 * `totalHoleWins`; fullt segment-sammendrag for de 3 konstellasjonene.
 *
 * Rangering: totalHoleWins DESC → totalHolesLost ASC → teamNumber ASC.
 * (Full 5-tier-cascade gjelder ikke — Round Robin er ikke slag-basert.)
 * `tiedWith` lister userIds med eksakt lik (totalHoleWins, totalHolesLost).
 */
export interface RoundRobinPlayerLine {
  userId: string;
  /** Slot 1-4 (A/B/C/D). Brukt som deterministisk tiebreak. */
  teamNumber: number;
  /** Totalt hull-seire over 18 hull (primær rangering). */
  totalHoleWins: number;
  totalHolesLost: number;
  totalHolesHalved: number;
  /** Alltid 3 segmenter — én per 6-hulls-fase. */
  segments: RoundRobinSegmentLine[];
  rank: number;
  tiedWith: string[];
}

/**
 * Resultat fra `roundRobin.compute()`. Inneholder per-hull-rader og
 * per-spiller-linjer med totaler + segment-sammendrag.
 */
export interface RoundRobinResult {
  kind: 'round_robin';
  allowancePct: number;
  holes: RoundRobinHoleRow[];
  players: RoundRobinPlayerLine[];
}

// Acey Deucey (issue #279 — 4-spiller per-hull point-game).
//
// Per hull: unikt lavest effective score → +3 (ace); unikt høyest → −3 (deuce);
// de to midtre → 0. Delt lavest/høyest → den siden deles ikke ut, uavhengig.
// Hull der ikke alle 4 har score → scored=false, alle 0, men ingen frys.
// Løpende total kan bli negativ. Brutto/netto-toggle som Wolf/Nassau/Skins.
// -----------------------------------------------------------------------------

/**
 * Per-hull-rad i Acey Deucey. `scored=true` betyr at alle 4 spillere hadde
 * effective score og poeng ble distribuert (aceUserId/deuceUserId kan likevel
 * være null hvis den siden var delt). `scored=false` betyr ufullstendig hull —
 * alle 0, men later hulls prosesseres uavhengig.
 */
export interface AceyDeuceyHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  /** True = alle 4 spillere hadde score dette hullet. */
  scored: boolean;
  /** Spillerens userId som hadde unikt lavest effective score, ellers null. */
  aceUserId: string | null;
  /** Spillerens userId som hadde unikt høyest effective score, ellers null. */
  deuceUserId: string | null;
  /** +3 / 0 / −3 per spiller dette hullet, indeksert på userId. */
  pointsByPlayer: Record<string, number>;
  /**
   * Per-spiller-detalj for «Hull for hull»-flaten (#496 PR 5), i ctx.players-
   * rekkefølge. `effectiveScore` = gross hvis 'gross', netto hvis 'net'; null
   * når hullet ikke er spilt for spilleren. `points` = +3/0/−3 (0 når uferdig).
   */
  perPlayer: Array<{
    userId: string;
    gross: number | null;
    effectiveScore: number | null;
    points: number;
  }>;
}

/**
 * Per-spiller-rad i Acey Deucey-leaderboard. `total` kan være negativ
 * (deuce-akkumulering). Ranking: total DESC → aces DESC → delt rank.
 */
export interface AceyDeuceyPlayerLine {
  userId: string;
  /** Antall hull der spilleren var unik lavest (ace). */
  aces: number;
  /** Antall hull der spilleren var unik høyest (deuce). */
  deuces: number;
  /** Sum av +3/0/−3 over alle hull (kan være negativ). */
  total: number;
  rank: number;
  /** Spillere med eksakt samme (total, aces) — delt rank. */
  tiedWith: string[];
}

export interface AceyDeuceyResult {
  kind: 'acey_deucey';
  scoring: 'gross' | 'net';
  holes: AceyDeuceyHoleRow[];
  players: AceyDeuceyPlayerLine[];
}

// -----------------------------------------------------------------------------
// Patsome (issue #286 — 6 hull 4BBB → 6 greensome → 6 foursomes).
//
// Rotasjons-format: 18 hull delt i tre 6-hulls-segmenter, hvert med sin
// lagspill-form. Felles valuta = stableford-poeng per lag per hull.
//
//   Hull 1–6:   4BBB       — begge spiller, MAX-av-to stableford per hull.
//   Hull 7–12:  Greensome  — én lagball (kaptein-eide rad). Allowance 60/40.
//   Hull 13–18: Foursomes  — én lagball (kaptein-eide rad). Allowance 50%.
//
// Lagets total = sum av stableford-poeng over alle 18 hull. Høyest vinner.
// Ranking via `rankTeams` med negerte per-hull-poeng (5-tier cascade).
// Forutsetter 18 hull — degraderer trygt (manglende hull = 0 poeng).
// -----------------------------------------------------------------------------

export type PatsomeSegment = 'fourball' | 'greensome' | 'foursomes';

export interface PatsomePlayerCell {
  userId: string;
  gross: number | null;
  /** net = gross − extra (eller = gross i brutto). null hvis ikke spilt. */
  netStrokes: number | null;
  points: number;
  /** Kun meningsfull i 4BBB (MAX-bidragsyter). false i 1-ball-segmentene. */
  isContributor: boolean;
}

export interface PatsomeHoleRow {
  holeNumber: number;
  par: number;
  strokeIndex: number;
  segment: PatsomeSegment;
  /** 4BBB: begge spiller-celler. greensome/foursomes: tom (bruk teamGross). */
  players: PatsomePlayerCell[];
  /** 4BBB: userIds med MAX-poeng. greensome/foursomes: tom. */
  contributorIds: string[];
  /** greensome/foursomes: lag-ball-gross. 4BBB: null. */
  teamGross: number | null;
  /** Lag-strokes på hullet for 1-ball-segmentene (0 i brutto / i 4BBB). */
  teamExtraStrokes: number;
  /** greensome/foursomes: lag-ball-netto. 4BBB: null. */
  teamNetStrokes: number | null;
  /** Lag-hull-poeng (valutaen). 4BBB: MAX. 1-ball: lag-ballens poeng. */
  teamPoints: number;
}

export interface PatsomeSegmentSubtotal {
  segment: PatsomeSegment;
  points: number;
  holesPlayed: number;
}

export interface PatsomeTeamLine {
  teamNumber: number;
  playerIds: string[];
  captainUserId: string;
  holes: PatsomeHoleRow[];
  segments: {
    fourball: PatsomeSegmentSubtotal;
    greensome: PatsomeSegmentSubtotal;
    foursomes: PatsomeSegmentSubtotal;
  };
  totalPoints: number;
  rank: number;
  tiedWith: number[];
}

export interface PatsomeResult {
  kind: 'patsome';
  scoring: 'gross' | 'net';
  teams: PatsomeTeamLine[];
}

/**
 * Discriminated union — konsumenter narrower på `kind`:
 *   const r = computeLeaderboard(ctx);
 *   if (r.kind === 'stableford') { r.players.forEach(...) }
 *
 * For stableford må man eventuelt narrowe videre på `r.variant` siden
 * solo og team-varianten har ulik shape (players vs teams).
 *
 * For singles_matchplay narrower man på `kind` og leser `sides`/`holes`/
 * `holesUp`/`result` direkte — ingen videre variant-discriminator.
 *
 * For solo_strokeplay narrower man på `kind` og leser `players`
 * direkte — solo er den eneste varianten i v1.
 *
 * For texas_scramble narrower man på `kind` og leser `teams` direkte —
 * kun team-variant i v1 (3-mannslag utsatt).
 *
 * For wolf narrower man på `kind` og leser `holes`/`players` direkte —
 * `rotation` sier bare hvilken regel som valgte ulven (#2314).
 *
 * For bingo_bango_bongo narrower man på `kind` og leser `holes`/`players`
 * direkte. Ingen variant-discriminator — individuelt format, ingen lag.
 *
 * For round_robin narrower man på `kind` og leser `holes`/`players` direkte.
 * `players` er sortert etter rangering (totalHoleWins DESC).
 *
 * For mini_cup narrower man på `kind` og leser `matches`/`players`. En `rank`
 * er `null` til matchen som gir plassen, er avgjort (#3199).
 *
 * For mixed_round narrower man på `kind` og leser `holes`/`parts`/`players`. En
 * `rank` er `null` for en trukket spiller (#3209).
 */
export type ModeResult =
  | BestBallResult
  | StablefordResult
  | SinglesMatchplayResult
  | SoloStrokeplayResult
  | TexasScrambleResult
  | FourballMatchplayResult
  | FoursomesMatchplayResult
  | WolfResult
  | NassauResult
  | SkinsResult
  | BingoBangoBongoResult
  | NinesResult
  | RoundRobinResult
  | AceyDeuceyResult
  | ShambleResult
  | PatsomeResult
  | MiniCupResult
  | MixedRoundResult;
