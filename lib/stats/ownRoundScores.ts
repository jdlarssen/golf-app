/**
 * «Lagets ball er ingen sin egen runde» — regelens hjem for historikken (#2265).
 *
 * Når laget deler én ball (scramble-familien, foursomes-familien og patsome),
 * står slagene på kapteinen, men de er lagets. Runden teller da som runde, men
 * gir ingen egne slag: ingen brutto, bragder, putter eller bane-snitt. Eieren
 * satte regelen for Kavalkaden 20.09, og webbens `/profile/historikk` og
 * appens Rundedagboka kaller begge hit, så nett og app viser samme tall.
 *
 * Hull 18 avgjør, som i `computeDifferentials` (#2273): patsome deler ballen
 * fra hull 7, så en hel patsome-runde er lagets.
 *
 * Et rundekort (#3174) kan ha lagball på noen hull og egen ball på resten. Der
 * er det bare lagball-hullene som ikke er spillerens: resten teller hull for hull,
 * men gir ingen sum (`hasOwnRoundTotal`).
 *
 * Ren og I/O-fri (Type A). Ingen server-import, så appen kan bruke den.
 */
import {
  modeCollapsesToTeamCard,
  sharesBallOnSomeHole,
  teamBallOnHole,
  type CardMode,
} from '@/lib/scoring/modes/types';

/** Hullet som avgjør om runden er lagets ball. */
const DECIDING_HOLE = 18;

/** Delte laget én ball hele runden? Da står raden som «Lagrunde». */
export function isTeamBallRound(mode: CardMode): boolean {
  if (typeof mode === 'object') {
    return Array.from({ length: DECIDING_HOLE }, (_, i) => i + 1).every(
      (hole) => teamBallOnHole(mode, hole) !== null,
    );
  }
  return modeCollapsesToTeamCard(mode, DECIDING_HOLE);
}

/**
 * Har runden en egen brutto og netto? Ikke når laget delte ball på noen hull:
 * summen av resten er en del av runden, og slagene spilleren får, gjelder alle
 * hullene. Hjem, historikken og Rundedagboka spør alle her (#3174).
 */
export function hasOwnRoundTotal(mode: CardMode): boolean {
  return !sharesBallOnSomeHole(mode);
}

/**
 * Spillerens egne slag i runden: `[]` når laget delte én ball hele runden, uten
 * lagball-hullene på et rundekort, ellers radene uendret.
 */
export function ownRoundScores<T>(
  mode: CardMode,
  rows: readonly T[],
  holeOf: (row: T) => number,
): readonly T[] {
  if (isTeamBallRound(mode)) return [];
  if (typeof mode !== 'object') return rows;
  return rows.filter((row) => teamBallOnHole(mode, holeOf(row)) === null);
}
