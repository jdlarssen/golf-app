import type { HoleRange } from '@/lib/scoring/holeSegment';
import { isFullRound } from '@/lib/scoring/holeSegment';
import { holesOverlap, type DraftGame } from './roundDraft';

/**
 * Where the games of a cup round stand on the setup screen (#3174, drawing E).
 *
 * The holes run down the screen, and neighbouring holes with the same games
 * share a row. Games on the same holes stand side by side. A match over all 18
 * holes gets its own line on top when there are other matches too: as a block
 * it would only stretch along everything else.
 *
 * Pure: which rows and columns there are, not how many points they take.
 */

/** One part of a game: `rowSpan` rows down from `row`. */
export type LayoutBlock = { gameId: string; partIndex: number; column: number; row: number; rowSpan: number };

export type RoundLayout = {
  /** The games on the line above the holes. */
  banners: string[];
  columns: number;
  rows: HoleRange[];
  blocks: LayoutBlock[];
};

type Laid = Pick<DraftGame, 'id' | 'parts'>;

/** Games that never share a hole stand together; each game takes the first place with room. */
export function gamesByColumn<G extends Laid>(games: readonly G[]): G[][] {
  const columns: G[][] = [];
  for (const game of games) {
    const free = columns.find((column) =>
      column.every((other) => other.parts.every((a) => game.parts.every((b) => !holesOverlap(a.holes, b.holes)))),
    );
    if (free) free.push(game);
    else columns.push([game]);
  }
  return columns;
}

const isWholeRound = (game: Laid) => game.parts.length === 1 && isFullRound(game.parts[0].holes);

export function layoutRound(games: readonly Laid[]): RoundLayout {
  const split = games.some((game) => !isWholeRound(game));
  const banners = split ? games.filter(isWholeRound).map((game) => game.id) : [];
  const laid = split ? games.filter((game) => !isWholeRound(game)) : games;
  if (laid.length === 0) return { banners, columns: 0, rows: [], blocks: [] };

  // A game keeps one column all the way down.
  const columns = gamesByColumn(laid);

  const starts = new Set([1]);
  for (const { holes } of laid.flatMap((game) => game.parts)) {
    starts.add(holes.from);
    if (holes.to < 18) starts.add(holes.to + 1);
  }
  const from = [...starts].sort((a, b) => a - b);
  const rows = from.map((start, i): HoleRange => ({ from: start, to: (from[i + 1] ?? 19) - 1 }));

  const blocks = laid.flatMap((game) => {
    const column = columns.findIndex((own) => own.includes(game));
    return game.parts.map(({ holes }, partIndex): LayoutBlock => {
      const row = rows.findIndex((r) => r.from === holes.from);
      const last = rows.findIndex((r) => r.to === holes.to);
      return { gameId: game.id, partIndex, column, row, rowSpan: last - row + 1 };
    });
  });
  return { banners, columns: columns.length, rows, blocks };
}
