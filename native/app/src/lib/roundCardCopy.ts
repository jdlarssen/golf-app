// #3113: tekstene på kortet til en annen spiller etter runden. Bare i appen.
//
// Overskriften er den samme som på Vinterliga-kortet («Kortet til …»), så de
// to kortene leses likt.
import { formatSignedPoints } from '../../../../lib/leaderboard/vsPar';
import type { ScorecardGridTotals } from '../../../../lib/scorecard/scorecardGrid';
import { BOARD_TEXT } from './boardCopy';
import { formatMessage } from './kavalkadeCopy';
import { handicapPartText, SCORECARD_TEXT, type HandicapPart } from './scorecardHeader';

export const ROUND_CARD_TEXT = {
  screenTitle: SCORECARD_TEXT.screenTitle,
  /** Skjermleserens navn på navneraden. */
  choices: 'Velg kortet du vil se',
  notFinished: 'Du ser kortene til de andre når runden er avsluttet.',
  notPlayer: 'Bare spillerne i runden ser kortene.',
  unsupported: 'Appen kan ikke vise kortene for denne runden.',
} as const;

/** «Kortet til Kari Nord», eller «Kortet til Lag 1 · Anna, Bjørn». */
export function roundCardHeading(name: string): string {
  return `Kortet til ${name}`;
}

/** «Byneset · Gul tee». `null` når banen og teen mangler. */
export function roundCardSubtitle(courseName: string | null, teeBoxName: string | null): string | null {
  const parts = [courseName, teeBoxName ? `${teeBoxName} tee` : null].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Linja over kortet, som på Vinterliga-kortet: «Resultat: 29 poeng ·
 * Banehandicap 16», eller «Resultat: 85 slag» i slagspill. Handicapdelen er
 * den samme som på spillerens eget kort. `null` uten slag og uten handicap.
 */
export function roundCardResultLine(opts: {
  totals: ScorecardGridTotals;
  points: boolean;
  handicapPart: HandicapPart | null;
}): string | null {
  const { totals } = opts;
  const result =
    totals.played === 0
      ? null
      : opts.points && totals.points != null
        ? `Resultat: ${formatSignedPoints(totals.points)} poeng`
        : `Resultat: ${totals.brutto} slag`;
  const handicap = opts.handicapPart ? capitalize(handicapPartText(opts.handicapPart)) : null;
  const parts = [result, handicap].filter((part): part is string => part != null);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * #3042 K16-1: brutto mot par for skjermleseren, med tavlas ord: «14 over
 * par», «2 under par», «På par». «+14» og «E» leses ellers som tegn.
 */
export function vsParSpoken(vsPar: number): string {
  if (vsPar === 0) return BOARD_TEXT.srEven;
  return formatMessage(vsPar > 0 ? BOARD_TEXT.srOverPar : BOARD_TEXT.srUnderPar, { count: Math.abs(vsPar) });
}

/** Raden på tavla som åpner kortet: «Se kortet til Kari». */
export function openRoundCardLabel(name: string): string {
  return `Se kortet til ${name}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
