// #2299: oppsummeringen øverst på scorekortet når alle hullene er ført.
//
// Ingen regel her er ny. Hver del spør stedet regelen bor:
//
//  - **Beste og verste hull, flighten og tallet som står først** er de delte
//    reglene i `lib/scorecard/roundSummary.ts`, klare for nettsidens
//    lever-side.
//  - **Plassen** er Hjem sin (`liveStanding`), som er tavlas. Da står samme
//    plass på kortet, på Hjem og på tavla.
//  - **Birdiene** telles av `countRoundAchievements`, samme regel som «Mine tall».
//  - **Ordene** for et slag bor i `strokeTermText.ts`, navnelistene i
//    `formatNameList`.
//
// Ren funksjon og ren tekst: ingen nett, ingen SQLite, ingen React. Skjermen
// har regnet ut radene og summene før den spør.
import { nextHoleOrder } from '../../../../lib/cup/matchStanding';
import { isSingleFlightGame } from '../../../../lib/games/flightScope';
import { enteredHoles, groupOrder } from '../../../../lib/games/nextHole';
import { stripShowsPlace } from '../../../../lib/leaderboard/boardRules';
import {
  flightRoundStatus,
  roundDoneHeadline,
  roundHighlights,
  type RoundHighlight,
} from '../../../../lib/scorecard/roundSummary';
import type { ScorecardGridTotals } from '../../../../lib/scorecard/scorecardGrid';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import { countRoundAchievements } from '../../../../lib/stats/achievements';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { formatNameList, shortDisplayName, shortDisplayNames } from './display';
import { liveStanding } from './homeHero';
import { findInRoster, resolveFlight, toRoster } from './roster';
import type { ScorecardRow } from './scorecardRows';
import { cardModeFor, lockedHolesFor, myTeamCaptainId } from './teamPlay';
import { gameHoleNumbers } from './segmentRound';
import { SHORT_LABELS, termText } from './strokeTermText';

/**
 * Den faste teksten på kortet. Kickerne står i vanlig skrift, slik de vises.
 */
export const ROUND_DONE_TEXT = {
  bestKicker: 'Dagens beste hull',
  worstKicker: 'Det som svidde',
  flightKicker: 'Flighten din',
  complete: 'Alle hull ført',
  submitted: 'Har levert',
  /** Det skjermleseren sier for de to linjene over. */
  completeSpoken: 'har ført alle hull',
  submittedSpoken: 'har levert',
  review: 'Se over og lever scorekortet',
  greeting: 'Godt spilt,',
  units: { points: 'poeng', net: 'netto', gross: 'slag' },
  birdie: 'birdie',
  birdies: 'birdier',
  place: 'plass nå',
  missing: 'Mangler hull',
  hole: 'Hull',
  onPar: 'på par',
  holeInOne: 'hole-in-one',
  tied: 'delt',
  missingSpoken: 'mangler hull',
  openHole: 'Åpne hull',
} as const;

/** «Hull 18 · runden er ferdig». Hull 9 når gruppa startet på hull 10 (#3174). */
export function roundDoneKicker(lastHole: number): string {
  return `Hull ${lastHole} · runden er ferdig`;
}

/** «Tilbake til hull 18». */
export function roundDoneBack(lastHole: number): string {
  return `Tilbake til hull ${lastHole}`;
}

export type RoundDoneHeadline = 'points' | 'net' | 'gross';

/** En rad under «Flighten din». */
export type RoundDoneFlightRow =
  | { kind: 'complete'; names: string }
  | { kind: 'submitted'; names: string }
  | { kind: 'missing'; userId: string; name: string; holes: number[]; firstHole: number };

export interface RoundDoneModel {
  /** Hullet gruppa sluttet på: 18, eller 9 når den startet på hull 10 (#3174). */
  lastHole: number;
  greetingName: string;
  headline: { kind: RoundDoneHeadline; value: number };
  birdies: number;
  /** Plassen på tavla, eller `null` når tavla ikke viser den. */
  standing: { rank: number; tied: boolean } | null;
  best: RoundHighlight | null;
  worst: RoundHighlight | null;
  /** `null` når det ikke finnes en flight å vise. */
  flight: RoundDoneFlightRow[] | null;
}

/**
 * Oppsummeringen, eller `null` når kortet ikke skal stå: kortet kan ikke
 * leveres herfra (levert, trukket, runden er over), eller et hull mangler
 * slag. Da står scorekortet som før.
 *
 * `scores` er de lag-foldede slagene (til plassen, som Hjem), `localScores` de
 * rå (til flighten: eier-regelen folder selv, som i `flightDeliveryFor`).
 */
export function buildRoundDoneModel(opts: {
  bundle: GameBundle;
  scores: readonly LocalScore[];
  localScores: readonly LocalScore[];
  userId: string;
  rows: readonly ScorecardRow[];
  totals: ScorecardGridTotals;
  revealActive: boolean;
  canSubmit: boolean;
  missing: number;
  teamMode: boolean;
  /** Hull 1–9 i det andre spillet på en delt cup-dag, med tiden for hvert slag (#3174). */
  frontNine?: ReadonlyMap<number, number> | null;
}): RoundDoneModel | null {
  const { bundle, userId, totals } = opts;
  if (!opts.canSubmit || opts.missing > 0) return null;
  const roster = toRoster(bundle.players);
  const me = findInRoster(roster, userId);
  if (!me) return null;
  const mode = bundle.game.gameMode as GameMode;

  const shown = roundDoneHeadline(mode, opts.revealActive);
  const value = shown === 'points' ? totals.points : shown === 'net' ? totals.netto : totals.brutto;
  const headline =
    value === null ? { kind: 'gross' as const, value: totals.brutto } : { kind: shown, value };

  const holes = opts.rows.map((row) => ({
    holeNumber: row.holeNumber,
    strokes: row.strokes,
    par: row.par,
  }));
  const { best, worst } = roundHighlights(holes);

  // Tavla viser ingen plass i en blind runde eller i lagformatene; vakta sier
  // det her også, så ingen trenger å lese `computeLiveBoard` for å se det.
  const live =
    opts.revealActive || opts.teamMode ? null : liveStanding(bundle, opts.scores, userId);

  return {
    lastHole: lastHolePlayed(opts, myTeamCaptainId(roster, userId)),
    greetingName: shortDisplayName(me.player),
    headline,
    birdies: countRoundAchievements(holes).birdie,
    // #2712, #2850, #3209: ingen plass i en ligaflight eller alene, som på tavla og Hjem.
    standing:
      live && stripShowsPlace(live, live.standing.fieldSize)
        ? { rank: live.standing.rank, tied: live.standing.tied }
        : null,
    best,
    worst,
    flight: flightRows(opts),
  };
}

/**
 * #3174: det siste hullet på kortet i rekkefølgen gruppa spilte. Hvor den startet, sier
 * `groupOrder`, nettets regel. Kortet er fullt, så mine egne slag er nok.
 */
function lastHolePlayed(opts: Parameters<typeof buildRoundDoneModel>[0], captainId: string | null): number {
  const { game } = opts.bundle;
  const mine = opts.scores.filter((s) => s.strokes != null && (s.userId === opts.userId || s.userId === captainId));
  const entered = new Map([
    ...(opts.frontNine ?? []),
    ...enteredHoles(mine.map((s) => ({ hole_number: s.holeNumber, client_updated_at: s.clientUpdatedAt }))),
  ]);
  const holes = [...(opts.frontNine?.keys() ?? []), ...gameHoleNumbers(game)].sort((a, b) => a - b);
  return groupOrder(holes, game.startType ?? 'first_tee', entered).at(-1)!;
}

function statusOf(bundle: GameBundle, localScores: readonly LocalScore[], mateIds: string[]) {
  return flightRoundStatus({
    players: bundle.players.map((player) => ({
      user_id: player.userId,
      team_number: player.teamNumber,
      withdrawn_at: player.withdrawnAt,
      submitted_at: player.submittedAt,
    })),
    mateIds,
    scores: localScores.map((score) => ({
      user_id: score.userId,
      hole_number: score.holeNumber,
      strokes: score.strokes,
    })),
    mode: cardModeFor(bundle.game),
    holeNumbers: gameHoleNumbers(bundle.game),
  });
}

/**
 * #3174: hullet gruppa på et rundekort fortsetter på, for dem i `ids` som ikke har
 * levert: det første tomme fra og med det siste hullet gruppa har slag på (én som ligger
 * høyst to hull foran, teller ikke), ellers det første tomme i rekkefølgen de spiller,
 * ellers det første som ikke er låst.
 * `null` = ingen av dem har et hull som kan føres.
 */
export function openHoleFor(
  bundle: GameBundle,
  localScores: readonly LocalScore[],
  ids: string[],
): number | null {
  if (!bundle.game.isRoundCard || bundle.game.status !== 'active') return null;
  const roster = toRoster(bundle.players);
  const { missing, complete } = statusOf(bundle, localScores, ids);
  // Et hull laget deler ball på, er låst for alle på laget når én har levert.
  const holes = gameHoleNumbers(bundle.game);
  const openFor = (id: string) => {
    const locked = lockedHolesFor(roster, id, cardModeFor(bundle.game), holes);
    return holes.filter((hole) => !locked.has(hole));
  };
  const played = nextHoleOrder(
    localScores.map(({ userId, holeNumber, strokes }) => ({ userId, holeNumber, gross: strokes })),
  );
  // Vet vi ikke hvor gruppa startet, er det laveste hullet det første.
  const order = played ?? holes;
  const scorers = order.map((hole) => localScores.filter((s) => s.strokes != null && s.holeNumber === hole).length);
  const last = scorers.map((n) => n > 0).lastIndexOf(true);
  const shared = Math.max(0, scorers.map((n) => n > 1).lastIndexOf(true));
  // Er et hull imellom tomt for alle, er det hoppet over, og ingen ligger foran.
  const oneAhead = last - shared <= 2 && !scorers.slice(shared, last).includes(0);
  // Det siste påbegynte er med: noen kan mangle hullet gruppa står på.
  const ahead = played ? played.slice(Math.max(0, oneAhead ? shared : last)) : [];
  const first = (open: readonly number[], among = order) => among.find((hole) => open.includes(hole)) ?? null;
  const empty = missing.flatMap((mate) => {
    const open = new Set(openFor(mate.userId));
    return mate.holes.filter((hole) => open.has(hole));
  });
  return first(empty, ahead) ?? first(empty) ?? first([...missing.map((mate) => mate.userId), ...complete].flatMap(openFor));
}

/**
 * {@link openHoleFor} når jeg har levert mitt kort og fører for resten av gruppa.
 * `null` også når det ikke er et rundekort: der er føringen låst når kortet mitt er levert.
 */
export function groupHoleLeft(
  bundle: GameBundle,
  localScores: readonly LocalScore[],
  userId: string,
): number | null {
  const roster = toRoster(bundle.players);
  const me = findInRoster(roster, userId);
  if (!me || me.submitted_at == null || me.withdrawn_at != null) return null;
  const mateIds = resolveFlight(roster, bundle.game.gameMode as GameMode, me)
    .map((entry) => entry.user_id)
    .filter((id) => id !== userId);
  return openHoleFor(bundle, localScores, mateIds);
}

function flightRows(opts: {
  bundle: GameBundle;
  localScores: readonly LocalScore[];
  userId: string;
}): RoundDoneFlightRow[] | null {
  const { bundle, userId } = opts;
  const mode = bundle.game.gameMode as GameMode;
  const roster = toRoster(bundle.players);
  const me = findInRoster(roster, userId);
  if (!me) return null;
  // Uten flight i et stort felt er «flighten» hele feltet. Da sier lista
  // ingenting om dem du gikk med.
  if (me.flight_number == null && !isSingleFlightGame(mode, [...roster])) return null;
  const mates = resolveFlight(roster, mode, me).filter((entry) => entry.user_id !== userId);
  if (mates.length === 0) return null;

  const status = statusOf(bundle, opts.localScores, mates.map((entry) => entry.user_id));
  // Kortnavnet, eller hele navnet når to i flighten har samme fornavn: to
  // «Jonas» på samme liste sier ikke hvem som mangler hull. Regelen har ett
  // hjem, `shortDisplayNames` (#3097); før hadde denne lista en egen kopi.
  const shortNames = shortDisplayNames(mates.map((mate) => mate.player));
  const nameOf = (id: string) => {
    const index = mates.findIndex((mate) => mate.user_id === id);
    return index === -1 ? '' : shortNames[index]!;
  };

  const rows: RoundDoneFlightRow[] = [];
  if (status.complete.length > 0) {
    rows.push({ kind: 'complete', names: formatNameList(status.complete.map(nameOf)) });
  }
  if (status.submitted.length > 0) {
    rows.push({ kind: 'submitted', names: formatNameList(status.submitted.map(nameOf)) });
  }
  for (const { userId: id, holes } of status.missing) {
    rows.push({ kind: 'missing', userId: id, name: nameOf(id), holes, firstHole: holes[0] });
  }
  return rows;
}

/** «Godt spilt, Sigrid». */
export function greeting(name: string): string {
  return `${ROUND_DONE_TEXT.greeting} ${name}`;
}

/** Ordet under det første tallet. */
export function headlineUnit(kind: RoundDoneHeadline): string {
  return ROUND_DONE_TEXT.units[kind];
}

export function birdieUnit(count: number): string {
  return count === 1 ? ROUND_DONE_TEXT.birdie : ROUND_DONE_TEXT.birdies;
}

/** Tallet for plassen, «3.». Delt plass har samme tall og sier det i ordet under. */
export function placeNumber(standing: { rank: number }): string {
  return `${standing.rank}.`;
}

export function placeUnit(standing: { tied: boolean }): string {
  return standing.tied ? `${ROUND_DONE_TEXT.tied} ${ROUND_DONE_TEXT.place}` : ROUND_DONE_TEXT.place;
}

/** Det skjermleseren sier om plassen: «3. plass nå» eller «delt 3. plass nå». */
export function placeSpoken(standing: { rank: number; tied: boolean }): string {
  const tied = standing.tied ? `${ROUND_DONE_TEXT.tied} ` : '';
  return `${tied}${placeNumber(standing)} ${ROUND_DONE_TEXT.place}`;
}

/** Det skjermleseren sier om et tall i båndet: «40 poeng», «2 birdier». */
export function numberSpoken(value: string, unit: string): string {
  return `${value} ${unit}`;
}

/**
 * Hullteksten under kickeren. Beste hull: «Hull 7 · birdie på par 3», «Hull 4 ·
 * par» eller «Hull 7 · hole-in-one». Verste: «Hull 13 · trippel», og fra +4
 * bare diffen, «Hull 13 · +4».
 */
export function highlightText(hole: RoundHighlight, which: 'best' | 'worst'): string {
  const prefix = `${ROUND_DONE_TEXT.hole} ${hole.holeNumber} · `;
  // Ordet og «+N» forbi trippel har ett hjem (`termText`, #2579).
  const word = termText(hole.term, hole.strokes - hole.par).toLowerCase();
  if (hole.term === 'over') return `${prefix}${word}`;
  if (which === 'worst') return prefix + (SHORT_LABELS[hole.term]?.toLowerCase() ?? word);
  if (hole.holeInOne) return `${prefix}${ROUND_DONE_TEXT.holeInOne}`;
  if (hole.term === 'par') return `${prefix}${word}`;
  return `${prefix}${word} ${ROUND_DONE_TEXT.onPar} ${hole.par}`;
}

/** «·» leses høyt av VoiceOver; komma gir en naturlig pause. */
export function spoken(text: string): string {
  return text.split(' · ').join(', ');
}

/**
 * Det skjermleseren sier om et høydepunkt: «Dagens beste hull: hull 7, birdie
 * på par 3», med liten forbokstav etter kolon.
 */
export function highlightSpoken(hole: RoundHighlight, which: 'best' | 'worst'): string {
  const kicker = which === 'best' ? ROUND_DONE_TEXT.bestKicker : ROUND_DONE_TEXT.worstKicker;
  const text = spoken(highlightText(hole, which));
  return `${kicker}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

/** «Mangler hull 17», eller «Mangler hull 3 og 17». */
export function missingText(holes: readonly number[]): string {
  return `${ROUND_DONE_TEXT.missing} ${formatNameList(holes.map(String))}`;
}

/** Knappen på raden: «Jonas mangler hull 17. Åpne hull 17.» */
export function missingSpoken(row: { name: string; holes: readonly number[]; firstHole: number }): string {
  const holes = formatNameList(row.holes.map(String));
  return `${row.name} ${ROUND_DONE_TEXT.missingSpoken} ${holes}. ${ROUND_DONE_TEXT.openHole} ${row.firstHole}.`;
}

/**
 * Så mye av leverknappen skal være inne på skjermen før linja viker: en hel
 * tappbar høyde. Linja er alltid høyere, så den dekker knappen til den går.
 */
const SUBMIT_SHOWS = 44;

/**
 * Er scorekortets egen «Lever scorekort» kommet til syne i rulla? Toppen av
 * knappen (i innholdets koordinater) er minst `SUBMIT_SHOWS` over underkanten.
 * Grensen er den samme om linja står eller ikke. Før knappen eller rulla er
 * målt, er svaret nei.
 */
export function submitInView(g: {
  scrollY: number;
  viewportHeight: number;
  submitTop: number | null;
}): boolean {
  if (g.submitTop == null || g.viewportHeight <= 0) return false;
  return g.submitTop < g.scrollY + g.viewportHeight - SUBMIT_SHOWS;
}

/**
 * Hvor «Se over og lever scorekortet» ruller: til toppen av scorekortet, men ikke
 * lenger enn siden rekker når linja er borte. Målet regnes mens linja står, og da er
 * innholdet høyere: luften er `barAir`, og etterpå `restAir`.
 */
export function reviewScrollTop(g: {
  scorecardTop: number;
  contentHeight: number;
  viewportHeight: number;
  barAir: number;
  restAir: number;
}): number {
  if (g.contentHeight <= 0) return g.scorecardTop;
  const end = g.contentHeight - g.barAir + g.restAir - g.viewportHeight;
  return Math.max(0, Math.min(g.scorecardTop, end));
}

/**
 * Bunnlinja med «Se over og lever scorekortet» står når oppsummeringen vises,
 * og viker når scorekortets egen leverknapp er i syne: to leverknapper på
 * skjermen samtidig er ikke lov (eierens valg B, #2299).
 *
 * Linja ligger over rulla, og innholdet har luft til den nederst bare mens den
 * står (#3044). Luften er under knappen, så ingenting over den flytter seg når
 * linja går. Helt nederst uten linja er knappen og 20 pt inne på skjermen, mer
 * enn grensen, så linja kommer ikke tilbake av at rulla ble kortere.
 */
export function roundDoneBarVisible(opts: { hasSummary: boolean; submitInView: boolean }): boolean {
  return opts.hasSummary && !opts.submitInView;
}
