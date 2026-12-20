// Native N4 (#1828): teksten og radene leaderboardet viser — uten React.
//
// Alt som kan svares med en ren funksjon svares her, slik at render-laget bare
// tegner. Ingen av funksjonene regner golf: match-status kommer ferdig fra
// motoren (`holesUp`, `result.formatted`), og dette laget setter norske ord på
// den. En egen «hvem leder»-formel i appen ville vært et tredje hjem for en
// regel som alt har to.
import { firstHalfHoleNumbersForSegment } from '../../../../lib/games/holeScope';
import {
  firstHalfTableView,
  revealActiveTable,
  type FirstHalfTableView,
} from '../../../../lib/leaderboard/firstHalfReveal';
import { isFrontNineOpen } from '../../../../lib/leaderboard/frontNineGate';
import type { CoinState, SkinsPotNow } from '../../../../lib/leaderboard/skinsPot';
import { revealState, shouldHideNetto } from '../../../../lib/games/visibility';
import type { ScoreVisibility } from '../../../../lib/games/visibility';
import type { GameStatus } from '../../../../lib/games/status';
import { runningStatusLabel } from '../../../../lib/scoring/modes/matchplayRunningStatus';
import { catchUpStartHole } from '../../../../lib/scoring/modes/wolfTurn';
import type {
  GameMode,
  MatchplayHoleResult,
  MatchplayMatchResult,
  WolfChoice,
  WolfHoleOutcome,
  WolfResult,
} from '../../../../lib/scoring/modes/types';
import {
  wolfChoiceKey,
  wolfOutcomeKey,
  type WolfChoiceKey,
  type WolfOutcomeKey,
} from '../../../../lib/wolf/holeLabels';
import type { LocalScore } from '../data/db';
import type { BundlePlayer, GameBundle } from '../data/gameBundle';
import { playerShortName } from '../../../../lib/names/playerName';
import { BOARD_COMMON_TEXT } from './boardCopy';
import { displayName, formatNameList } from './display';
import { gameSegment } from './segmentRound';
import { fallbackTeamName } from './teamDisplay';

/**
 * Hvor mye leaderboardet får lov å vise.
 *
 *  - `full`       — alt: netto, poeng, plassering.
 *  - `gross-only` — kun bruttoslag. Reveal-runde som fortsatt går, i et
 *                   format der nettsiden viser brutto.
 *  - `hidden`     — ingenting. Reveal-runde som fortsatt går, i et format der
 *                   nettsiden ikke viser noe (best ball, matchplay-familien,
 *                   wolf, skins og de andre spillformatene).
 */
export type LeaderboardVisibility = 'full' | 'gross-only' | 'hidden';

/**
 * Delt `revealState`/`shouldHideNetto` (`lib/games/visibility.ts`) avgjør OM
 * noe skal skjules; hvor mye avgjøres av den delte formatlista
 * `revealActiveTable` (`lib/leaderboard/firstHalfReveal.ts`), samme skille som
 * webben gjør mellom `RevealHiddenView` og brutto-visningen (#1981).
 */
export function leaderboardVisibility(
  scoreVisibility: string,
  status: string,
  mode: GameMode,
): LeaderboardVisibility {
  const state = revealState(
    scoreVisibility as ScoreVisibility,
    status as GameStatus,
  );
  if (!shouldHideNetto(state)) return 'full';
  return revealActiveTable(mode) === 'gross' ? 'gross-only' : 'hidden';
}

// ---------------------------------------------------------------------------
// Navn
// ---------------------------------------------------------------------------

/** Slår opp visningsnavn på userId. Ukjent id gir en rolig plassholder. */
export function nameLookup(
  players: readonly BundlePlayer[],
): (userId: string) => string {
  const byId = new Map(players.map((player) => [player.userId, player]));
  return (userId) => {
    const player = byId.get(userId);
    return player ? displayName(player) : 'Ukjent spiller';
  };
}

/**
 * Fornavnet, eller fullt navn når en annen i spillet heter det samme (#2813,
 * `playerShortName`). Ukjent id gir «(ukjent)», som webbens `unknownPlayer`.
 */
export function shortNameLookup(
  players: readonly BundlePlayer[],
): (userId: string) => string {
  return (userId) => {
    const player = players.find((p) => p.userId === userId);
    const others = players.filter((p) => p.userId !== userId).map((p) => p.name);
    return playerShortName(player, others) ?? BOARD_COMMON_TEXT.unknownPlayer;
  };
}

/**
 * «Lag 2 · Anna, Bjørn». Lagnummeret først fordi det er det som står på
 * kortet på banen; navnene etter fordi det er dem spilleren kjenner igjen.
 * #2479: a named team stands with its name instead, «Slicerne · Anna, Bjørn»
 * (`teamName`, from `teamNameOf`; without it every team is «Lag N»).
 */
export function teamLabel(
  teamNumber: number,
  memberIds: readonly string[],
  nameOf: (userId: string) => string,
  teamName: (teamNumber: number) => string = fallbackTeamName,
): string {
  const names = memberIds.map(nameOf).join(', ');
  const team = teamName(teamNumber);
  return names ? `${team} · ${names}` : team;
}

// ---------------------------------------------------------------------------
// Matchplay
// ---------------------------------------------------------------------------

/**
 * Utfallet av ett hull, sett fra side 1. `'—'` er et hull som ikke er spilt
 * ennå — samme tegn som webbens hull-tabell bruker for uspilte hull.
 */
export type StripOutcome = 'W' | 'L' | 'T' | '—';

export interface StripCell {
  holeNumber: number;
  outcome: StripOutcome;
}

/**
 * Hull-stripen: én celle per hull motoren gir, i hull-rekkefølge — også de
 * som ikke er spilt ennå (#1990). Webbens stripe viser hele banen med tomme
 * ruter for det som gjenstår, og det er det som gjør at man ser hvor langt
 * matchen har kommet. En stripe med bare de spilte hullene så ut som en hel
 * runde på ni eller åtte hull.
 */
export function matchStrip(
  holes: readonly { holeNumber: number; result: MatchplayHoleResult }[],
): StripCell[] {
  return holes.map((hole) => ({
    holeNumber: hole.holeNumber,
    outcome: STRIP_OUTCOME[hole.result],
  }));
}

const STRIP_OUTCOME: Record<MatchplayHoleResult, StripOutcome> = {
  side1_wins: 'W',
  side2_wins: 'L',
  tied: 'T',
  unplayed: '—',
};

export interface MatchStanding {
  /** Kompakt stilling: «2up» eller «AS» — golf-konvensjonen fra motoren. */
  label: string;
  /** Hvem som leder akkurat nå. `null` ved AS. */
  leader: 'side1' | 'side2' | null;
  /** True når matchen er avgjort (mat-em eller ferdigspilt). */
  decided: boolean;
}

export function matchStanding(result: {
  holesUp: number;
  result: MatchplayMatchResult | null;
}): MatchStanding {
  const decided = result.result != null;
  const label = result.result
    ? result.result.formatted
    : runningStatusLabel(result.holesUp);
  const leader =
    result.holesUp > 0 ? 'side1' : result.holesUp < 0 ? 'side2' : null;
  return { label, leader, decided };
}

/**
 * Setningen over duell-kortet.
 *
 * Avgjort match leser som en kunngjøring («Anna vant 3&2»); en match som går,
 * som en stilling («Anna 2up etter 7 hull»). Ingen hull spilt ennå gir en
 * ærlig ventetekst i stedet for «AS etter 0 hull», som ville lest som at de
 * faktisk står likt.
 */
export function matchStandingLine(opts: {
  standing: MatchStanding;
  holesPlayed: number;
  side1Name: string;
  side2Name: string;
}): string {
  const { standing, holesPlayed, side1Name, side2Name } = opts;
  const leaderName = standing.leader === 'side1' ? side1Name : side2Name;

  if (standing.decided) {
    return standing.leader === null
      ? `Matchen endte ${standing.label}`
      : `${leaderName} vant ${standing.label}`;
  }
  if (holesPlayed === 0) return 'Ingen hull er avgjort ennå.';
  return standing.leader === null
    ? `${standing.label} etter ${holesPlayed} hull`
    : `${leaderName} ${standing.label} etter ${holesPlayed} hull`;
}

// ---------------------------------------------------------------------------
// Potter
// ---------------------------------------------------------------------------

/** «1 skin», «4 skins» — webbens `skins.skinCount`. */
export function skinsCount(count: number): string {
  return count === 1 ? '1 skin' : `${count} skins`;
}

/**
 * Toppkortet i Skins (#2317): tallet øverst og linjene under, samme tekst som
 * webbens `leaderboard.skins.pot.*`. Hvor potten står, regner den delte
 * `skinsPotNow` ut (`lib/leaderboard/skinsPot.ts`).
 */
export function skinsPotLines(pot: SkinsPotNow): { headline: string; lines: string[] } {
  if (pot.kind === 'settled') {
    return {
      headline: 'Alle hull er avgjort',
      lines:
        pot.hanging > 0
          ? [`${skinsCount(pot.hanging)} hang igjen. Siste spilte hull ble delt.`]
          : [],
    };
  }
  const lines = [`på spill på hull ${pot.holeNumber}`];
  if (pot.carriedFrom.length > 0) {
    lines.push(`Delt på ${formatNameList(pot.carriedFrom.map(String))}, så potten har vokst`);
  }
  if (pot.waiting) lines.push(`Avgjøres når alle har ført hull ${pot.holeNumber}.`);
  return { headline: skinsCount(pot.atStake), lines };
}

/**
 * Det skjermleseren sier om én mynt i «Hull for hull» (#2317), som webbens
 * `leaderboard.skins.coins.*`. `count` er skinsene vunnet, rullet videre eller
 * på spill; `name` er vinneren.
 */
export function skinsCoinLabel(
  state: CoinState,
  hole: number,
  count: number,
  name: string | null,
): string {
  switch (state) {
    case 'won':
    case 'potWon':
      return `Hull ${hole}: ${name} vant ${skinsCount(count)}`;
    case 'carried':
      return `Hull ${hole}: delt, ${skinsCount(count)} ruller videre`;
    case 'current':
      return `Hull ${hole}: ${skinsCount(count)} på spill nå`;
    case 'future':
      return `Hull ${hole}: ikke avgjort`;
  }
}

/** Hullene i stillingen: «3 hull» som tegningen, «3 hull vunnet» til skjermleseren. */
export function skinsHolesWon(count: number): { shown: string; label: string } {
  return { shown: `${count} hull`, label: `${count} hull vunnet` };
}

/**
 * Skins-potten som henger igjen. Motoren kjenner ikke spillets status og gir
 * bare det rå tallet, så labelen avgjøres her — som i webbens SkinsView.
 * `null` = ingenting henger, ingen linje å vise.
 */
export function carriedPotLine(
  carriedPot: number,
  status: string,
): string | null {
  if (carriedPot <= 0) return null;
  return status === 'finished'
    ? `${skinsCount(carriedPot)} ble aldri vunnet.`
    : `${skinsCount(carriedPot)} står i potten til neste hull.`;
}

// ---------------------------------------------------------------------------
// Første halvdel av runden (#1978)
// ---------------------------------------------------------------------------

/**
 * #1978: lag-formatenes avsløring. Webben viser bare første halvdel av en
 * best ball-runde som pågår, og skriver at resten kommer når arrangøren
 * avslutter. Her er porten ett sted for Resultater-skjermen og lagtavla
 * (#2579): hva tabellen får vise, og spillet og slagene klippet til det.
 *
 * Porten er første halvdel av spillets segment (#2752): hull 1–9 på hele runden,
 * hull 1–5 og 10–14 på en halvdel av en delt cup-dag — samme liste webben regner
 * ut. Klippet går BEGGE veier, som webbens state3.5: både hull-lista og slagene,
 * så summen blir en ekte ni-hulls-sum (23), ikke en 18-hulls-sum med rader gjemt
 * (51).
 */
export function firstHalfScope(
  bundle: GameBundle,
  scores: readonly LocalScore[],
): { view: FirstHalfTableView; bundle: GameBundle; scores: readonly LocalScore[] } {
  const { game } = bundle;
  const gateHoles = firstHalfHoleNumbersForSegment(gameSegment(game));
  const openHoles = new Set(gateHoles);
  const view = firstHalfTableView({
    gameMode: game.gameMode as GameMode,
    status: game.status as GameStatus,
    scoreVisibility: game.scoreVisibility as ScoreVisibility,
    gateOpen: isFrontNineOpen({
      // HELE rosteret, trukne inkludert — webben mater porten med den
      // ufiltrerte lista (`leaderboardContent.tsx`), mens radene i tabellen
      // filtrerer. Filtrerte vi her, ville et lag med en trukket spiller
      // åpnet porten i appen og ikke på nettsiden.
      //
      // `teamNumber` er nullable i bundelen; en spiller uten lag hører ikke
      // til noen port. Best ball har alltid lag, så filteret er defensivt.
      players: bundle.players
        .filter((p) => p.teamNumber != null)
        .map((p) => ({ user_id: p.userId, team_number: p.teamNumber as number })),
      scores: scores.map((s) => ({
        user_id: s.userId,
        hole_number: s.holeNumber,
        strokes: s.strokes,
      })),
      gateHoles,
    }),
  });
  if (view !== 'first-half') return { view, bundle, scores };
  return {
    view,
    bundle: { ...bundle, holes: bundle.holes.filter((h) => openHoles.has(h.holeNumber)) },
    scores: scores.filter((s) => openHoles.has(s.holeNumber)),
  };
}

/**
 * Noten før noe lag har fullført første halvdel.
 *
 * Første setning er webbens (`leaderboard.state3.headingFallback`). Andre
 * setning er appens egen: webbens "Tabellen våkner når første kort kommer inn"
 * stemmer på en side som også viser startlista, men ikke her — slag ER ført,
 * det er de ni første hullene som ikke er i mål ennå. Ordet «Tabellen» er
 * valgt for å matche søsteren `leaderboard-empty`.
 */
export const FIRST_HALF_WAITING_NOTE =
  'Stille før stormen. Tabellen åpner når et lag har spilt de ni første hullene.';

// ---------------------------------------------------------------------------
// Wolf
// ---------------------------------------------------------------------------

/**
 * Norske ord for de to Wolf-begrepene et hull har: hva wolfen valgte, og
 * hvordan det gikk.
 *
 * KLASSIFISERINGEN — hvilken av de fire mulighetene et valg eller et utfall er
 * — gjøres av `wolfChoiceKey`/`wolfOutcomeKey` i den DELTE `lib/wolf/`, samme
 * kilde webbens to wolf-flater bruker. Bare selve ordene bor her, fordi appen
 * ikke har next-intl. Skrev appen sin egen switch på `outcome`, ville den vært
 * et tredje hjem for en regel som alt har ett.
 *
 * Ordene er webbens (`messages/no.json`, `leaderboard.wolf.*`) med ett bevisst
 * avvik: «Venter…» heter «Ikke valgt ennå» her, siden appen viser valget og
 * utfallet på samme linje og to «Venter» etter hverandre ikke sier noe.
 */
const WOLF_CHOICE_LABELS: Record<WolfChoiceKey, string> = {
  choiceWaiting: 'Ikke valgt ennå',
  choicePartner: 'Partner',
  choiceLone: 'Lone Wolf',
  choiceBlind: 'Blind Wolf',
};

const WOLF_OUTCOME_LABELS: Record<WolfOutcomeKey, string> = {
  outcomeWolfVant: 'Wolf vant',
  outcomeAndreVant: 'Andre vant',
  outcomeLik: 'Lik',
  outcomeVenter: 'Venter',
};

/**
 * Har wolf-hullet noe å fortelle: har wolfen valgt, eller er hullet avgjort?
 *
 * Alle hullene vises, som på nettsiden (#1990). Predikatet avgjør bare
 * FORMEN: et hull med historie får hele kortet, et hull der ingenting har
 * skjedd ennå får en smal linje. Atten fulle kort der de fleste sier «Ikke
 * valgt ennå · Venter» ville druknet de hullene som faktisk har skjedd noe på.
 */
export function wolfHoleHasStory(hole: {
  choice: WolfChoice | null;
  outcome: WolfHoleOutcome;
}): boolean {
  return hole.choice !== null || hole.outcome !== 'pending';
}

/** «Partner: Anna», «Lone Wolf», «Ikke valgt ennå». */
export function wolfChoiceLabel(
  choice: WolfChoice | null,
  partnerUserId: string | null,
  nameOf: (userId: string) => string,
): string {
  const key = wolfChoiceKey(choice);
  if (key !== 'choicePartner') return WOLF_CHOICE_LABELS[key];
  // CHECK-en på tabellen krever en partner når valget er 'partner'; havner vi
  // her uten, er raden i utakt med seg selv og et navn ville vært en gjetning.
  return partnerUserId ? `Partner: ${nameOf(partnerUserId)}` : 'Partner';
}

export function wolfOutcomeLabel(outcome: WolfHoleOutcome): string {
  return WOLF_OUTCOME_LABELS[wolfOutcomeKey(outcome)];
}

/**
 * «Anna +2 · Bjørn +2» — hvem som fikk poeng på hullet.
 *
 * Motoren fyller `pointsByPlayer` med 0 for spillere som ikke fikk noe, og en
 * linje full av «+0» sier ingenting. `null` = ingen fikk poeng (pending eller
 * likt hull), og da har raden ingen linje.
 */
export function wolfHolePointsLine(
  pointsByPlayer: Record<string, number>,
  nameOf: (userId: string) => string,
): string | null {
  const earned = Object.entries(pointsByPlayer).filter(([, points]) => points > 0);
  if (earned.length === 0) return null;
  return earned.map(([userId, points]) => `${nameOf(userId)} +${points}`).join(' · ');
}

/**
 * Regelen for de siste hullene under stillingen (#2314), bare i spill med
 * catch-up-regelen. Tallene kommer fra `catchUpStartHole` og antallet
 * spillere, aldri egne tall her. `null` i spill fra før #2314.
 */
export function wolfCatchUpRuleLine(
  result: Pick<WolfResult, 'rotation' | 'players'>,
): { lead: string; rest: string } | null {
  if (result.rotation !== 'catch_up') return null;
  const n = result.players.length;
  const start = catchUpStartHole(n, 'catch_up');
  if (start > 18) return null;
  return {
    lead: start === 18 ? 'Hull 18:' : `Hull ${start}–18:`,
    rest: `Ligger den som er sist, minst ${n} poeng bak lederen, blir den ulv. Ellers går rundgangen videre.`,
  };
}

// ---------------------------------------------------------------------------
// Brutto-visning (reveal-runde som går)
// ---------------------------------------------------------------------------

export interface GrossLine {
  userId: string;
  name: string;
  totalGross: number;
  holesPlayed: number;
}

/**
 * Et spill uten et eneste slag gir tabeller fulle av nuller. Motoren har ikke
 * gjort noe galt — det er bare ingenting å vise ennå, og det sier vi. Resultater-
 * skjermen og tavla (#2579) spør her.
 */
export function hasAnyStroke(scores: readonly { strokes: number | null }[]): boolean {
  return scores.some((score) => score.strokes != null);
}

/**
 * Bruttotabellen i reveal-modus, regnet rett fra de lokale slagene.
 *
 * Med vilje IKKE fra motor-resultatet: da hadde netto/poeng ligget i samme
 * objekt som render-laget leser, ett felt unna en lekkasje. Rekkefølgen er
 * rosterets — en sortering på brutto ville vært en rangering, og det er
 * nettopp det reveal-runden holder tilbake.
 */
export function grossLines(
  players: readonly BundlePlayer[],
  scores: readonly { userId: string; strokes: number | null }[],
): GrossLine[] {
  const totals = new Map<string, { gross: number; holes: number }>();
  for (const score of scores) {
    if (score.strokes == null) continue;
    const entry = totals.get(score.userId) ?? { gross: 0, holes: 0 };
    entry.gross += score.strokes;
    entry.holes += 1;
    totals.set(score.userId, entry);
  }
  return players
    .filter((player) => player.withdrawnAt == null)
    .map((player) => {
      const entry = totals.get(player.userId);
      return {
        userId: player.userId,
        name: displayName(player),
        totalGross: entry?.gross ?? 0,
        holesPlayed: entry?.holes ?? 0,
      };
    });
}
