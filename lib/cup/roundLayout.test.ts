import { describe, it, expect } from 'vitest';
import type { HoleRange } from '@/lib/scoring/holeSegment';
import { everyNthHole, newGame, newPart, type DraftGame } from './roundDraft';
import { layoutRound, type RoundLayout } from './roundLayout';

const own = (id: string, ...holes: HoleRange[]): DraftGame => ({
  ...newGame(id, 'singles', 18),
  parts: holes.map(newPart),
});
const h = (from: number, to = from): HoleRange => ({ from, to });
const text = ({ from, to }: HoleRange) => (from === to ? `${from}` : `${from}–${to}`);
const rowsOf = (layout: RoundLayout) => layout.rows.map(text);
const at = (layout: RoundLayout, gameId: string) =>
  layout.blocks.filter((b) => b.gameId === gameId).map((b) => [b.column, b.row, b.rowSpan]);

describe('layoutRound', () => {
  it('one match over the round: one row, no banner', () => {
    const layout = layoutRound([newGame('s', 'singles', 18)]);
    expect(layout).toEqual({
      banners: [],
      columns: 1,
      rows: [h(1, 18)],
      blocks: [{ gameId: 's', partIndex: 0, column: 0, row: 0, rowSpan: 1 }],
    });
  });

  it('games on the same holes stand side by side and share the rows', () => {
    const layout = layoutRound([newGame('b', 'bestBall', 9), newGame('s', 'singles', 9)]);
    expect(rowsOf(layout)).toEqual(['1–9', '10–18']);
    expect(at(layout, 'b')).toEqual([[0, 0, 1], [0, 1, 1]]);
    expect(at(layout, 's')).toEqual([[1, 0, 1], [1, 1, 1]]);
  });

  it('games on different holes share a column', () => {
    const layout = layoutRound([own('a', h(1, 6)), own('b', h(7, 12)), own('c', h(13, 18))]);
    expect(layout.columns).toBe(1);
    expect(rowsOf(layout)).toEqual(['1–6', '7–12', '13–18']);
  });

  it('two matches over the round and nothing else: side by side, not two banners', () => {
    const layout = layoutRound([newGame('b', 'bestBall', 18), newGame('s', 'singles', 18)]);
    expect(layout).toMatchObject({ banners: [], columns: 2 });
  });

  // The owner's drawing «Vanskeligst 2: mye på samme hull».
  it('the hardest setup: a banner, and a game keeps its column all the way down', () => {
    const layout = layoutRound([
      newGame('whole', 'bestBall', 18),
      { ...newGame('threes', 'bestBall', 3) },
      newGame('nines', 'singles', 9),
      newGame('sixes', 'singles', 6),
      own('odd', h(5), h(8), h(11), h(14), h(17)),
    ]);
    expect(layout.banners).toEqual(['whole']);
    expect(layout.columns).toBe(4);
    expect(rowsOf(layout).slice(0, 8)).toEqual(['1–3', '4', '5', '6', '7', '8', '9', '10']);
    expect(at(layout, 'nines')).toEqual([[1, 0, 7], [1, 7, 9]]);
    expect(at(layout, 'odd').map(([column, , span]) => [column, span])).toEqual(Array(5).fill([3, 1]));
  });

  it('holes nobody plays a match on still have a row', () => {
    const layout = layoutRound([own('s', h(4, 6))]);
    expect(rowsOf(layout)).toEqual(['1–3', '4–6', '7–18']);
    expect(at(layout, 's')).toEqual([[0, 1, 1]]);
  });

  it('every hole is in exactly one row, and every part covers its own holes', () => {
    const games = [own('a', ...everyNthHole(6)), own('b', h(2, 7), h(9), h(12, 18)), own('c', h(1), h(18))];
    const { rows, blocks } = layoutRound(games);
    expect(rows.flatMap((r) => Array.from({ length: r.to - r.from + 1 }, (_, i) => r.from + i))).toEqual(
      Array.from({ length: 18 }, (_, i) => i + 1),
    );
    for (const block of blocks) {
      const { holes } = games.find((g) => g.id === block.gameId)!.parts[block.partIndex];
      expect([rows[block.row].from, rows[block.row + block.rowSpan - 1].to]).toEqual([holes.from, holes.to]);
    }
  });

  it('no games: nothing to lay out', () => {
    expect(layoutRound([])).toEqual({ banners: [], columns: 0, rows: [], blocks: [] });
  });
});
