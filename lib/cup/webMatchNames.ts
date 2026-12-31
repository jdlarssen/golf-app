import type { HoleRange } from '@/lib/scoring/holeSegment';
import { isFullRound } from '@/lib/scoring/holeSegment';
import { isRoundMatchType } from './roundBuild';
import { roundMatchLabel } from './roundMatchText';

type NamedMatch = { matchLabel: string | null; gameMode?: string; holes?: HoleRange };

type Say = (key: 'roundMatchName', values: { type: string; stretch: 'full' | 'one' | 'range'; from: number; to: number }) => string;

/**
 * The matches with their names in the reader's language (#3174). The database
 * keeps the name of a match in a cup round in Norwegian (`roundMatchLabel`), so
 * the web makes it again from the type and the holes. Every other match keeps
 * its own name: «Singel 2» has a number that is only in the stored one.
 */
export function withMatchNames<T extends NamedMatch>(matches: readonly T[], t: Say): T[] {
  return matches.map((match) => {
    const { matchLabel, gameMode, holes } = match;
    if (!gameMode || !holes || !isRoundMatchType(gameMode) || matchLabel !== roundMatchLabel(gameMode, holes)) return match;
    const stretch = isFullRound(holes) ? 'full' : holes.from === holes.to ? 'one' : 'range';
    return { ...match, matchLabel: t('roundMatchName', { type: gameMode, stretch, ...holes }) };
  });
}

/** The same for a whole cup, as the pages read it. */
export function withCupMatchNames<S extends { leaderboard: { matches: NamedMatch[] } }>(snapshot: S, t: Say): S {
  const { leaderboard } = snapshot;
  return { ...snapshot, leaderboard: { ...leaderboard, matches: withMatchNames(leaderboard.matches, t) } };
}
