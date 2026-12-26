import { describe, expect, it } from 'vitest';
import type { ShareCardModel, ShareCardRow } from '@/lib/games/buildShareCardData';
import { matchRows, medalOf, placementRows } from './shareCardRows';
import { headlineWordLines, keepGoldTogether, lineText, osloDate, type Word } from './shareCardHeadline';

// Type A (#2756): the card's rules, moved out of the PNG route so the app reads
// the same ones.

const row = (rank: number, name: string, value: number): ShareCardRow => ({
  rank,
  name,
  memberNames: [name],
  score: { kind: 'points', value },
  isSharer: false,
});

const model = (over: Partial<ShareCardModel>): ShareCardModel => ({
  band: 'placement',
  podium: [],
  winners: [],
  sharerStrip: null,
  match: null,
  sideTournaments: [],
  ...over,
});

describe('placementRows', () => {
  const podium = [row(1, 'Marte L.', 38), row(2, 'Jonas B.', 36), row(3, 'Sigrid A.', 34), row(4, 'Ola N.', 30)];

  // How many rows a format has is decided in `buildShareCardData`.
  it('gives every row of the podium, and gold to the winner', () => {
    const rows = placementRows(model({ podium, winners: [podium[0]] }), false);
    expect(rows.map((r) => [r.rank, r.name, r.figure, r.winner])).toEqual([
      [1, 'Marte L.', '38', true],
      [2, 'Jonas B.', '36', false],
      [3, 'Sigrid A.', '34', false],
      [4, 'Ola N.', '30', false],
    ]);
  });

  it('writes the figure the way the caller does (#3209)', () => {
    const half = [row(1, 'Selma L.', 7.5), row(2, 'Tuva M.', -0.5)];
    const figures = (format?: (n: number) => string) =>
      placementRows(model({ podium: half }), false, format).map((r) => r.figure);
    expect(figures()).toEqual(['7.5', '−0.5']);
    expect(figures((n) => String(n).replace('.', ','))).toEqual(['7,5', '−0,5']);
  });

  // #3209: the board shows «–» for all four then.
  it('nobody has a place when nobody won', () => {
    const rows = placementRows(model({ podium: ['A', 'B', 'C', 'D'].map((name) => row(1, name, 0)) }), false);
    expect(rows.map((r) => r.rank)).toEqual([null, null, null, null]);
  });

  it('a skins round nobody won has no gold, and keeps the places', () => {
    const rows = placementRows(model({ band: 'skins', podium: [row(1, 'A', 0), row(1, 'B', 0)], winners: [] }), false);
    expect(rows.map((r) => [r.rank, r.winner])).toEqual([[1, false], [1, false]]);
  });

  it('a league flight of four lists everyone, with no medallion and no gold (#2850)', () => {
    const rows = placementRows(model({ podium, winners: [podium[0]] }), true);
    expect(rows.map((r) => [r.rank, r.name, r.figure, r.winner])).toEqual([
      [null, 'Marte L.', '38', false],
      [null, 'Jonas B.', '36', false],
      [null, 'Sigrid A.', '34', false],
      [null, 'Ola N.', '30', false],
    ]);
  });

  it('a league round played alone has no medallion and no gold (#2712)', () => {
    const only = row(1, 'Siri S.', 34);
    const [one] = placementRows(model({ podium: [only], winners: [only] }), true);
    expect(one).toMatchObject({ rank: null, winner: false, figure: '34' });
  });
});

describe('matchRows — a minicup (#3199)', () => {
  const place = (rank: number | null, name: string) => ({ rank, name, memberNames: [name] });

  it('lists the four places, and only the winner is gold', () => {
    const cupPlaces = [place(1, 'Selma L.'), place(2, 'Tuva M.'), place(null, 'Even A.'), place(null, 'Aksel B.')];
    expect(matchRows(model({ band: 'matchplay', cupPlaces }))).toEqual([
      { rank: 1, name: 'Selma L.', figure: null, winner: true },
      { rank: 2, name: 'Tuva M.', figure: null, winner: false },
      { rank: null, name: 'Even A.', figure: null, winner: false },
      { rank: null, name: 'Aksel B.', figure: null, winner: false },
    ]);
  });

  it('in round 1 of a knockout the numbers are only the order in the ball, so there is no gold and no medal', () => {
    const cupPlaces = [place(1, 'Selma L.'), place(2, 'Tuva M.')];
    const rows = (cupBall: ShareCardModel['cupBall']) =>
      matchRows(model({ band: 'matchplay', cupPlaces, cupBall })).map((r) => [r.rank, r.winner, medalOf(r)]);
    expect(rows({ size: 8, round: 1, ball: 1 })).toEqual([[1, false, null], [2, false, null]]);
    expect(rows({ size: 8, round: 2, ball: 1 })).toEqual([[1, true, 'gold'], [2, false, 'silver']]);
  });
});

describe('matchRows', () => {
  it('gives the margin to the winning side only', () => {
    const rows = matchRows(
      model({
        band: 'matchplay',
        match: {
          headline: { kind: 'winner', winnerName: 'Anna M.', margin: '3&2' },
          sides: [
            { memberNames: ['Anna M.'], won: true, isSharer: false },
            { memberNames: ['Per L.'], won: false, isSharer: false },
          ],
        } as unknown as ShareCardModel['match'],
      }),
    );
    expect(rows.map((r) => [r.rank, r.name, r.figure, r.winner])).toEqual([
      [null, 'Anna M.', '3&2', true],
      [null, 'Per L.', null, false],
    ]);
  });

  it('no match gives no rows', () => {
    expect(matchRows(model({ band: 'matchplay' }))).toEqual([]);
  });
});

describe('the headline words', () => {
  const words: Word[] = [
    { text: 'Marte', gold: false },
    { text: 'vant', gold: false },
    { text: 'med', gold: false },
    { text: '38', gold: true },
    { text: 'poeng', gold: true },
  ];

  it('keeps the gold words together', () => {
    expect(keepGoldTogether(words).map((w) => w.text)).toEqual(['Marte', 'vant', 'med', '38 poeng']);
  });

  it('breaks a result headline before its preposition', () => {
    const lines = headlineWordLines(words, { kind: 'won', names: ['Marte'], result: { kind: 'points', value: 38 } });
    expect(lineText(lines)).toBe('Marte vant\nmed 38 poeng');
  });

  it('runs other headlines as one block', () => {
    const lines = headlineWordLines([{ text: 'Godkjent', gold: false }], { kind: 'approved' });
    expect(lineText(lines)).toBe('Godkjent');
  });
});

describe('osloDate', () => {
  it('gives the Oslo date, also just after midnight there', () => {
    expect(osloDate('2026-09-26T22:30:00.000Z', 'nb-NO')).toBe('27. september');
  });

  it('leaves out a missing or unreadable date', () => {
    expect(osloDate(null, 'nb-NO')).toBeNull();
    expect(osloDate(undefined, 'nb-NO')).toBeNull();
    expect(osloDate('ikke en dato', 'nb-NO')).toBeNull();
  });
});
