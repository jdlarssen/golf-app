// #3174: matchene på et rundekort, sett fra spilleren. Reglene er delte
// (`lib/cup/matchStanding.ts`); her bindes de til bundelen og de lokale slagene,
// så alt virker uten nett.
import {
  completeHoles,
  computeMatchStanding,
  countsHole,
  groupPlayOrder,
  latestCompleteHole,
  matchStrokesOnHole,
  nextHoleOrder,
  resultForSide,
  seatStrokesOnHole,
  sideOf,
  standingAtLatestHole,
  standingThrough,
  tallyStandings,
  type MatchStanding,
  type RoundCardMatch,
  type SeatStrokes,
  type StandingHole,
  type StandingScore,
} from '../../../../lib/cup/matchStanding';
import { isAlternateShotMatchplay, type GameMode } from '../../../../lib/scoring/modes/types';
import { holesText, roundMatchTypeLabel } from '../../../../lib/cup/roundMatchText';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { formatNameList, shortNamesByUserId } from './display';
import { opponentsLine, strokeReceiversLine } from './roundMatchesCopy';
import { buildTeamCards, cardModeFor, type TeamCard } from './teamPlay';
import type { RosterEntry } from './roster';

type RoundBundle = Pick<GameBundle, 'game' | 'holes' | 'players' | 'roundMatches'>;

/** Rekkefølgen på et rundekort: spilleren selv, makkeren, så motstanderne. */
export function ownSideFirst<T extends { user_id: string; player: { teamNumber: number | null } }>(
  flight: readonly T[],
  userId: string,
): T[] {
  const side = flight.find((entry) => entry.user_id === userId)?.player.teamNumber ?? null;
  const rank = (entry: T) => (entry.user_id === userId ? 0 : entry.player.teamNumber === side ? 1 : 2);
  return [...flight].sort((a, b) => rank(a) - rank(b));
}

/** Flere enn dette på hullet: én linje i stedet for en rute per match. */
const MAX_CELLS = 2;
/** Flere enn dette på spillets side: ferdige og ikke startede foldes sammen. */
export const MANY_OWN_MATCHES = 6;

export interface OwnMatch {
  match: RoundCardMatch;
  side: 1 | 2;
  standing: MatchStanding;
  /** Stillingen gjelder akkurat nå, og ikke etter hullet gruppa er på. */
  standingNow: boolean;
  /** «Best ball». */
  type: string;
  /** «hele runden», «hull 4–6». */
  holes: string;
  /** «Med Aksel mot Tuva / Even». */
  against: string;
  /** Spilleren har ingen makker: «Du vant», ikke «Dere vant». */
  alone: boolean;
  /** Hvem som trakk seg og avgjorde matchen før start. Tom ellers. */
  withdrawn: string;
  /** Arrangøren kan fortsatt la makkeren spille alene, så utfallet er foreløpig. */
  playOnPending: boolean;
}

function courseHoles(bundle: RoundBundle): StandingHole[] {
  return bundle.holes.map((hole) => ({
    number: hole.holeNumber,
    par: hole.parMens,
    strokeIndex: hole.strokeIndex,
    parByGender: { mens: hole.parMens, ladies: hole.parLadies, juniors: hole.parJuniors },
  }));
}

const standingScores = (scores: readonly LocalScore[]): StandingScore[] =>
  scores.map(({ userId, holeNumber, strokes }) => ({ userId, holeNumber, gross: strokes }));

/** Hullene hele gruppa har score på: én hver, eller én per lag der laget deler ball. */
export const filledByGroup = (bundle: RoundBundle, scores: readonly LocalScore[]) =>
  completeHoles(
    standingScores(scores),
    bundle.players.map((player) => ({
      userId: player.userId,
      team: player.teamNumber,
      withdrawnAt: player.withdrawnAt ?? null,
      submittedAt: player.submittedAt ?? null,
    })),
    cardModeFor(bundle.game),
  );

const hasStarted = (status: string) => status === 'active' || status === 'finished';

/** Runden startet uten matchen: den har verken stilling, slag eller et hull å starte på. */
const leftBehind = (bundle: RoundBundle, match: RoundCardMatch): boolean =>
  hasStarted(bundle.game.status) && !hasStarted(match.status);

type StandingOf = (
  match: RoundCardMatch,
  holes: readonly StandingHole[],
  scores: readonly StandingScore[],
) => { standing: MatchStanding; now: boolean };

/** Alle spillerens matcher i runden, med stillingen `standingOf` gir. */
export function ownMatches(
  bundle: RoundBundle,
  scores: readonly LocalScore[],
  userId: string,
  standingOf: StandingOf = (...args) => ({ standing: computeMatchStanding(...args), now: false }),
): OwnMatch[] {
  const holes = courseHoles(bundle);
  const played = standingScores(scores);
  const names = shortNamesByUserId(bundle.players);
  const nameOf = (id: string) => names.get(id) ?? 'Ukjent spiller';
  return (bundle.roundMatches?.matches ?? []).flatMap((match) => {
    const side = sideOf(match, userId);
    if (side === null) return [];
    const partners = match.players.filter((p) => p.team === side && p.userId !== userId);
    const opponents = match.players.filter((p) => p.team !== side);
    const { standing, now } = standingOf(match, holes, played);
    return [
      {
        match,
        side,
        standing,
        standingNow: now,
        type: roundMatchTypeLabel(match.gameMode),
        holes: holesText(match.holes),
        against: opponentsLine(
          partners.map((p) => nameOf(p.userId)),
          opponents.map((p) => nameOf(p.userId)),
        ),
        alone: partners.length === 0,
        withdrawn: withdrawnNames(match.withdrawal?.withdrawnUserIds ?? [], userId, nameOf),
        // Er runden ferdig, er det ingen igjen til å spille den.
        playOnPending: bundle.game.status !== 'finished' && match.withdrawal?.playOnPending === true,
      },
    ];
  });
}

/** Leseren står alene som «du», også når makkeren trakk seg samtidig. */
function withdrawnNames(ids: readonly string[], userId: string, nameOf: (id: string) => string): string {
  return ids.includes(userId) ? 'du' : formatNameList(ids.map(nameOf));
}

export interface HoleMatch extends OwnMatch {
  /** «Best ball» eller «Mot Even», med hullene når to matcher ellers heter det samme. */
  label: string;
  /** «Aksel og Even får 1 slag». */
  strokes: string;
}

export interface HoleMatches {
  rows: HoleMatch[];
  /** Én rute per match, eller én linje som åpner arket. */
  compact: boolean;
  /** Hullet stillingen gjelder etter; `null` = bare «nå» er riktig. */
  through: number | null;
}

/** Matchene spilleren spiller på hullet. `null` når det ikke er noen. */
export function holeMatches(
  bundle: RoundBundle,
  scores: readonly LocalScore[],
  userId: string,
  holeNumber: number,
): HoleMatches | null {
  const holes = courseHoles(bundle);
  const names = shortNamesByUserId(bundle.players);
  const matchesAfter = (hole: number | null) =>
    ownMatches(bundle, scores, userId, (match, course, played) => ({
      standing: computeMatchStanding(match, course, played, hole ?? 18),
      now: hole === null,
    })).filter(
      (row) =>
        row.standing.state !== 'withdrawn' && countsHole(row.match, holeNumber) && !leftBehind(bundle, row.match),
    );
  const afterHole = standingThrough(holeNumber, standingScores(scores), filledByGroup(bundle, scores));
  const current = matchesAfter(null);
  if (current.length === 0) return null;
  const waiting = matchesAfter(afterHole);
  // Har noen ført matchens første hull og andre ikke, er «Starter nå» feil. Da
  // viser alle radene stillingen nå.
  const begunLater = waiting.some(
    (row, i) => row.standing.state === 'not_started' && current[i]!.standing.state !== 'not_started',
  );
  const through = begunLater ? null : afterHole;
  const own = begunLater ? current : waiting;
  // På et lagball-hull er det som regel én match, og da er det plass til motstanderne.
  const label = (row: OwnMatch) => {
    if (row.alone) return row.against;
    if (own.length > 1 || !isAlternateShotMatchplay(row.match.gameMode as GameMode)) return row.type;
    const opponents = row.match.players.filter((p) => p.team !== row.side).map((p) => names.get(p.userId) ?? '');
    return `${row.type} mot ${opponents.join(' / ')}`;
  };
  const labels = own.map(label);
  const rows = own.map((row, i): HoleMatch => {
    const players = row.match.players
      .filter((p) => p.withdrawnAt === null)
      // Egen side først, og spilleren selv aller først.
      .sort(
        (a, b) =>
          Number(b.userId === userId) - Number(a.userId === userId) ||
          Number(b.team === row.side) - Number(a.team === row.side),
      )
      .map((p) => ({
        name: p.userId === userId ? 'Du' : (names.get(p.userId) ?? 'Ukjent spiller'),
        strokes: matchStrokesOnHole(row.match, p.userId, holes, holeNumber),
      }));
    const shared = labels.filter((label) => label === labels[i]).length > 1;
    return {
      ...row,
      label: shared ? `${labels[i]} · ${row.holes}` : labels[i]!,
      strokes: strokeReceiversLine(players),
    };
  });
  return { rows, compact: rows.length > MAX_CELLS, through };
}

/** Slagene en rad i flighten får, over alle spillerens matcher på hullet. */
export function seatStrokes(bundle: RoundBundle, userId: string, holeNumber: number): SeatStrokes | null {
  const matches = (bundle.roundMatches?.matches ?? []).filter((match) => !leftBehind(bundle, match));
  return seatStrokesOnHole(matches, userId, courseHoles(bundle), holeNumber);
}

export interface RoundTeam extends TeamCard {
  /** Cuplagets forbokstav, «F». Lagnummeret når navnet ikke er på telefonen ennå. */
  initial: string;
}

/** Lagene i gruppa på et lagball-hull (#3174), med navnene «Selma / Aksel» og spillerens lag først. */
export function roundTeams(bundle: RoundBundle, flight: readonly RosterEntry[], userId: string): RoundTeam[] {
  const names = shortNamesByUserId(bundle.players);
  const mine = (card: TeamCard) => card.memberIds.includes(userId);
  return buildTeamCards(flight, (id) => names.get(id) ?? '')
    .map((card) => {
      const teamName = bundle.roundMatches?.teamNames?.[card.teamNumber as 1 | 2] ?? '';
      return {
        ...card,
        label: card.memberIds.map((id) => names.get(id) ?? '').join(' / '),
        initial: ([...teamName.trim()][0] ?? String(card.teamNumber)).toUpperCase(),
      };
    })
    .sort((a, b) => Number(mine(b)) - Number(mine(a)));
}

export interface MatchOverview {
  /** Matchene som går nå, og de som starter på hullet som er neste. */
  now: OwnMatch[];
  finished: OwnMatch[];
  notStarted: OwnMatch[];
  tally: { won: number; tied: number; lost: number; points: number };
  /** Hullet den neste matchen starter på. */
  nextStart: number | null;
  /** Siste hull hele gruppa har score på. */
  through: number | null;
  /** Serveren har svart. `false` = matchene er ikke på telefonen ennå. */
  loaded: boolean;
  /** Mange matcher: bare det som går nå, står åpent. */
  many: boolean;
}

/** «Matchene dine» på spillets side. */
export function matchOverview(
  bundle: RoundBundle,
  scores: readonly LocalScore[],
  userId: string,
): MatchOverview {
  const complete = filledByGroup(bundle, scores);
  const through = latestCompleteHole(standingScores(scores), complete);
  const rows = ownMatches(bundle, scores, userId, (match, holes, played) =>
    standingAtLatestHole(match, holes, played, complete),
  );
  const nextHole = through === null ? holeInPlay(scores, complete) : (through % 18) + 1;
  const roundOver = bundle.game.status === 'finished';
  // Før start har ingen match en stilling, og ingen av dem «går nå».
  const started = hasStarted(bundle.game.status);
  const over = (row: OwnMatch) =>
    roundOver || row.standing.state === 'decided' || row.standing.state === 'withdrawn';
  // Ukjent: matchen kom fra et svar før start og har ikke fått handicap. Da sier
  // hullene som er ført, om den er begynt.
  const hasNotBegun = ({ match, standing }: OwnMatch) =>
    standing.state === 'not_started' ||
    (standing.state === 'unknown' &&
      !scores.some((score) => score.strokes != null && countsHole(match, score.holeNumber)));
  const waiting = (row: OwnMatch) =>
    !started ||
    leftBehind(bundle, row.match) ||
    (hasNotBegun(row) && !countsHole(row.match, nextHole));
  const finished = rows.filter(over);
  const notStarted = rows.filter((row) => !over(row) && waiting(row));
  const byDistance = notStarted
    .filter((row) => !leftBehind(bundle, row.match))
    .map((row) => row.match.holes.from)
    .sort((a, b) => ((a - nextHole + 18) % 18) - ((b - nextHole + 18) % 18));
  return {
    now: rows.filter((row) => !over(row) && !waiting(row)),
    finished,
    notStarted,
    tally: tallyStandings(finished),
    nextStart: byDistance[0] ?? null,
    through,
    loaded: bundle.roundMatches != null,
    many: rows.length > MANY_OWN_MATCHES,
  };
}

/**
 * Hullet gruppa er på når det ikke finnes et siste hull: hullet det første slaget
 * står på, og hull 1 før det. Er starten ukjent mot slutten av runden
 * (`groupPlayOrder`), er det det høyeste hullet, eller det neste når alle har ført
 * det (`nextHoleOrder`). Er hull 18 ført, er det det laveste som står igjen.
 */
function holeInPlay(scores: readonly LocalScore[], complete: ReadonlySet<number>): number {
  const begun = new Set(scores.filter((score) => score.strokes != null).map((score) => score.holeNumber));
  const left = Array.from({ length: 18 }, (_, i) => i + 1).find((hole) => !begun.has(hole));
  const played = standingScores(scores);
  if (left !== undefined && groupPlayOrder(played) === null) {
    const highest = Math.max(...begun);
    if (nextHoleOrder(played) === null) return left;
    return complete.has(highest) ? highest + 1 : highest;
  }
  return scores.find((score) => score.strokes != null)?.holeNumber ?? 1;
}

/** Poengene spillerens lag fikk i en avgjort match. */
export function pointsFor(row: OwnMatch): number {
  const result = resultForSide(row.standing, row.side);
  return result === 'won' ? row.match.winPoints : result === 'tied' ? row.match.tiePoints : 0;
}
