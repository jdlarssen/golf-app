// #3174: tekstene for matchene på et rundekort, på hullsiden, på spillets side
// og i cup-rommet. Tallene regnes i `lib/cup/matchStanding.ts`.
import {
  resultForSide,
  type MatchStanding,
  type SeatStrokes,
  type SideResult,
} from '../../../../lib/cup/matchStanding';
import { cupPoints } from './cupCopy';
import { formatNameList } from './display';
import { strokesOnHoleText } from './strokeTermText';

export const ROUND_MATCH_TEXT = {
  /** Under cupnavnet på hullsiden, der andre spill har formatet. */
  roundCard: 'Cuprunde',
  waiting: 'Venter',
  startsNow: 'Starter nå',
  notStarted: 'Ikke startet',
  level: 'Likt',
  halved: 'Delt',
  /** Som cup-rommets «Valg venter — Tuva trakk seg». */
  choicePending: 'Valg venter',
  hidden: 'Skjult',
  unknown: '—',
  noStrokes: 'Ingen får slag',
  strokesUnknown: 'Slagene er ikke klare ennå',
  sheetNow: 'Stillingen nå',
  sheetBefore: 'Stillingen før første hull',
  sheetClose: 'Tilbake til hullet',
  heading: 'Matchene dine',
  nowHeading: 'Matchene dine nå',
  finishedHeading: 'Ferdige matcher',
  notStartedHeading: 'Ikke startet',
  restHeading: 'Resten av matchene',
  missing: 'Matchene er ikke hentet ennå. De kommer når telefonen har nett.',
} as const;

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const strokesWord = (n: number) => `${n} slag`;

/** «hull 4–6» → «Hull 4–6», først i en linje. */
export const capitalized = upper;

/** «2&1», eller «2 opp» for motorens «2up». */
export function marginText(formatted: string): string {
  return formatted.replace(/^(\d+)\s?up$/i, '$1 opp');
}

/**
 * Stillingen sett fra spillerens side: «1 opp», «2 ned», «2 slag foran»,
 * «Likt», «Vant 2&1», «Tapte 4&2», «Delt», «Starter nå».
 */
export function standingText(standing: MatchStanding, side: 1 | 2): string {
  switch (standing.state) {
    case 'hidden':
      return ROUND_MATCH_TEXT.hidden;
    case 'unknown':
      return ROUND_MATCH_TEXT.unknown;
    case 'not_started':
      return ROUND_MATCH_TEXT.startsNow;
    case 'ongoing': {
      const result = resultForSide(standing, side);
      const n = Math.abs(standing.lead);
      if (result === 'level') return ROUND_MATCH_TEXT.level;
      if (standing.unit === 'strokes') return `${strokesWord(n)} ${result === 'ahead' ? 'foran' : 'bak'}`;
      return `${n} ${result === 'ahead' ? 'opp' : 'ned'}`;
    }
    case 'decided':
      return wonOrLost(standing, resultForSide(standing, side));
    case 'withdrawn':
      return RESULT_TEXT[standing.winnerSide === 'tied' ? 'tied' : standing.winnerSide === side ? 'won' : 'lost'];
  }
}

const RESULT_TEXT = { won: 'Vant', tied: ROUND_MATCH_TEXT.halved, lost: 'Tapte' } as const;

type Decided = Extract<MatchStanding, { state: 'decided' }>;

/** «2&1», «2 opp» eller «2 slag». */
export function decidedMargin(standing: Decided): string {
  return standing.unit === 'strokes' ? strokesWord(standing.margin) : marginText(standing.formatted);
}

function wonOrLost(standing: Decided, result: SideResult | null): string {
  if (result === 'tied') return ROUND_MATCH_TEXT.halved;
  const how = standing.unit === 'strokes' ? `med ${decidedMargin(standing)}` : decidedMargin(standing);
  return `${result === 'won' ? 'Vant' : 'Tapte'} ${how}`;
}

/** «Du vant 4&2», «Dere tapte 2&1», «Delt». */
export function decidedLine(standing: Decided, side: 1 | 2, alone: boolean): string {
  const text = wonOrLost(standing, resultForSide(standing, side));
  if (text === ROUND_MATCH_TEXT.halved) return text;
  return `${alone ? 'Du' : 'Dere'} ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

/**
 * En ferdig match på spillets side: «Du vant 4&2», eller «Dere vant på walkover
 * · Tuva trakk seg» når den aldri ble spilt. `null` = stoppet før den var avgjort.
 */
export function finishedLine(row: {
  standing: MatchStanding;
  side: 1 | 2;
  alone: boolean;
  /** Hvem som trakk seg før start: «Tuva», «Tuva og Even», «du». */
  withdrawn: string;
  playOnPending: boolean;
}): string | null {
  const { standing, side, alone, withdrawn, playOnPending } = row;
  if (standing.state === 'decided') return decidedLine(standing, side, alone);
  if (standing.state !== 'withdrawn') return null;
  const result = standingText(standing, side);
  const outcome =
    standing.winnerSide === 'tied' ? result : `${alone ? 'Du' : 'Dere'} ${result.toLowerCase()} på walkover`;
  const how = playOnPending ? ROUND_MATCH_TEXT.choicePending : outcome;
  return `${how} · ${withdrawn} trakk ${withdrawn === 'du' ? 'deg' : 'seg'}`;
}

/** «Mot Even», «Med Aksel mot Tuva / Even». */
export function opponentsLine(partners: readonly string[], opponents: readonly string[]): string {
  const against = opponents.join(' / ');
  return partners.length === 0 ? `Mot ${against}` : `Med ${formatNameList(partners)} mot ${against}`;
}

/** «5 matcher på hullet». */
export function matchesOnHole(count: number): string {
  return `${count} matcher på hullet`;
}

/** «Leder 2 · likt 1 · under 1». Avgjorte matcher telles for seg. */
export function standingsLine(rows: readonly { standing: MatchStanding; side: 1 | 2 }[]): string {
  if (rows.every(({ standing }) => standing.state === 'unknown')) return ROUND_MATCH_TEXT.unknown;
  const count = { ahead: 0, level: 0, behind: 0, decided: 0 };
  for (const { standing, side } of rows) {
    if (standing.state === 'decided') count.decided += 1;
    const result = resultForSide(standing, side);
    if (result === 'ahead' || result === 'level' || result === 'behind') count[result] += 1;
  }
  const parts = [
    count.ahead > 0 ? `leder ${count.ahead}` : null,
    count.level > 0 ? `likt ${count.level}` : null,
    count.behind > 0 ? `under ${count.behind}` : null,
    count.decided > 0 ? `avgjort ${count.decided}` : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? upper(parts.join(' · ')) : ROUND_MATCH_TEXT.startsNow;
}

export function sheetTitle(holeNumber: number): string {
  return `Matchene dine på hull ${holeNumber}`;
}

/** «Stillingen etter hull 4». `null` = gruppa startet et annet sted enn hull 1. */
export function sheetSubtitle(through: number | null): string {
  if (through === null) return ROUND_MATCH_TEXT.sheetNow;
  return through === 0 ? ROUND_MATCH_TEXT.sheetBefore : `Stillingen etter hull ${through}`;
}

/**
 * Hvem som får slag i én match: «Aksel og Even får 1 slag», «Aksel får 1 slag,
 * Even får 2 slag», «Ingen får slag». `null` i et tall = kan ikke sies ennå.
 */
export function strokeReceiversLine(players: readonly { name: string; strokes: number | null }[]): string {
  if (players.some((p) => p.strokes === null)) return ROUND_MATCH_TEXT.strokesUnknown;
  const counts = [...new Set(players.map((p) => p.strokes as number))].filter((n) => n !== 0);
  if (counts.length === 0) return ROUND_MATCH_TEXT.noStrokes;
  return counts
    .sort((a, b) => a - b)
    .map((n) => {
      const names = formatNameList(players.filter((p) => p.strokes === n).map((p) => p.name));
      return `${names} ${n > 0 ? 'får' : 'mister'} ${strokesWord(Math.abs(n))}`;
    })
    .join(', ');
}

/**
 * Slagene i raden på hullsiden: «Får 1 slag», eller «Får 1 slag i 4 av 5
 * matcher» når antallet er ulikt. `null` uten slag, eller når det ikke kan sies.
 */
export function seatStrokesText(seat: SeatStrokes | null): { text: string; label: string } | null {
  if (seat === null) return null;
  if (seat.kind === 'same') return strokesOnHoleText(seat.strokes);
  const { min, max } = seat;
  const where = `i ${seat.matches} av ${seat.of} matcher`;
  const gives = max < 0;
  const [low, high] = gives ? [-max, -min] : [min, max];
  const n = low === high ? strokesWord(low) : `${low} til ${strokesWord(high)}`;
  return gives
    ? { text: `Mister ${n} ${where}`, label: `gir bort ${n} på hullet ${where}` }
    : { text: `Får ${n} ${where}`, label: `får ${n} på hullet ${where}` };
}

/** «1 poeng», «0,5 poeng». */
export function pointsText(points: number): string {
  return `${cupPoints(points)} poeng`;
}

/** «Etter hull 12 · 1 poeng». */
export function afterHoleLine(through: number | null, winPoints: number): string {
  return [through === null ? null : `Etter hull ${through}`, pointsText(winPoints)]
    .filter(Boolean)
    .join(' · ');
}

/** «+1», «+0,5» eller «0»: poengene spillerens lag fikk. */
export function pointsWon(points: number): string {
  return points > 0 ? `+${cupPoints(points)}` : '0';
}

export function finishedCount(n: number): string {
  return n === 1 ? '1 ferdig' : `${n} ferdige`;
}

/** «Vant 6 · likt 1 · tapte 3». */
export function tallyLine(tally: { won: number; tied: number; lost: number }): string {
  const parts = [
    tally.won > 0 ? `vant ${tally.won}` : null,
    tally.tied > 0 ? `likt ${tally.tied}` : null,
    tally.lost > 0 ? `tapte ${tally.lost}` : null,
  ].filter((part): part is string => part !== null);
  return upper(parts.join(' · '));
}

export function notStartedCount(n: number): string {
  return `${n} som ikke har startet`;
}

export function nextOnHole(hole: number): string {
  return `Neste på hull ${hole}`;
}

/** «12 av 18 hull spilt». */
export function holesPlayedLine(played: number, total: number): string {
  return `${played} av ${total} hull spilt`;
}
