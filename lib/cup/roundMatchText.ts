import type { HoleRange } from '@/lib/scoring/holeSegment';
import { isFullRound } from '@/lib/scoring/holeSegment';

/**
 * What a match in a built cup round is called (#3174): «Best ball» and the
 * holes it counts. One home, for the label the database keeps and the words
 * the app shows. Norwegian only: the label is stored, like «Singel 1» is.
 */
const TYPE_LABEL: Readonly<Record<string, string>> = {
  singles_matchplay: 'Singel',
  fourball_matchplay: 'Best ball',
  best_ball: 'Best ball',
  greensome_matchplay: 'Greensome',
  foursomes_matchplay: 'Foursomes',
};

export function roundMatchTypeLabel(gameMode: string): string {
  return TYPE_LABEL[gameMode] ?? 'Match';
}

/** «hele runden», «hull 4–6» or «hull 5». */
export function holesText({ from, to }: HoleRange): string {
  if (isFullRound({ from, to })) return 'hele runden';
  return from === to ? `hull ${from}` : `hull ${from}–${to}`;
}

/** «Best ball · hull 4–6». */
export function roundMatchLabel(gameMode: string, holes: HoleRange): string {
  return `${roundMatchTypeLabel(gameMode)} · ${holesText(holes)}`;
}
