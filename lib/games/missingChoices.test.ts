import { describe, expect, it } from 'vitest';
import { computeLeaderboard } from '@/lib/scoring';
import type { BingoBangoBongoHoleInput, ScoringContext, WolfHoleChoice } from '@/lib/scoring/modes/types';
import { firstHoleToFix, missingChoices, missingChoicesMessage, type MissingChoices } from './missingChoices';

const NAMES = ['ada', 'bo', 'kari', 'dag'];
const hull = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Four players with strokes on `played`; the engine sees the holes `from`–`to`. */
function round(
  mode: 'wolf' | 'bingo_bango_bongo',
  opts: {
    from?: number;
    to?: number;
    played?: number[];
    wolfChoices?: WolfHoleChoice[];
    bingoBangoBongoHoles?: BingoBangoBongoHoleInput[];
    gross?: (userId: string, hole: number) => number;
  },
) {
  const holes = hull(opts.from ?? 1, opts.to ?? 18);
  const scores = (opts.played ?? holes).flatMap((holeNumber) =>
    NAMES.map((userId) => ({ userId, holeNumber, gross: opts.gross?.(userId, holeNumber) ?? 4 })),
  );
  const ctx = {
    game: {
      id: 'g',
      game_mode: mode,
      mode_config:
        mode === 'wolf'
          ? { kind: 'wolf', wolf_scoring: 'gross', wolf_rotation: 'catch_up' }
          : { kind: 'bingo_bango_bongo' },
    },
    players: NAMES.map((userId, i) => ({ userId, teamNumber: i + 1, flightNumber: 1, courseHandicap: 0 })),
    holes: holes.map((number) => ({ number, par: 4, strokeIndex: number })),
    scores,
    wolfChoices: opts.wolfChoices,
    bingoBangoBongoHoles: opts.bingoBangoBongoHoles,
  } as unknown as ScoringContext;
  return { result: computeLeaderboard(ctx), scores: scores.map((s) => ({ holeNumber: s.holeNumber, strokes: s.gross })) };
}

const lone = (holeNumber: number): WolfHoleChoice => ({
  holeNumber,
  wolfUserId: NAMES[(holeNumber - 1) % 4]!,
  choice: 'lone',
  partnerUserId: null,
});
const except = (holes: number[], ...skip: number[]) => holes.filter((h) => !skip.includes(h));
const numbers = (m: MissingChoices | null) => m?.holes.map((h) => h.holeNumber);

describe('missingChoices', () => {
  it('Wolf: strokes on all 18 and a choice on all but hole 5 → hole 5, with the wolf of the hole', () => {
    const r = round('wolf', { wolfChoices: except(hull(1, 18), 5).map(lone) });
    expect(missingChoices(r.result, r.scores)).toEqual({
      kind: 'wolf',
      holes: [{ holeNumber: 5, wolfUserId: 'ada' }],
    });
  });

  it('Wolf: on a hole the standings decide, the name is the engine’s, not the rotation’s', () => {
    // By turn hole 17 is Ada's. Kari loses every hole and is far enough behind
    // to get it instead.
    const r = round('wolf', {
      wolfChoices: except(hull(1, 18), 17).map(lone),
      gross: (userId) => (userId === 'kari' ? 9 : userId === 'ada' ? 3 : 5),
    });
    const row = r.result.kind === 'wolf' ? r.result.holes.find((h) => h.holeNumber === 17) : undefined;
    expect(row?.catchUp).toBe(true);
    expect(missingChoices(r.result, r.scores)?.holes).toEqual([
      { holeNumber: 17, wolfUserId: row?.wolfUserId },
    ]);
    expect(row?.wolfUserId).not.toBe('ada');
  });

  it('a hole without strokes is not mentioned: the question about strokes covers it', () => {
    const r = round('wolf', { played: except(hull(1, 18), 5), wolfChoices: except(hull(1, 18), 5).map(lone) });
    expect(missingChoices(r.result, r.scores)).toBeNull();
    // A row can stand with the stroke taken away again.
    expect(missingChoices(r.result, [...r.scores, { holeNumber: 5, strokes: null }])).toBeNull();
  });

  it('a choice on its way to the server counts as made', () => {
    const r = round('wolf', { wolfChoices: except(hull(1, 18), 5, 9).map(lone) });
    expect(numbers(missingChoices(r.result, r.scores, new Set([5])))).toEqual([9]);
  });

  it('nine holes: only the round’s own holes', () => {
    const r = round('wolf', { from: 10, to: 18, wolfChoices: except(hull(10, 18), 12).map(lone) });
    expect(numbers(missingChoices(r.result, [...r.scores, { holeNumber: 3, strokes: 4 }]))).toEqual([12]);
  });

  it('Bingo Bango Bongo: only holes where none of the three is given', () => {
    const none = { bingoUserId: null, bangoUserId: null, bongoUserId: null };
    const r = round('bingo_bango_bongo', {
      played: hull(1, 4),
      // 1: one of three. 2: a row where all are taken away. 3: no row. 4: all.
      bingoBangoBongoHoles: [
        { holeNumber: 1, ...none, bangoUserId: 'bo' },
        { holeNumber: 2, ...none },
        { holeNumber: 4, bingoUserId: 'ada', bangoUserId: 'ada', bongoUserId: 'bo' },
      ],
    });
    expect(missingChoices(r.result, r.scores)).toEqual({
      kind: 'bingo_bango_bongo',
      holes: [{ holeNumber: 2 }, { holeNumber: 3 }],
    });
  });

  it('says nothing without a result, and for a format without choices', () => {
    expect(missingChoices(null, [{ holeNumber: 1, strokes: 4 }])).toBeNull();
    const skins = { kind: 'skins', holes: [] } as unknown as Parameters<typeof missingChoices>[0];
    expect(missingChoices(skins, [{ holeNumber: 1, strokes: 4 }])).toBeNull();
  });
});

describe('firstHoleToFix', () => {
  const missing: MissingChoices = {
    kind: 'wolf',
    holes: [
      { holeNumber: 5, wolfUserId: 'kari' },
      { holeNumber: 6, wolfUserId: 'ola' },
    ],
  };

  it('is the hole where the reader is the wolf: nobody else can make the choice', () => {
    expect(firstHoleToFix(missing, 'ola', [])).toBe(6);
    expect(firstHoleToFix(missing, 'nina', [])).toBe(5);
    expect(firstHoleToFix({ kind: 'bingo_bango_bongo', holes: [{ holeNumber: 7 }, { holeNumber: 8 }] }, 'ola', [])).toBe(7);
  });

  it('is an earlier hole without strokes before that', () => {
    expect(firstHoleToFix(missing, 'ola', [3, 11])).toBe(3);
    expect(firstHoleToFix(missing, 'ola', [11])).toBe(6);
  });
});

describe('missingChoicesMessage', () => {
  const list = (items: readonly string[]) => items.join('+');
  const wolf = (...holes: number[]): MissingChoices => ({
    kind: 'wolf',
    holes: holes.map((holeNumber) => ({ holeNumber, wolfUserId: 'kari' })),
  });

  it('names the wolf only when it is one hole and the name is known', () => {
    expect(missingChoicesMessage(wolf(5), () => 'Kari', list)).toEqual({ key: 'wolfNamed', values: { holes: '5', name: 'Kari' } });
    expect(missingChoicesMessage(wolf(5), () => null, list)).toEqual({ key: 'wolf', values: { count: 1, holes: '5' } });
    expect(missingChoicesMessage(wolf(5, 9, 14), () => 'Kari', list)).toEqual({ key: 'wolf', values: { count: 3, holes: '5+9+14' } });
  });

  it('Bingo Bango Bongo has its own text', () => {
    expect(
      missingChoicesMessage({ kind: 'bingo_bango_bongo', holes: [{ holeNumber: 5 }] }, () => null, list),
    ).toEqual({ key: 'bingo', values: { count: 1, holes: '5' } });
  });
});
