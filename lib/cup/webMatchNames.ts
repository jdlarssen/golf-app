import type { HoleRange } from '@/lib/scoring/holeSegment';
import { isFullRound } from '@/lib/scoring/holeSegment';
import type { CupReportMatch, CupSideReportsResult } from './cupSideReports';
import { isRoundMatchType } from './roundBuild';
import { roundMatchLabel } from './roundMatchText';
import { roundGroupNumber } from './roundPlan';

type NamedMatch = { matchLabel: string | null; gameMode?: string; holes?: HoleRange; isRoundCard?: boolean };

type Say = (key: 'roundMatchName' | 'numberedSingles' | 'swap.otherGroup', values: Record<string, string | number>) => string;

function nameOf({ matchLabel, gameMode, holes, isRoundCard }: NamedMatch, t: Say): string | null {
  if (isRoundCard) {
    const n = roundGroupNumber(matchLabel);
    return n === null ? matchLabel : t('swap.otherGroup', { n });
  }
  const single = gameMode === 'singles_matchplay' ? /^Singel (\d+)$/.exec(matchLabel ?? '')?.[1] : undefined;
  if (single !== undefined) return t('numberedSingles', { n: single });
  if (!gameMode || !holes || !isRoundMatchType(gameMode) || matchLabel !== roundMatchLabel(gameMode, holes)) return matchLabel;
  const stretch = isFullRound(holes) ? 'full' : holes.from === holes.to ? 'one' : 'range';
  return t('roundMatchName', { type: gameMode, stretch, ...holes });
}

/**
 * The matches with their names in the reader's language (#3174). The database
 * keeps the name of a match in a cup round in Norwegian (`roundMatchLabel`), so
 * the web makes it again from the type and the holes. A group's scorecard gets
 * its name from the group's number, and «Singel 2» is «Singles 2». Every other
 * match keeps its own name.
 */
export function withMatchNames<T extends NamedMatch>(matches: readonly T[], t: Say): T[] {
  return matches.map((match) => ({ ...match, matchLabel: nameOf(match, t) }));
}

/** The same for a whole cup, as the pages read it. */
export function withCupMatchNames<S extends { leaderboard: { matches: NamedMatch[] }; roundCards: NamedMatch[] }>(
  snapshot: S,
  t: Say,
): S {
  const { leaderboard, roundCards } = snapshot;
  return {
    ...snapshot,
    leaderboard: { ...leaderboard, matches: withMatchNames(leaderboard.matches, t) },
    roundCards: withMatchNames(roundCards, t),
  };
}

/** The matches that reported a side award, with the names `withCupMatchNames` gave the cup. */
export function withReportNames(
  reports: CupSideReportsResult,
  cup: { leaderboard: { matches: readonly CupReportMatch[] }; roundCards: readonly CupReportMatch[] },
): CupSideReportsResult {
  if (reports === null || reports === 'failed') return reports;
  const names = new Map([...cup.leaderboard.matches, ...cup.roundCards].map((match) => [match.gameId, match.matchLabel]));
  const named = <T extends CupReportMatch>(matches: readonly T[]): T[] =>
    matches.map((match) => ({ ...match, matchLabel: names.get(match.gameId) ?? match.matchLabel }));
  return {
    slots: reports.slots.map((slot) => ({ ...slot, lines: named(slot.lines), missing: named(slot.missing) })),
    gir: reports.gir.map((gir) => ({ ...gir, missing: named(gir.missing) })),
  };
}
