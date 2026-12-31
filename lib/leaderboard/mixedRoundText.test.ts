// Type A: which sentence a round of Byttelag gets, with the real texts.
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import no from '@/messages/no.json';
import {
  buildMixedRoundConfig,
  MIXED_ROUND_READY_SETUPS,
  type MixedRoundConfig,
  type MixedRoundPart,
} from '@/lib/games/mixedRound';
import { computeMixedRound, type MixedRoundResult } from '@/lib/scoring/modes/mixedRound';
import {
  holeList,
  holesMissingFor,
  missingScoresText,
  mixedRoundBoard,
  mixedRoundHoleLine,
  mixedRoundHomeLine,
  mixedRoundMissingScoreHint,
  mixedRoundSeatLine,
  openHoleNotes,
  pointsAfterWithdrawal,
  withdrawalText,
  type MixedRoundT,
  type RoundToLeave,
} from './mixedRoundText';

const NAMES: Record<string, string> = { s: 'Selma', a: 'Aksel', t: 'Tuva', e: 'Even' };
const IDS = ['s', 'a', 't', 'e'] as const;
type Id = (typeof IDS)[number];

const rawT = createTranslator({ locale: 'no', messages: no, namespace: 'mixedRound' }) as unknown as MixedRoundT;
const rawTEn = createTranslator({ locale: 'en', messages: en, namespace: 'mixedRound' }) as unknown as MixedRoundT;
/** The sentences with plain spaces. One test below looks at the ones that do not break. */
const plain = (from: MixedRoundT): MixedRoundT => (key, values) => from(key, values).replaceAll('\u00a0', ' ');
const t = plain(rawT);
const tEn = plain(rawTEn);
const text = { t, nameOf: (id: string) => NAMES[id] };
const textEn = { ...text, t: tEn };

type Line = (number | null)[];
type Card = Record<number, Line>;
/** The hole goes to these seats: they have 3, the others 4. */
const won = (...seats: number[]): Line => [1, 2, 3, 4].map((seat) => (seats.includes(seat) ? 3 : 4));
const LEVEL: Line = [4, 4, 4, 4];

const bestBall = (from: number, to: number, fields: object = {}) =>
  ({ from, to, game: 'best_ball', pairing: '12-34', per: 'hole', points: 1, ...fields }) as MixedRoundPart;
const singles = (from: number, to: number, fields: object = {}) =>
  ({ from, to, game: 'singles', pairing: '12-34', per: 'hole', tie: 'none', points: 1, ...fields }) as MixedRoundPart;
const all = (from: number, to: number, fields: object = {}) =>
  ({ from, to, game: 'all', per: 'hole', tie: 'none', points: 1, ...fields }) as MixedRoundPart;

function play(
  setup: MixedRoundPart[] | MixedRoundConfig,
  card: Card = {},
  given: { withdrawn?: Id[]; config?: Partial<MixedRoundConfig>; handicaps?: number[] } = {},
): MixedRoundResult {
  const config = Array.isArray(setup) ? buildMixedRoundConfig({ parts: setup, ...given.config }) : setup;
  return computeMixedRound(config, {
    players: IDS.map((userId, i) => ({
      userId,
      teamNumber: i + 1,
      flightNumber: 1,
      courseHandicap: given.handicaps?.[i] ?? 0,
    })),
    holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
    scores: Object.entries(card).flatMap(([hole, line]) =>
      line.map((gross, i) => ({ userId: IDS[i], holeNumber: Number(hole), gross })),
    ),
    withdrawnUserIds: given.withdrawn ?? [],
  });
}

const nobody = () => false;
const everybody = () => true;
const holeLine = (result: MixedRoundResult, userId: Id, holeNumber: number, more: object = {}) =>
  mixedRoundHoleLine(result, { ...text, userId, holeNumber, standingsHidden: false, hasScore: nobody, ...more });
const seats = (result: MixedRoundResult, viewerId: Id, holeNumber: number, hasScore = nobody) =>
  IDS.map((userId) => mixedRoundSeatLine(result, { ...text, userId, viewerId, holeNumber, hasScore }));
const board = (
  result: MixedRoundResult,
  opts: { finished?: boolean; anyStrokes?: boolean } = {},
  words = text,
) => mixedRoundBoard(result, { ...words, finished: false, anyStrokes: true, ...opts });

/** The points in the row of a part, in seat order. */
const cellsOf = (result: MixedRoundResult, part: number, finished = false) =>
  board(result, { finished }).parts[part].cells.map((cell) => cell.points);

describe('the hole page: all 18 holes of the ready setups, seen by all four', () => {
  type Seen = Record<Id, [title: string, game: string]>;
  const teams = (partners: Record<Id, Id>): Seen =>
    Object.fromEntries(
      IDS.map((id) => {
        const others = IDS.filter((other) => other !== id && other !== partners[id]).map((o) => NAMES[o]);
        return [id, [`Du spiller med ${NAMES[partners[id]]}`, `Best ball mot ${others.join(' og ')}`]];
      }),
    ) as Seen;
  const T12 = teams({ s: 'a', a: 's', t: 'e', e: 't' });
  const T13 = teams({ s: 't', t: 's', a: 'e', e: 'a' });
  const T14 = teams({ s: 'e', e: 's', a: 't', t: 'a' });
  const everyone = Object.fromEntries(
    IDS.map((id) => [id, ['Alle mot alle', 'Laveste netto tar hullet']]),
  ) as Seen;
  const S14: Seen = {
    s: ['Du møter Even', 'Singel'],
    e: ['Du møter Selma', 'Singel'],
    a: ['Du møter Tuva', 'Singel'],
    t: ['Du møter Aksel', 'Singel'],
  };

  it.each<[keyof typeof MIXED_ROUND_READY_SETUPS, [number, number, Seen, [string, string] | null][]]>([
    [
      'six_six_six',
      [
        [1, 6, T12, ['Hull 7:', 'nye lag']],
        [7, 12, T13, ['Hull 13:', 'nye lag']],
        [13, 18, T14, null],
      ],
    ],
    [
      'three_by_six',
      [
        [1, 3, T12, ['Hull 4:', 'alle mot alle']],
        [4, 6, everyone, ['Hull 7:', 'best ball']],
        [7, 9, T13, ['Hull 10:', 'singler']],
        [10, 12, S14, ['Hull 13:', 'best ball']],
        [13, 15, T14, ['Hull 16:', 'alle mot alle']],
        [16, 18, everyone, null],
      ],
    ],
  ])('%s', (id, parts) => {
    const result = play(MIXED_ROUND_READY_SETUPS[id]);
    let holes = 0;
    for (const [from, to, seen, side] of parts) {
      for (let hole = from; hole <= to; hole += 1) {
        holes += 1;
        for (const player of IDS) {
          const [title, game] = seen[player];
          expect(holeLine(result, player, hole), `${player} on hole ${hole}`).toEqual({
            title,
            sub: `${game} · 1 poeng`,
            side,
          });
        }
      }
    }
    expect(holes).toBe(18);
  });

  it('says the new game when best ball goes on with the same teams', () => {
    expect(holeLine(play([bestBall(1, 9), bestBall(10, 18)]), 's', 1)?.side).toEqual(['Hull 10:', 'best ball']);
  });

  it('is empty for someone outside the round and for an unknown setup', () => {
    const outside = { ...text, userId: 'x', holeNumber: 1, standingsHidden: false, hasScore: nobody };
    expect(mixedRoundHoleLine(play([all(1, 18)]), outside)).toBeNull();
    const unknown = computeMixedRound({ kind: 'mixed_round' }, { players: [], holes: [], scores: [], withdrawnUserIds: [] });
    expect(holeLine(unknown, 's', 1)).toBeNull();
    expect(mixedRoundHomeLine(unknown, { t, userId: 's' })).toBeNull();
  });
});

describe('the hole page: what the hole gives', () => {
  const carry = [bestBall(1, 3), all(4, 18, { tie: 'carry' })];

  it('says how many points were moved here and from which holes', () => {
    expect(holeLine(play(carry, { 4: LEVEL }), 's', 5)?.sub).toBe('Laveste netto tar hullet · 2 poeng, 1 fra hull 4');
    const two = play(carry, { 4: LEVEL, 5: LEVEL });
    expect(holeLine(two, 's', 6)?.sub).toBe('Laveste netto tar hullet · 3 poeng, 2 fra hull 4–5');
    const opts = { ...textEn, userId: 's', standingsHidden: false, hasScore: nobody };
    expect(mixedRoundHoleLine(play(carry, { 4: LEVEL }), { ...opts, holeNumber: 5 })?.sub).toBe(
      'Lowest net wins the hole · 2 points, 1 from hole 4',
    );
    expect(mixedRoundHoleLine(two, { ...opts, holeNumber: 6 })?.sub).toBe(
      'Lowest net wins the hole · 3 points, 2 from holes 4–5',
    );
  });

  it('says only its own while the hole before is open', () => {
    const result = play(carry, { 4: LEVEL });
    expect(result.holes[5].carriedPoints).toBeNull();
    expect(holeLine(result, 's', 6)?.sub).toBe('Laveste netto tar hullet · 1 poeng');
  });

  it('says only its own while the standings are hidden', () => {
    expect(holeLine(play(carry, { 4: LEVEL }), 's', 5, { standingsHidden: true })?.sub).toBe('Laveste netto tar hullet · 1 poeng');
  });

  it('counts the moved points from the last hole that was not level, and never from another part', () => {
    const open = play([bestBall(1, 3), all(4, 9, { tie: 'carry' }), bestBall(10, 18)], { 4: LEVEL, 6: LEVEL });
    expect(holeLine(open, 's', 7)?.sub).toBe('Laveste netto tar hullet · 2 poeng, 1 fra hull 6');
    const parts = [all(1, 3, { tie: 'carry' }), all(4, 6, { tie: 'carry' }), bestBall(7, 18)];
    expect(holeLine(play(parts, { 3: LEVEL, 4: LEVEL }), 's', 5)?.sub).toBe(
      'Laveste netto tar hullet · 2 poeng, 1 fra hull 4',
    );
  });

  it('keeps the number and its word on the same line', () => {
    const sub = (result: MixedRoundResult, holeNumber: number, words: MixedRoundT) =>
      holeLine(result, 's', holeNumber, { t: words })?.sub;
    const moved = play(carry, { 4: LEVEL });
    expect(sub(moved, 5, rawT)).toContain('2\u00a0poeng, 1 fra hull\u00a04');
    expect(sub(moved, 5, rawTEn)).toContain('2\u00a0points, 1 from hole\u00a04');
    const sum = play([bestBall(1, 9, { per: 'part' }), bestBall(10, 18)]);
    expect(sub(sum, 1, rawT)).toContain('1\u00a0poeng for hull\u00a01–9');
    expect(sub(sum, 1, rawTEn)).toContain('1\u00a0point for holes\u00a01–9');
  });

  it('says what is new when singles go on', () => {
    const side = (pairing: string) =>
      holeLine(play([singles(1, 9), singles(10, 18, { pairing })]), 's', 1)?.side;
    expect(side('13-24')).toEqual(['Hull 10:', 'ny motstander']);
    expect(side('12-34')).toEqual(['Hull 10:', 'singler']);
  });

  it('puts one sum for the part on a line of its own', () => {
    const result = play([bestBall(1, 9, { per: 'part' }), singles(10, 18, { per: 'part', points: 2 })]);
    expect(holeLine(result, 's', 3)?.sub).toBe('Best ball mot Tuva og Even\n1 poeng for hull 1–9');
    expect(holeLine(result, 's', 10)?.sub).toBe('Singel\n2 poeng for hull 10–18');
  });

  it('says score instead of net without handicap', () => {
    expect(holeLine(play([all(1, 18)], {}, { config: { scoring: 'gross' } }), 's', 1)?.sub).toBe(
      'Laveste score tar hullet · 1 poeng',
    );
  });

  it.each(['hole', 'part'] as const)('says a hole gives nothing after a withdrawal, per %s', (per) => {
    const result = play([all(1, 18, { per })], { 1: won(1), 2: [4, 4, 4, null] }, {
      withdrawn: ['e'],
      config: { withdrawal: 'stop' },
    });
    expect(result.holes[2].matches[0].contest.status).toBe('none');
    expect(holeLine(result, 's', 3)).toEqual({
      title: 'Alle mot alle',
      sub: 'Hullet gir ingen poeng.',
      side: null,
    });
  });
});

describe('the hole page after a withdrawal, when the others play on', () => {
  const after = (part: MixedRoundPart, withdrawn: Id[]) =>
    play([part], { 1: won(1) }, { withdrawn, config: { withdrawal: 'play_on' } });
  const T12 = bestBall(1, 18);
  const S12 = singles(1, 18);

  it.each<[string, MixedRoundPart, Id[], string, string]>([
    ['the partner', T12, ['a'], 'Du spiller alene', 'Best ball mot Tuva og Even · 1 poeng'],
    ['one opponent in best ball', T12, ['e'], 'Du spiller med Aksel', 'Best ball mot Tuva · 1 poeng'],
    ['both opponents in best ball', T12, ['t', 'e'], 'Du spiller med Aksel', 'Tuva og Even har trukket seg · 1 poeng'],
    ['the opponent in singles', S12, ['a'], 'Aksel har trukket seg', 'Singel · 1 poeng'],
    ['a player in the other singles', S12, ['e'], 'Du møter Aksel', 'Singel · 1 poeng'],
  ])('%s', (_name, part, withdrawn, title, sub) => {
    expect(holeLine(after(part, withdrawn), 's', 10)).toMatchObject({ title, sub });
  });

  it('a hole the withdrawn player has a score on reads as before', () => {
    expect(holeLine(after(T12, ['a']), 's', 1, { hasScore: everybody })?.title).toBe('Du spiller med Aksel');
    expect(holeLine(after(S12, ['a']), 's', 1, { hasScore: everybody })?.title).toBe('Du møter Aksel');
    expect(seats(after(S12, ['a']), 's', 1, everybody)[1]).toBe('Møter deg');
  });

  it('the rows: nobody meets a player who is out, and the strokes stand', () => {
    const result = play([S12], {}, { withdrawn: ['a'], handicaps: [10, 0, 0, 0], config: { withdrawal: 'play_on' } });
    expect(seats(result, 's', 10)).toEqual(['Får 1 slag', null, 'Møter Even', 'Møter Tuva']);
  });

  it('English has one and several', () => {
    const title = (part: MixedRoundPart, withdrawn: Id[]) => holeLine(after(part, withdrawn), 's', 10, { t: tEn });
    expect(title(S12, ['a'])?.title).toBe('Aksel has withdrawn');
    expect(title(T12, ['a'])?.title).toBe('You play alone');
    expect(tEn('hasWithdrawn', { names: 'Tuva and Even', count: 2 })).toBe('Tuva and Even have withdrawn');
  });
});

describe('the rows on the hole page', () => {
  // Even gets one stroke on hole 1.
  const handicaps = [0, 0, 0, 1];

  it('best ball: the partner is named, and strokes for everyone', () => {
    const result = play([bestBall(1, 18, { pairing: '14-23' })], {}, { handicaps });
    expect(seats(result, 's', 1)).toEqual([null, null, null, 'På laget ditt · får 1 slag']);
    expect(seats(result, 'a', 1)).toEqual([null, null, 'På laget ditt', 'Får 1 slag']);
  });

  it('singles: who meets whom, with «deg» for the reader', () => {
    const result = play([singles(1, 18, { pairing: '14-23' })], {}, { handicaps });
    expect(seats(result, 's', 1)).toEqual(['Møter Even', 'Møter Tuva', 'Møter Aksel', 'Møter deg · får 1 slag']);
    expect(seats(result, 'e', 2)).toEqual(['Møter deg', 'Møter Tuva', 'Møter Aksel', 'Møter Selma']);
  });

  it('all against all: only the strokes', () => {
    expect(seats(play([all(1, 18)], {}, { handicaps }), 's', 1)).toEqual([null, null, null, 'Får 1 slag']);
  });

  it('English writes one stroke and several', () => {
    const line = (strokes: number) =>
      mixedRoundSeatLine(play([all(1, 18)], {}, { handicaps: [0, 0, 0, strokes] }), {
        ...textEn, userId: 'e', viewerId: 's', holeNumber: 1, hasScore: nobody,
      });
    expect([line(1), line(19)]).toEqual(['Gets 1 stroke', 'Gets 2 strokes']);
  });
});

describe('the hint about a missing score', () => {
  const hint = (parts: MixedRoundPart[], line: Line, userId: Id = 's') =>
    mixedRoundMissingScoreHint(play(parts, { 1: line }), {
      t, userId, holeNumber: 1, hasScore: (id) => line[IDS.indexOf(id as Id)] !== null,
    });
  const words = (who: string) => `Hullet teller når ${who} har score. Plukket du opp ballen, før scoren du ville fått.`;

  it.each<[string, MixedRoundPart[], Line, string | null]>([
    ['one is missing in all against all', [all(1, 18)], [4, 4, 4, null], words('alle')],
    ['nobody has a score', [all(1, 18)], [null, null, null, null], null],
    ['everyone has a score', [all(1, 18)], LEVEL, null],
    ['your own singles is missing one', [singles(1, 18)], [4, null, 4, 4], words('begge')],
    ['only the other singles is missing one', [singles(1, 18)], [4, 4, 4, null], null],
    ['your own singles has none', [singles(1, 18)], [null, null, 4, 4], null],
    ['best ball', [bestBall(1, 18)], [4, 4, null, null], null],
  ])('%s', (_name, parts, line, expected) => {
    expect(hint(parts, line)).toBe(expected);
  });
});

describe('the hint when the one without a score has withdrawn', () => {
  // Even entered hole 5–12 and withdrew, so nobody can enter the score.
  const hint = (setup: MixedRoundPart[], holeNumber: number, line: Line) =>
    mixedRoundMissingScoreHint(
      play(setup, { [holeNumber]: line, 12: LEVEL }, { withdrawn: ['e'], config: { withdrawal: 'stop' } }),
      { t, userId: 's', holeNumber, hasScore: (id) => line[IDS.indexOf(id as Id)] !== null },
    );
  const meetsEven = [singles(1, 18, { pairing: '14-23' })];

  it.each<[string, MixedRoundPart[], number, Line, boolean]>([
    ['all against all: the three others have a score', [all(1, 18)], 4, [4, 4, 4, null], false],
    ['singles: you have a score', meetsEven, 11, [4, 4, 4, null], false],
    ['Tuva is still in and lacks one too', [all(1, 18)], 4, [4, 4, null, null], true],
  ])('%s', (_name, setup, holeNumber, line, said) => {
    expect(hint(setup, holeNumber, line) !== null).toBe(said);
  });
});

describe('the Home card', () => {
  const home = (result: MixedRoundResult, userId: Id, words = t) => mixedRoundHomeLine(result, { t: words, userId });

  it('says the place, the players and the points', () => {
    const result = play([all(1, 18)], { 1: won(1), 2: won(1), 3: won(2) });
    expect(home(result, 's')).toEqual({ title: '1. plass', sub: 'av 4 spillere\n2 poeng etter 3 hull' });
    expect(home(result, 't')).toEqual({ title: 'Delt 3. plass', sub: 'av 4 spillere\n0 poeng etter 3 hull' });
    expect(home(play([all(1, 18)], { 1: won(1) }), 's', tEn)).toEqual({
      title: '1st place',
      sub: 'of 4 players\n1 point after 1 hole',
    });
  });

  it('writes a half the way the language does', () => {
    const result = play([singles(1, 18, { tie: 'half' })], { 1: LEVEL });
    expect(home(result, 's')?.sub).toBe('av 4 spillere\n0,5 poeng etter 1 hull');
    expect(home(result, 's', tEn)?.sub).toBe('of 4 players\n0.5 points after 1 hole');
  });

  it('is empty before a hole is counted, while all have 0, and for a withdrawn player', () => {
    expect(home(play([all(1, 18)]), 's')).toBeNull();
    expect(home(play([all(1, 18)], { 1: LEVEL }), 's')).toBeNull();
    const without = play([all(1, 18)], { 1: won(1) }, { withdrawn: ['e'] });
    expect(home(without, 'e')).toBeNull();
    expect(home(without, 's')?.sub).toBe('av 3 spillere\n1 poeng etter 1 hull');
    const alone = play([all(1, 18)], { 1: won(1) }, { withdrawn: ['a', 't', 'e'] });
    expect(home(alone, 's')?.sub).toBe('av 1 spiller\n1 poeng etter 1 hull');
  });

  it('is empty when only a withdrawn player has points', () => {
    const result = play([all(1, 18)], { 1: won(4) }, { withdrawn: ['e'] });
    expect(board(result).players.map((p) => p.rank)).toEqual([null, null, null]);
    expect(home(result, 's')).toBeNull();
  });
});

describe('the board: the places', () => {
  it('has the place, the name and the points, and a sentence for a screen reader', () => {
    // Tuva and Even halve both holes; Selma wins the first from Aksel.
    const result = play([singles(1, 18, { tie: 'half' })], { 1: won(1), 2: LEVEL });
    const { after, players } = board(result);
    expect(after).toBe('Etter 2 hull');
    expect(players).toEqual([
      { userId: 's', name: 'Selma', rank: 1, points: '1,5', label: '1. plass. Selma, 1,5 poeng' },
      { userId: 't', name: 'Tuva', rank: 2, points: '1', label: 'Delt 2. plass. Tuva, 1 poeng' },
      { userId: 'e', name: 'Even', rank: 2, points: '1', label: 'Delt 2. plass. Even, 1 poeng' },
      { userId: 'a', name: 'Aksel', rank: 4, points: '0,5', label: '4. plass. Aksel, 0,5 poeng' },
    ]);
    expect(board(result, {}, textEn).players.map((p) => p.label.split('.')[0])).toEqual([
      '1st place',
      'Tied for 2nd place',
      'Tied for 2nd place',
      '4th place',
    ]);
    expect(board(result, {}, textEn).players[0]).toMatchObject({ points: '1.5', label: '1st place. Selma, 1.5 points' });
  });

  it('writes 7.5 with a comma in Norwegian and a dot in English', () => {
    const card = { ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [n, won(1)])), 8: LEVEL };
    const result = play([singles(1, 18, { tie: 'half' })], card);
    expect(board(result).players[0].points).toBe('7,5');
    expect(board(result, {}, textEn).players[0].points).toBe('7.5');
  });

  it('gives nobody a place while all have 0', () => {
    const { players } = board(play([all(1, 18)], { 1: LEVEL }));
    expect(players.map((p) => [p.rank, p.points, p.label])).toEqual(
      IDS.map((id) => [null, '0', `${NAMES[id]}, 0 poeng`]),
    );
  });

  it('puts a withdrawn player by themselves, with the points and no place', () => {
    const result = play([all(1, 18)], { 1: won(4), 2: won(1) }, { withdrawn: ['e'] });
    const { players, withdrawn } = board(result);
    expect(players.map((p) => p.userId)).toEqual(['s', 'a', 't']);
    expect(withdrawn).toEqual([{ userId: 'e', name: 'Even', rank: null, points: '1', label: 'Even, 1 poeng' }]);
  });

  it('says that no hole is played, but not once there are strokes', () => {
    expect(board(play([all(1, 18)]), { anyStrokes: false }).after).toBe('Ingen hull er spilt ennå');
    expect(board(play([all(1, 18)], { 1: [4, null, null, null] })).after).toBeNull();
  });
});

describe('the board: how the points were won', () => {
  it('has the names in seat order, and a row for each part that has started', () => {
    const result = play([bestBall(1, 3), all(4, 6), singles(7, 18)], { 1: won(3, 4), 2: LEVEL, 3: LEVEL, 4: won(4) });
    const { columns, parts } = board(result);
    expect(columns.map((c) => c.name)).toEqual(['Selma', 'Aksel', 'Tuva', 'Even']);
    expect(parts).toEqual([
      {
        holes: '1–3',
        game: 'Best ball',
        cells: [
          { userId: 's', points: '–' },
          { userId: 'a', points: '–' },
          { userId: 't', points: '1' },
          { userId: 'e', points: '1' },
        ],
        notes: [],
        label: 'Hull 1–3, Best ball. Selma 0, Aksel 0, Tuva 1, Even 1',
      },
      expect.objectContaining({ holes: '4–6', game: 'Alle mot alle', notes: [] }),
    ]);
  });

  it('writes a part of one hole without a range', () => {
    const parts = [bestBall(1, 8), all(9, 9), bestBall(10, 18)];
    const row = board(play(parts, { 9: won(1) }), {}, textEn).parts[0];
    expect(row).toMatchObject({ holes: '9', label: 'Hole 9, All against all. Selma 1, Aksel 0, Tuva 0, Even 0' });
  });

  describe('a part with one sum that is still going', () => {
    const sum = (part: MixedRoundPart, card: Card, words = text) =>
      board(play([part, bestBall(part.to + 1, 18)], card), {}, words).parts[0];

    it.each<[string, MixedRoundPart, Card, string[], string[]]>([
      [
        'best ball with leaders', bestBall(1, 6, { per: 'part' }), { 1: won(1, 2), 2: LEVEL },
        ['Selma og Aksel leder med 1 hull. 4 hull igjen.'],
        ['Selma and Aksel lead by 1 hole. 4 holes left.'],
      ],
      [
        'best ball level', bestBall(1, 3, { per: 'part' }), { 1: won(1, 2), 2: won(3, 4) },
        ['Lagene står likt. 1 hull igjen.'],
        ['The teams are level. 1 hole left.'],
      ],
      [
        'all with one leader', all(1, 6, { per: 'part' }), { 1: won(1), 2: won(1), 3: LEVEL },
        ['Selma leder med 2 hull. 3 hull igjen.'],
        ['Selma leads by 2 holes. 3 holes left.'],
      ],
      [
        'all with two leaders', all(1, 6, { per: 'part' }), { 1: won(1), 2: won(3) },
        ['Selma og Tuva deler ledelsen. 4 hull igjen.'],
        ['Selma and Tuva share the lead. 4 holes left.'],
      ],
      [
        'all with everyone level', all(1, 6, { per: 'part' }), { 1: LEVEL },
        ['Alle står likt. 5 hull igjen.'],
        ['Everyone is level. 5 holes left.'],
      ],
      [
        'two singles', singles(1, 6, { per: 'part' }), { 1: won(2), 2: LEVEL },
        ['Aksel leder med 1 hull mot Selma. 4 hull igjen.', 'Tuva og Even står likt. 4 hull igjen.'],
        ['Aksel leads Selma by 1 hole. 4 holes left.', 'Tuva and Even are level. 4 holes left.'],
      ],
    ])('%s', (_name, part, card, norwegian, english) => {
      const row = sum(part, card);
      expect(row.notes).toEqual(norwegian);
      expect(row.cells.every((cell) => cell.points === null)).toBe(true);
      expect(sum(part, card, textEn).notes).toEqual(english);
    });

    it('shows the points of the singles that is decided, and the sentence for the other', () => {
      const row = sum(singles(1, 3, { per: 'part' }), { 1: won(1), 2: won(1) });
      expect(row.cells.map((c) => c.points)).toEqual(['1', '–', null, null]);
      expect(row.notes).toEqual(['Tuva og Even står likt. 1 hull igjen.']);
      expect(row.label).toBe('Hull 1–3, Singler. Selma 1, Aksel 0. Tuva og Even står likt. 1 hull igjen');
    });

    it('is over when the round is finished: no leader and no hole left', () => {
      const parts = [bestBall(1, 6, { per: 'part' }), bestBall(7, 18)];
      const row = board(play(parts, { 1: won(1, 2) }), { finished: true }).parts[0];
      expect(row.notes).toEqual(['Ingen fikk poeng i denne delen.']);
      expect(row.cells.map((c) => c.points)).toEqual(['–', '–', '–', '–']);
    });
  });

  describe('a part that is over without points', () => {
    const NOTE = ['Ingen fikk poeng i denne delen.'];
    const parts = (per: string) => [all(1, 2, { per }), bestBall(3, 18)];

    it.each(['hole', 'part'])('every hole level, per %s', (per) => {
      const result = play(parts(per), { 1: LEVEL, 2: LEVEL });
      expect(board(result).parts[0].notes).toEqual(NOTE);
      expect(cellsOf(result, 0)).toEqual(['–', '–', '–', '–']);
    });

    it.each(['hole', 'part'])('a hole without a score, per %s: said when the round is over', (per) => {
      const result = play(parts(per), { 1: LEVEL, 2: [4, 4, 4, null] });
      expect(board(result).parts[0].notes).not.toEqual(NOTE);
      expect(board(result, { finished: true }).parts[0].notes).toEqual(NOTE);
    });

    it.each(['hole', 'part'])('a withdrawal took the points off, per %s', (per) => {
      const result = play(parts(per), { 1: [4, 4, 4, null] }, { withdrawn: ['e'], config: { withdrawal: 'stop' } });
      expect(board(result).parts[0].notes).toEqual(NOTE);
    });

    it('one sum that cannot be given any more, though a hole is left', () => {
      const sum = [all(1, 9, { per: 'part' }), bestBall(10, 18)];
      const card = { 1: won(1), 2: [4, 4, 4, null], 3: won(1), 4: won(1) };
      const result = play(sum, card, { withdrawn: ['e'], config: { withdrawal: 'stop' } });
      expect(board(result).parts[0].notes).toEqual(NOTE);
      expect(cellsOf(result, 0)).toEqual(['–', '–', '–', '–']);
    });

    it('is not said while a hole can still give points', () => {
      expect(board(play(parts('hole'), { 1: LEVEL })).parts[0].notes).toEqual([]);
    });
  });
});

describe('holes without a score', () => {
  const parts = [all(1, 18)];
  const card = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, won(1)])) as Card;

  it('says the open holes the players have gone past', () => {
    expect(board(play(parts, card)).missing).toBeNull();
    const result = play(parts, { ...card, 7: [3, 4, 4, null] });
    expect(board(result).missing).toBe('Hull 7 mangler score og teller ikke.');
    expect(board(result, {}, textEn).missing).toBe('Hole 7 is missing a score and does not count.');
  });

  it('says all of them when the round is finished', () => {
    const result = play(parts, { ...card, 7: [3, 4, 4, null] });
    expect(board(result, { finished: true }).missing).toBe('Hull 7 og 13–18 mangler score og teller ikke.');
    expect(board(result, { finished: true }, textEn).missing).toBe(
      'Holes 7 and 13–18 are missing a score and do not count.',
    );
  });

  it('says when only one of the singles lacks a score', () => {
    const before = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, LEVEL]));
    const three = play(MIXED_ROUND_READY_SETUPS.three_by_six, { ...before, 11: [3, 4, null, 4], 12: LEVEL });
    const line = 'Hull 11 mangler score i én av singlene og teller ikke der.';
    expect(board(three).missing).toBe(line);
    expect(board(three, { finished: true }).missing).toBe(`Hull 13–18 mangler score og teller ikke. ${line}`);
    const both = [singles(1, 18)];
    expect(board(play(both, { 1: [4, null, 4, null], 2: LEVEL })).missing).toBe('Hull 1 mangler score og teller ikke.');
    const mixed = play(both, { 1: [4, null, 4, null], 2: [3, 4, 4, null], 3: [3, 4, 4, null], 4: LEVEL });
    expect(board(mixed).missing).toBe(
      'Hull 1 mangler score og teller ikke. Hull 2–3 mangler score i én av singlene og teller ikke der.',
    );
    expect(board(mixed, {}, textEn).missing).toBe(
      'Hole 1 is missing a score and does not count. Holes 2–3 are missing a score in one of the singles and do not count there.',
    );
  });

  it('leaves out holes a withdrawal took the points off', () => {
    const result = play(parts, { 1: won(1), 2: [4, 4, 4, null] }, { withdrawn: ['e'], config: { withdrawal: 'stop' } });
    expect(board(result, { finished: true }).missing).toBeNull();
  });

  it.each([
    [[7], '7'],
    [[4, 5], '4–5'],
    [[1, 3, 4, 5, 9], '1, 3–5 og 9'],
    [[], ''],
  ])('%j is «%s»', (holes, expected) => {
    expect(holeList(holes, t)).toBe(expected);
  });
});

describe('the dialogs when a player withdraws', () => {
  const scores = [
    ...[1, 2, 3, 5].map((holeNumber) => ({ userId: 's', holeNumber, gross: 4 })),
    { userId: 'e', holeNumber: 1, gross: 4 },
    // Removed again, so the hole counts as missing.
    { userId: 'e', holeNumber: 2, gross: null },
    { userId: 'e', holeNumber: 5, gross: 4 },
  ];

  it('finds the holes from 1 to the last one anybody has a score on', () => {
    expect(holesMissingFor(scores, 'e')).toEqual([2, 3, 4]);
    expect(holesMissingFor(scores, 's')).toEqual([4]);
    expect(holesMissingFor([], 's')).toEqual([]);
    expect(holesMissingFor([{ userId: 's', holeNumber: 6, gross: null }], 's')).toEqual([]);
  });

  it('names the player and the holes, in one or several', () => {
    expect(missingScoresText([2, 3, 4], 'Even', t)).toBe('Even mangler score på hull 2–4. Er de spilt, før scorene først.');
    expect(missingScoresText([4], null, t)).toBe('Du mangler score på hull 4. Er det spilt, før scoren først.');
    expect(missingScoresText([], 'Even', t)).toBeNull();
    // The card is locked, so the score cannot be entered as it is.
    expect(missingScoresText([7], 'Even', t, true)).toBe(
      'Even mangler score på hull 7, og kortet er levert. Er hullet spilt, åpne kortet og før scoren først.',
    );
    expect(missingScoresText([7, 8], 'Even', t, true)).toBe(
      'Even mangler score på hull 7–8, og kortet er levert. Er hullene spilt, åpne kortet og før scorene først.',
    );
    expect(missingScoresText([7], null, t, true)).toBe(
      'Du mangler score på hull 7, og kortet er levert. Er hullet spilt, må kortet åpnes før scoren kan føres.',
    );
    expect(missingScoresText([7], 'Even', tEn, true)).toBe(
      'Even has no score on hole 7, and the card is delivered. If the hole was played, open the card and enter the score first.',
    );
    expect(missingScoresText([2, 3], 'Even', tEn)).toBe(
      'Even has no score on holes 2–3. If they were played, enter the scores first.',
    );
    expect(missingScoresText([4], null, tEn)).toBe('You have no score on hole 4. If it was played, enter the score first.');
  });
});

describe('what a withdrawal does to the points', () => {
  const parts = [bestBall(1, 18)];
  const EVEN_PICKED_UP: Line = [4, 4, 3, null];
  /** Tuva and Even win hole 2, 5, 7 and 8. Even has no score after hole 6. */
  const card: Card = { 1: won(1), 2: won(4), 3: LEVEL, 4: won(2), 5: won(3), 6: LEVEL, 7: EVEN_PICKED_UP, 8: EVEN_PICKED_UP };
  const upTo = (last: number): Card => Object.fromEntries(Array.from({ length: last }, (_, i) => [i + 1, won(4)]));
  const scoresOf = (from: Card) =>
    Object.entries(from).flatMap(([hole, line]) =>
      line.map((gross, i) => ({ userId: IDS[i], holeNumber: Number(hole), gross })),
    );
  type Given = {
    withdrawal?: MixedRoundConfig['withdrawal'];
    withdrawn?: Id[];
    delivered?: Id[];
    setup?: MixedRoundPart[];
  };
  const roundOf = (
    from: Card | null,
    { withdrawal = 'play_on', withdrawn = [], delivered = [], setup = parts }: Given = {},
  ): RoundToLeave => ({
    scores: from && scoresOf(from),
    config: buildMixedRoundConfig({ parts: setup, withdrawal }),
    players: IDS.map((userId, i) => ({
      userId,
      seat: i + 1,
      withdrawn: withdrawn.includes(userId),
      delivered: delivered.includes(userId),
    })),
    score: (gone) => play(setup, from ?? {}, { withdrawn: gone as Id[], config: { withdrawal } }),
  });
  const points = (from: Card, id: Id, withdrawn: Id[], withdrawal: MixedRoundConfig['withdrawal'], setup = parts) =>
    play(setup, from, { withdrawn, config: { withdrawal } }).players.find((p) => p.userId === id)?.points;
  const says = (
    from: Card | null,
    { id = 'e', me = false, words = t, ending = false, ...given }: Given & {
      id?: Id; me?: boolean; words?: MixedRoundT; ending?: boolean;
    } = {},
  ) => pointsAfterWithdrawal(roundOf(from, given), { userId: id, name: me ? null : NAMES[id] }, words, { ending });

  it('the others play on: only the player loses the points after their last score', () => {
    expect([points(card, 'e', [], 'play_on'), points(card, 'e', ['e'], 'play_on')]).toEqual([4, 2]);
    expect([points(card, 't', [], 'play_on'), points(card, 't', ['e'], 'play_on')]).toEqual([4, 4]);
    expect(says(card)).toBe('Poengene til og med hull 6 står. Even får ingen poeng for hullene etter det.');
    expect(says(card, { me: true })).toBe('Poengene til og med hull 6 står. Du får ingen poeng for hullene etter det.');
    expect(says(card, { words: tEn })).toBe('The points through hole 6 stand. Even gets no points for the holes after that.');
    expect(says(card, { words: tEn, me: true })).toBe('The points through hole 6 stand. You get no points for the holes after that.');
  });

  it('the round stops: everybody loses the points after that hole', () => {
    expect([points(card, 'e', ['e'], 'stop'), points(card, 't', ['e'], 'stop')]).toEqual([2, 2]);
    const all = 'Poengene til og med hull 6 står. Poeng etter det faller bort for alle.';
    expect(says(card, { withdrawal: 'stop' })).toBe(all);
    expect(says(card, { withdrawal: 'stop', me: true })).toBe(all);
    expect(says(card, { withdrawal: 'stop', words: tEn })).toBe(
      'The points through hole 6 stand. Points after that are lost for everyone.',
    );
  });

  // The others may play six more holes without knowing that they count for nothing.
  it('the round stops: it says so also when nobody has played further', () => {
    const twelve = upTo(12);
    const later = { ...twelve, 13: [3, 4, 4, null] };
    expect(points(later, 's', ['e'], 'stop')).toBe(points(twelve, 's', [], 'stop'));
    expect(says(twelve, { withdrawal: 'stop' })).toBe(
      'Poengene til og med hull 12 står. Poeng etter det faller bort for alle.',
    );
    // The round ends there anyway, or every hole is played.
    expect(says(twelve, { withdrawal: 'stop', ending: true })).toBeNull();
    expect(says(upTo(18), { withdrawal: 'stop' })).toBeNull();
  });

  it('nothing is lost when the others play on and the player has a score on the last hole', () => {
    // Hole 4 is missing, but Even has played on.
    const gap: Card = { ...card, 4: EVEN_PICKED_UP, 7: won(4), 8: won(4) };
    expect(points(gap, 'e', ['e'], 'play_on')).toBe(points(gap, 'e', [], 'play_on'));
    expect(says(gap)).toBeNull();
    expect(says({})).toBeNull();
  });

  it('a player without a score has nothing left, and when the round stops nobody has', () => {
    const none: Card = { 1: EVEN_PICKED_UP, 2: EVEN_PICKED_UP };
    expect(points(none, 'e', ['e'], 'play_on')).toBe(0);
    expect(points(none, 't', ['e'], 'stop')).toBe(0);
    expect(says(none)).toBe('Poengene i runden faller bort for Even.');
    expect(says(none, { me: true })).toBe('Poengene i runden faller bort for deg.');
    for (const from of [none, {}]) {
      expect(says(from, { withdrawal: 'stop' })).toBe('Runden gir ingen poeng til noen.');
      expect(says(from, { withdrawal: 'stop', words: tEn })).toBe('The round gives no points to anyone.');
    }
  });

  it('a round that has stopped already has no more to lose', () => {
    const later: Card = { ...card, 7: [4, null, 3, null], 8: [4, null, 3, null] };
    expect(says({ ...card, 6: [4, 4, 4, null] }, { id: 'a', withdrawal: 'stop', withdrawn: ['e'] })).toBeNull();
    expect(says(later, { id: 'a', withdrawal: 'stop', withdrawn: ['e'] })).toBeNull();
    expect(says(later, { id: 'a', withdrawn: ['e'] })).toMatch(/^Poengene til og med hull 6 står\. Aksel får/);
  });

  it('only one plays on: there are no more points to win', () => {
    // Selma and Aksel withdrew after hole 3. Tuva is left when Even goes.
    const four = { ...upTo(3), 4: [null, null, 4, 3] as Line, 5: [null, null, 4, 3] as Line };
    const alone = { ...four, 6: [null, null, 3, null] as Line };
    const setup = [all(1, 18)];
    expect(points(alone, 't', ['s', 'a', 'e'], 'play_on', setup)).toBe(points(four, 't', ['s', 'a', 'e'], 'play_on', setup));
    const given = { withdrawn: ['s', 'a'] as Id[], setup };
    expect(says(four, given)).toBe('Poengene til og med hull 5 står. Det blir ikke flere poeng etter det.');
    expect(says(four, { ...given, words: tEn })).toBe('The points through hole 5 stand. There are no more points to win after that.');
    expect(says(alone, given)).toBe('Poengene til og med hull 5 står. Det blir ikke flere poeng etter det.');
    expect(says({}, given)).toBe('Runden gir ingen poeng til noen.');
    // Two are left, the round ends, or it was over already.
    expect(says(four, { withdrawn: ['s'], setup })).toBeNull();
    expect(says(four, { ...given, ending: true })).toBeNull();
    expect(says(four, { withdrawn: ['s', 'a', 't'], setup })).toBeNull();
  });

  // Even won hole 10 to 14 alone for the team, and Tuva is left with nobody to play against.
  it('only one plays on: the points they have won on the holes after that are lost too', () => {
    const later: Card = { ...upTo(9), ...Object.fromEntries([10, 11, 12, 13, 14].map((h) => [h, [null, null, null, 3]])) };
    const setup = [bestBall(1, 18)];
    const given = { id: 't' as Id, withdrawn: ['s', 'a'] as Id[], setup };
    expect(points(later, 'e', ['s', 'a'], 'play_on', setup)).toBe(14);
    expect(points(later, 'e', ['s', 'a', 't'], 'play_on', setup)).toBe(9);
    const all = 'Poengene til og med hull 9 står. Poeng etter det faller bort for alle.';
    expect(says(later, given)).toBe(all);
    expect(says(later, { ...given, ending: true })).toBe(all);
  });

  it('only one plays on, and an earlier player had come further: names the hole the points end after', () => {
    // Selma withdrew after hole 8 and Aksel after hole 3. Even has no score after hole 5.
    const later: Card = { ...upTo(3), 4: [3, null, 4, 4], 5: [3, null, 4, 4], 6: [3, null, 4, null], 7: [3, null, 4, null], 8: [3, null, 4, null] };
    const setup = [all(1, 18)];
    const given = { withdrawn: ['s', 'a'] as Id[], setup };
    expect(points(later, 's', ['s', 'a', 'e'], 'play_on', setup)).toBeGreaterThan(points(later, 's', ['s', 'a'], 'play_on', setup)!);
    expect(says(later, given)).toBe(
      'Poengene til og med hull 5 står. Even får ingen poeng for hullene etter det. Det blir ikke flere poeng etter hull 8.',
    );
  });

  // The engine scores four seats, so a withdrawn player without one decides nothing.
  it('counts only the players with a seat', () => {
    const round = roundOf(upTo(12), { withdrawal: 'stop' });
    const jon = { userId: 'jon', seat: null, withdrawn: true, delivered: false };
    expect(pointsAfterWithdrawal({ ...round, players: [...round.players, jon] }, { userId: 'e', name: 'Even' }, t)).toMatch(
      /^Poengene til og med hull 12 står/,
    );
  });

  // The text speaks of the holes only: a part with one sum is not lost by the hole.
  it('a part with one sum still counts for a player who has won a hole in it', () => {
    const sum = [bestBall(1, 9, { per: 'part', points: 3 }), all(10, 18)];
    expect(points({ ...card, 9: LEVEL }, 'e', ['e'], 'play_on', sum)).toBe(3);
  });

  it('a part with one sum that can no longer be won: says that the holes give no points', () => {
    const setup = [bestBall(1, 9, { per: 'part', points: 5 }), all(10, 18)];
    const five = { 1: won(1), 2: won(1), 3: LEVEL, 4: LEVEL, 5: LEVEL };
    const nine = { ...five, 6: EVEN_PICKED_UP, 7: LEVEL, 8: LEVEL, 9: LEVEL };
    const given = { withdrawal: 'stop' as const, setup };
    const fell = 'Poengene til og med hull 5 står. Poeng etter det faller bort for alle. Hull 1–9 gir da ingen poeng.';
    expect(says(five, given)).toBe(fell);
    expect(says(five, { ...given, words: tEn })).toBe(
      'The points through hole 5 stand. Points after that are lost for everyone. Holes 1–9 then give no points.',
    );
    // The sum was won, and the withdrawal takes it back.
    const won9 = { ...nine, 6: [4, 4, 4, null] as Line, 7: [4, 4, 4, null] as Line, 8: [4, 4, 4, null] as Line, 9: [4, 4, 4, null] as Line };
    expect(points(won9, 's', [], 'stop', setup)).toBe(5);
    expect(points(won9, 's', ['e'], 'stop', setup)).toBe(0);
    expect(says(won9, { ...given, ending: true })).toBe(fell);
    // It is won for good by then, or the others play on.
    const safe = { 1: won(1), 2: won(1), 3: won(1), 4: won(1), 5: won(1) };
    expect(points(safe, 's', ['e'], 'stop', setup)).toBe(5);
    expect(says(safe, given)).toBe('Poengene til og med hull 5 står. Poeng etter det faller bort for alle.');
    expect(says(five, { setup })).toBeNull();
  });

  it('a part with one sum in singles: one match may be won already', () => {
    const setup = [singles(1, 9, { per: 'part', points: 2 }), all(10, 18)];
    // Selma has beaten Aksel. Tuva leads Even by one hole.
    const five = { 1: [3, 4, 3, 4], 2: won(1), 3: won(1), 4: won(1), 5: won(1) } as Card;
    expect(says(five, { withdrawal: 'stop', setup })).toBe(
      'Poengene til og med hull 5 står. Poeng etter det faller bort for alle. Hull 1–9 gir da ingen poeng i den ene singelen.',
    );
  });

  it('only one plays on: a hole that player lacks a score on is lost for them too', () => {
    // Selma and Aksel withdrew after hole 3. Even lacks hole 7.
    const card: Card = { ...upTo(3) };
    for (let hole = 4; hole <= 10; hole++) card[hole] = [null, null, 4, hole === 7 ? null : 3];
    const given = { id: 't' as Id, withdrawn: ['s', 'a'] as Id[], setup: [all(1, 18)] };
    expect(says({ ...card, 7: [null, null, null, 3] }, given)).toBe(
      'Poengene til og med hull 10 står. Det blir ikke flere poeng etter det. Poengene på hull 7 faller bort for alle.',
    );
    expect(says({ ...card, 7: [null, null, null, 3] }, { ...given, ending: true })).toBe('Poengene på hull 7 faller bort for alle.');
    expect(says({ ...card, 7: [null, null, 4, 3] }, given)).toBe('Poengene til og med hull 10 står. Det blir ikke flere poeng etter det.');
  });

  it('the scores are not fetched: no hole, and only what is sure about the rest', () => {
    const known = 'Poengene til og med det siste hullet Even har score på, står.';
    expect(says(null)).toBe(known);
    expect(says(null, { me: true })).toBe('Poengene til og med det siste hullet du har score på, står.');
    expect(says(null, { words: tEn })).toBe('The points through the last hole Even has a score on stand.');
    expect(says(null, { words: tEn, me: true })).toBe('The points through the last hole you have a score on stand.');
    expect(says(null, { withdrawal: 'stop' })).toBe(`${known} Poeng etter det faller bort for alle.`);
    expect(says(null, { withdrawal: 'stop', ending: true })).toBe(known);
    expect(says(null, { withdrawal: 'stop', withdrawn: ['s'] })).toBe(known);
  });

  it('the dialogs read as before when nothing is lost', () => {
    const [me, even] = [{ userId: 'e', name: null }, { userId: 'e', name: 'Even' }];
    const rest = 'Scorekortet ditt låses. Du kan angre så lenge spillet pågår.';
    expect(withdrawalText(roundOf({}), me, t)).toBe(
      `Du trekker deg fra et pågående spill. Poengene du har vunnet, står, men du får ingen plassering. ${rest}`,
    );
    expect(withdrawalText(roundOf(card), me, t)).toBe(
      `Du trekker deg fra et pågående spill. Du får ingen plassering. ${says(card, { me: true })} ${rest}`,
    );
    expect(withdrawalText(roundOf({}), even, t)).toBe('Even får ingen plassering. Poengene som er vunnet, står.');
    expect(withdrawalText(roundOf(card), even, t)).toBe(`Even får ingen plassering. ${says(card)}`);
    expect(withdrawalText(roundOf({}), even, tEn)).toBe('Even gets no place. The points already won stand.');
    expect(withdrawalText(roundOf(card), me, tEn)).toContain('You get no place. The points through hole 6 stand.');
  });

  describe('the holes that are open when the round ends', () => {
    const notes = (from: Card | null, { withdrawing, mayWithdraw, ...given }: Given & { withdrawing?: Id[]; mayWithdraw?: Id[] } = {}, words = t) =>
      openHoleNotes(roundOf(from, given), (id) => NAMES[id], words, { withdrawing, mayWithdraw });
    const LACKS_EVEN: Line = [4, 4, 4, null];

    it('names who lacks the score, and what ending does', () => {
      const setup = [all(1, 18)];
      expect(notes({ 1: LEVEL, 5: LACKS_EVEN, 6: LEVEL }, { setup })).toEqual([
        'Hull 2–4 mangler score fra Selma, Aksel, Tuva og Even. Avslutter du nå, gir hullene ingen poeng.',
        'Hull 5 mangler score fra Even. Avslutter du nå, gir hullet ingen poeng.',
      ]);
      const played = { 1: LEVEL, 2: LACKS_EVEN, 3: LACKS_EVEN };
      expect(notes(played, { setup }, tEn)).toEqual([
        'Holes 2–3 have no score from Even. If you finish now, the holes give no points.',
      ]);
    });

    it('in best ball only when the whole team lacks one', () => {
      expect(notes({ 1: LACKS_EVEN })).toEqual([]);
      expect(notes({ 1: [4, 4, null, null] })).toEqual([
        'Hull 1 mangler score fra Tuva og Even. Avslutter du nå, gir hullet ingen poeng.',
      ]);
    });

    it('in singles the other match still counts', () => {
      const setup = [singles(1, 18)];
      expect(notes({ 1: LACKS_EVEN }, { setup })).toEqual([
        'Hull 1 mangler score fra Even. Avslutter du nå, gir hullet ingen poeng i den singelen.',
      ]);
      expect(notes({ 1: LACKS_EVEN }, { setup }, tEn)).toEqual([
        'Hole 1 has no score from Even. If you finish now, the hole gives no points in that match.',
      ]);
    });

    it('one sum for the part: the open hole takes the whole sum, unless it is won already', () => {
      const setup = [bestBall(1, 6, { per: 'part', points: 5 }), all(7, 18)];
      const lacks: Line = [4, 4, null, null];
      const close = { 1: won(1), 2: won(1), 3: won(3), 4: LEVEL, 5: LEVEL, 6: lacks };
      const line = 'Hull 6 mangler score fra Tuva og Even. Avslutter du nå, gir hull 1–6 ingen poeng.';
      expect(play(setup, close).players.map((p) => p.points)).toEqual([0, 0, 0, 0]);
      expect(notes(close, { setup })).toEqual([line]);
      expect(notes(close, { setup }, tEn)).toEqual([
        'Hole 6 has no score from Tuva and Even. If you finish now, holes 1–6 give no points.',
      ]);
      expect(notes({ ...close, 5: won(1) }, { setup })).toEqual([]);
    });

    it('one sum in singles: one match can be lost alone', () => {
      const setup = [singles(1, 6, { per: 'part', points: 2 }), all(7, 18)];
      // Selma beats Aksel. Tuva and Even are level, and Even lacks hole 6.
      const card = { 1: won(1), 2: LEVEL, 3: LEVEL, 4: LEVEL, 5: LEVEL, 6: [4, 4, 4, null] };
      expect(notes(card, { setup })).toEqual([
        'Hull 6 mangler score fra Even. Avslutter du nå, gir hull 1–6 ingen poeng i den singelen.',
      ]);
      expect(notes({ ...card, 6: [4, null, 4, null] }, { setup })).toEqual([
        'Hull 6 mangler score fra Aksel og Even. Avslutter du nå, gir hull 1–6 ingen poeng.',
      ]);
    });

    it('points moved to the open hole are lost with it', () => {
      const setup = [all(1, 18, { tie: 'carry' })];
      const card = { 1: won(1), 2: LEVEL, 3: LEVEL, 4: LACKS_EVEN, 5: won(1) };
      expect(notes(card, { setup })).toEqual([
        'Hull 4 mangler score fra Even. Avslutter du nå, gir hullet ingen poeng, og poengene fra hull 2–3 faller bort.',
      ]);
      expect(notes(card, { setup }, tEn)).toEqual([
        'Hole 4 has no score from Even. If you finish now, the hole gives no points, and the points moved from 2–3 are lost.',
      ]);
    });

    it('in a round that stops, a withdrawn player who lacks a score before the last hole is named', () => {
      const setup = [all(1, 18)];
      const card = { ...upTo(4), 5: LACKS_EVEN, 6: LEVEL };
      expect(notes(card, { setup, withdrawn: ['e'], withdrawal: 'stop' })).toEqual([
        'Hull 5 mangler score fra Even. Avslutter du nå, gir hullet ingen poeng.',
      ]);
    });

    // Tuva has handed in a card without hole 5, and Even has not handed in one.
    it('a card that is not in: the open holes cost the same', () => {
      const setup = [all(1, 6, { per: 'part', points: 5 }), all(7, 18)];
      const card = { 1: won(1), 2: won(1), 3: won(1), 4: won(3), 5: [3, 4, null, 4] as Line, 6: won(3) };
      const line = 'Hull 5 mangler score fra Tuva. Avslutter du nå, gir hull 1–6 ingen poeng.';
      expect(play(setup, card).players.map((p) => p.points)).toEqual([0, 0, 0, 0]);
      for (const given of [{}, { withdrawing: ['e'] as Id[] }, { mayWithdraw: ['e'] as Id[] }]) {
        expect(notes(card, { setup, ...given })).toEqual([line]);
      }
    });

    it('a tick that saves the points: speaks of finishing without withdrawing anybody', () => {
      const setup = [all(1, 6, { per: 'part', points: 5 }), all(7, 18)];
      const card = { 1: won(1), 2: won(1), 3: won(1), 4: won(3), 5: LACKS_EVEN, 6: LACKS_EVEN };
      const mayWithdraw: Id[] = ['e'];
      expect(points(card, 's', ['e'], 'play_on', setup)).toBe(5);
      expect(notes(card, { setup, mayWithdraw })).toEqual([
        'Hull 5–6 mangler score fra Even. Avslutter du uten å trekke noen, gir hull 1–6 ingen poeng.',
      ]);
      expect(notes(card, { setup, mayWithdraw }, tEn)).toEqual([
        'Holes 5–6 have no score from Even. If you finish without withdrawing anyone, holes 1–6 give no points.',
      ]);
      expect(notes(card, { setup, withdrawing: ['e'] })).toEqual([]);
      expect(notes({ 1: LEVEL, 2: LACKS_EVEN }, { setup: [all(1, 18)], mayWithdraw })).toEqual([
        'Hull 2 mangler score fra Even. Avslutter du uten å trekke noen, gir hullet ingen poeng.',
      ]);
    });

    it('a part with one sum that is not played to the end', () => {
      const setup = [bestBall(1, 9, { per: 'part', points: 5 }), all(10, 18)];
      const card = { 1: won(1), 2: won(1), 3: LEVEL, 4: LEVEL, 5: LEVEL };
      const line = 'Hull 1–9 er ikke spilt ferdig. Avslutter du nå, gir de ingen poeng.';
      expect(notes(card, { setup })).toEqual([line]);
      expect(notes(card, { setup }, tEn)).toEqual(['Holes 1–9 are not played to the end. If you finish now, they give no points.']);
      // The round stopped here earlier, and that was said then.
      expect(notes({ ...card, 5: won(4) }, { setup, withdrawn: ['e'], withdrawal: 'stop' })).toEqual([]);
      expect(notes({ ...card, 3: won(1), 4: won(1), 5: won(1) }, { setup })).toEqual([]);
    });

    it('says nothing about a player who has withdrawn, or what is not known', () => {
      const setup = [all(1, 18)];
      expect(notes({ 1: LACKS_EVEN }, { setup, withdrawn: ['e'] })).toEqual([]);
      expect(notes({ 1: LACKS_EVEN }, { setup, withdrawn: ['e'], withdrawal: 'stop' })).toEqual([]);
      expect(notes(null, { setup })).toEqual([]);
      expect(notes({}, { setup })).toEqual([]);
    });
  });
});

// The sentences against the engine, over many rounds made up at random: with a
// share of the strokes, one sum, moved points, gaps in the cards and withdrawals.
describe('the sentences say what the engine does', () => {
  let seed = 3209;
  const random = (below: number) => {
    // mulberry32: `Math.imul` keeps it in 32 bits, so it does not run in a short loop.
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * below);
  };
  const pick = <T,>(from: readonly T[]) => from[random(from.length)];

  it('makes different rounds', () => {
    const rounds = Array.from({ length: 1500 }, () => JSON.stringify(makeRound()));
    expect(new Set(rounds).size).toBeGreaterThan(1490);
  });

  /** The keys and values of the sentences, one per line. */
  const keysT: MixedRoundT = (key, values) => (key === 'list' ? `${values?.a},${values?.b}` : `${JSON.stringify([key, values])};`);
  const read = (sentence: string | null): [string, Record<string, string | number>][] =>
    (sentence ?? '').split(';').filter((s) => s.trim() !== '').map((s) => JSON.parse(s));

  const makePart = (from: number, to: number): MixedRoundPart => {
    const per = pick(['hole', 'part'] as const);
    const pairing = pick(['12-34', '13-24', '14-23'] as const);
    const points = 1 + random(4);
    return pick([
      () => bestBall(from, to, { per, pairing, points }),
      () => singles(from, to, { per, pairing, points, tie: pick(['none', 'half']) }),
      () => all(from, to, per === 'hole' ? { per, points, tie: pick(['none', 'carry']) } : { per, points, tie: 'none' }),
    ])();
  };
  const makeSetup = () => {
    const cuts = [0, ...[6, 9, 12].filter(() => random(2) === 0), 18];
    return cuts.slice(1).map((to, i) => makePart(cuts[i] + 1, to));
  };
  const makeRound = () => {
    const setup = makeSetup();
    const lastOf = IDS.map(() => pick([0, 5, 9, 11, 14, 18]) - random(2));
    const gaps = pick([0, 8, 4]);
    const card: Card = {};
    for (let hole = 1; hole <= 18; hole++) {
      card[hole] = IDS.map((_, i) => (hole > lastOf[i] || (gaps > 0 && random(gaps) === 0) ? null : 3 + random(3)));
    }
    const withdrawn = IDS.filter(() => random(4) === 0) as Id[];
    const withdrawal = pick(['play_on', 'stop'] as const);
    return { setup, card, withdrawn, withdrawal, handicaps: IDS.map(() => random(30)) };
  };
  type Made = ReturnType<typeof makeRound>;
  const score = ({ setup, handicaps, withdrawal }: Made, card: Card, withdrawn: Id[]) =>
    play(setup, card, { withdrawn, handicaps, config: { withdrawal } });
  const pointsOf = (result: MixedRoundResult) => Object.fromEntries(result.players.map((p) => [p.userId, p.points]));
  const roundFor = ({ setup, withdrawal, handicaps }: Made, card: Card, withdrawn: Id[]): RoundToLeave => ({
    scores: Object.entries(card).flatMap(([hole, line]) => line.map((gross, i) => ({ userId: IDS[i], holeNumber: Number(hole), gross }))),
    config: buildMixedRoundConfig({ parts: setup, withdrawal }),
    players: IDS.map((userId, i) => ({ userId, seat: i + 1, withdrawn: withdrawn.includes(userId), delivered: true })),
    score: (gone) => play(setup, card, { withdrawn: gone as Id[], handicaps, config: { withdrawal } }),
  });
  const numbers = (list: string | number | undefined) =>
    list === undefined
      ? []
      : String(list).split(',').flatMap((range) => {
          const [from, to = from] = range.split('–').map(Number);
          return HOLE_NUMBERS.filter((h) => h >= from && h <= to);
        });
  /** The players in `ids` get a score on the holes they lack one on. */
  const fill = (card: Card, holes: readonly number[], ids: readonly string[]): Card => ({
    ...card,
    ...Object.fromEntries(holes.map((h) => [h, card[h].map((gross, i) => gross ?? (ids.includes(IDS[i]) ? 3 + random(3) : null))])),
  });
  const lastPlayedIn = (card: Card) => Math.max(0, ...Object.keys(card).map(Number).filter((h) => card[h].some((g) => g !== null)));
  const HOLE_NUMBERS = Array.from({ length: 18 }, (_, i) => i + 1);

  it('when a player withdraws', () => {
    const seen = new Set<string>();
    for (let n = 0; n < 1500; n++) {
      const made = makeRound();
      const { card, withdrawn } = made;
      const leaving = pick(IDS.filter((id) => !withdrawn.includes(id)).concat('e'));
      if (withdrawn.includes(leaving)) continue;
      const gone = [...withdrawn, leaving];
      const ending = random(2) === 0;
      const lines = read(pointsAfterWithdrawal(roundFor(made, card, withdrawn), { userId: leaving, name: 'X' }, keysT, { ending })).map(
        ([key, values]) => [key.replace('withdraw.points.', ''), values] as const,
      );
      const said = new Map(lines);
      const lostParts = lines.flatMap(([key, values]) => (key === 'part' ? [values] : []));
      const before = pointsOf(score(made, card, withdrawn));
      const result = score(made, card, gone);
      const after = pointsOf(result);
      const about = JSON.stringify({ made, leaving, ending, said: lines, before, after });
      const others = IDS.filter((id) => id !== leaving);
      for (const key of said.keys()) seen.add(key);

      // Nobody loses a point without being told.
      const was = score(made, card, withdrawn);
      const lastOwn = said.get('kept')?.hole ?? 0;
      const lostAfter = said.get('restForAll');
      const upTo = said.has('nobody') ? 0 : lostAfter ? Number(lostAfter.same === 'yes' ? lastOwn : lostAfter.end) : 18;
      for (const { holeNumber: hole, points } of was.holes) {
        if (others.every((id) => result.holes[hole - 1].points[id] >= points[id])) continue;
        expect(hole > upTo || numbers(said.get('holes')?.holes).includes(hole), `hole ${hole} ${about}`).toBe(true);
      }
      was.parts.forEach(({ part, points }, i) => {
        if (part.per === 'hole' || others.every((id) => result.parts[i].points[id] >= points[id])) return;
        expect(part.from > upTo || lostParts.some((lost) => numbers(lost.part).includes(part.from)), `part ${part.from} ${about}`).toBe(true);
      });
      if (after[leaving] < before[leaving]) expect(said.size, about).toBeGreaterThan(0);
      if (said.has('nobody')) expect(Object.values(after), about).toEqual([0, 0, 0, 0]);

      // After the hole it names, the player gets nothing for the holes.
      const own = said.get('kept')?.hole ?? 0;
      if (said.has('restForPlayer') || said.has('none')) {
        for (const hole of result.holes.filter((h) => h.holeNumber > Number(own))) expect(hole.points[leaving], about).toBe(0);
      }

      for (const lost of lostParts.filter(({ one }) => one === 'no')) {
        const { partIndex } = result.holes[numbers(lost.part)[0] - 1];
        expect(Object.values(result.parts[partIndex].points), about).toEqual([0, 0, 0, 0]);
      }
      for (const hole of numbers(said.get('holes')?.holes)) {
        const all = score(made, fill(card, [hole], others.filter((id) => !withdrawn.includes(id as Id))), gone);
        expect(Object.values(all.holes[hole - 1].points), about).toEqual([0, 0, 0, 0]);
      }

      // The others fill in the rest of the round: do they get points for it?
      if (ending) continue;
      const rest = said.get('restForAll') ?? said.get('noMore');
      const end = said.has('nobody') ? 0 : rest ? Number(rest.same === 'yes' ? own : rest.end) : null;
      const filled: Card = Object.fromEntries(
        HOLE_NUMBERS.map((h) => [h, card[h].map((gross, i) => gross ?? (gone.includes(IDS[i]) || h <= (end ?? 0) ? null : 3 + random(3)))]),
      );
      const later = score(made, filled, gone);
      const alive = later.holes.filter((h) => h.matches.some((m) => m.contest.status !== 'none')).map((h) => h.holeNumber);
      if (end !== null) {
        expect(Math.max(0, ...alive), about).toBeLessThanOrEqual(end);
        expect(pointsOf(later), about).toEqual(after);
      } else if (score(made, card, withdrawn).holes[17].matches.some((m) => m.contest.status !== 'none')) {
        expect(alive, about).toContain(18);
      }
    }
    expect([...seen].sort()).toEqual(['holes', 'kept', 'noMore', 'nobody', 'none', 'part', 'restForAll', 'restForPlayer']);
  });

  it('when the round is finished with open holes', () => {
    let lost = 0;
    for (let n = 0; n < 1500; n++) {
      const made = makeRound();
      const { card, withdrawn, withdrawal } = made;
      const result = score(made, card, withdrawn);
      const now = pointsOf(result);
      const notes = openHoleNotes(roundFor(made, card, withdrawn), (id) => id, keysT).map((note) => read(note)[0][1]);
      const about = JSON.stringify({ made, notes, now });
      const named = new Set(notes.flatMap((note) => numbers(note.holes)));

      for (const note of notes) {
        if (note.holes !== undefined) expect(note.names, about).not.toBe('');
        // What it says is lost, gives nothing now.
        if (note.one === 'yes') continue;
        const isPart = note.part !== '';
        const holes = numbers(isPart ? note.part : note.holes);
        const { points } = result.parts[result.holes[holes[0] - 1].partIndex];
        if (isPart) expect(Object.values(points), about).toEqual([0, 0, 0, 0]);
        else for (const hole of holes) expect(Object.values(result.holes[hole - 1].points), about).toEqual([0, 0, 0, 0]);
      }

      // A score that could change the points of a player who plays on is asked for.
      const stays = IDS.filter((id) => !withdrawn.includes(id));
      for (let hole = 1; hole <= lastPlayedIn(card); hole++) {
        if (named.has(hole) || card[hole].every((gross) => gross !== null)) continue;
        if (!result.holes[hole - 1].matches.some((m) => m.contest.status === 'open')) continue;
        for (let tries = 0; tries < 3; tries++) {
          const filled = card[hole].map((gross, i) => gross ?? (withdrawn.includes(IDS[i]) && withdrawal !== 'stop' ? null : 3 + random(3)));
          const then = pointsOf(score(made, { ...card, [hole]: filled }, withdrawn));
          expect(stays.map((id) => then[id]), about).toEqual(stays.map((id) => now[id]));
        }
      }
      lost += notes.length;
    }
    expect(lost).toBeGreaterThan(300);
  });

  // The finish page as a whole: some have not handed in a card and are ticked as
  // withdrawn. Nobody who stays may lose anything without a word.
  it('when the round is finished and some are withdrawn with it', () => {
    let [told, saved] = [0, 0];
    for (let n = 0; n < 1500; n++) {
      const made = makeRound();
      const { card, withdrawn } = made;
      const mayWithdraw = IDS.filter((id) => !withdrawn.includes(id) && random(2) === 0) as Id[];
      const ticked = mayWithdraw.filter(() => random(3) > 0);
      const gone = [...withdrawn, ...ticked];
      const stays = IDS.filter((id) => !gone.includes(id));
      const round = roundFor(made, card, withdrawn);
      const nameOf = (id: string) => id;
      const notesOf = (options: { withdrawing?: Id[]; mayWithdraw?: Id[] }) =>
        openHoleNotes(round, nameOf, keysT, options).map((note) => read(note)[0][1]);
      const open = notesOf({ withdrawing: ticked });
      // One sentence for each withdrawal, as the app writes them.
      const lastOf = (id: Id) => Math.max(0, ...HOLE_NUMBERS.filter((h) => card[h][IDS.indexOf(id)] !== null));
      const inOrder = [...ticked].sort((a, b) => lastOf(a) - lastOf(b));
      const losses = inOrder.flatMap((id, i) =>
        read(pointsAfterWithdrawal(roundFor(made, card, [...withdrawn, ...inOrder.slice(0, i)]), { userId: id, name: 'X' }, keysT, { ending: true })).map(
          ([key, values]) => ({ id, key: key.replace('withdraw.points.', ''), values }),
        ),
      );
      const now = score(made, card, withdrawn);
      const result = score(made, card, gone);
      const about = JSON.stringify({ made, ticked, open, losses, now: pointsOf(now), then: pointsOf(result) });

      const ended = losses.some((l) => l.key === 'nobody')
        ? 0
        : Math.min(18, ...losses.filter((l) => l.key === 'restForAll' || l.key === 'noMore').map((l) => (l.values.same === 'yes' ? lastOf(l.id) : Number(l.values.end))));
      const lostParts = [...open.map((o) => o.part), ...losses.map((l) => l.values.part)].flatMap((part) => numbers(part || undefined));
      const lostHoles = [...open.map((o) => o.holes), ...losses.map((l) => l.values.holes)].flatMap((holes) => numbers(holes));
      const last = lastPlayedIn(card);
      result.parts.forEach(({ part, matches, points }, i) => {
        if (part.from > last || part.from > ended) return;
        const holes = HOLE_NUMBERS.filter((h) => h >= part.from && h <= part.to);
        if (part.per === 'part') {
          if (lostParts.includes(part.from)) return;
          const isOpen = (h: number) => now.holes[h - 1].matches.some((m) => m.contest.status === 'open');
          for (let tries = 0; tries < 3; tries++) {
            const played = score(made, fill(card, holes.filter(isOpen), IDS.filter((id) => !withdrawn.includes(id))), withdrawn).parts[i].points;
            // A match that is played to the end or won has given its sum, or was level.
            for (const { sides, openHoles } of matches) {
              const ids = sides.flat();
              if (openHoles === 0 || ids.some((id) => points[id] > 0)) continue;
              for (const id of ids) if (stays.includes(id as Id)) expect(played[id], about).toBe(0);
            }
          }
          return;
        }
        for (const hole of holes.filter((h) => h <= Math.min(last, ended) && !lostHoles.includes(h))) {
          for (const id of stays) expect(result.holes[hole - 1].points[id], about).toBeGreaterThanOrEqual(now.holes[hole - 1].points[id]);
        }
      });

      // The page that is written before the ticks: «now» holds whoever is ticked.
      for (const note of notesOf({ mayWithdraw })) {
        const isSure = note.when === 'now';
        if (!isSure) saved += 1;
        if (note.one === 'yes') continue;
        const holes = numbers(note.part === '' || note.part === undefined ? note.holes : note.part);
        for (const outcome of isSure ? [now, result] : [now]) {
          const { partIndex } = outcome.holes[holes[0] - 1];
          if (note.part !== '') expect(Object.values(outcome.parts[partIndex].points), about).toEqual([0, 0, 0, 0]);
          else for (const hole of holes) expect(Object.values(outcome.holes[hole - 1].points), about).toEqual([0, 0, 0, 0]);
        }
      }
      told += lostParts.length;
    }
    expect(told).toBeGreaterThan(300);
    expect(saved).toBeGreaterThan(50);
  });
});

it('Norwegian and English have the same keys', () => {
  const keys = (node: object, path = ''): string[] =>
    Object.entries(node).flatMap(([key, value]) =>
      typeof value === 'object' ? keys(value, `${path}${key}.`) : [`${path}${key}`],
    );
  expect(keys(en.mixedRound)).toEqual(keys(no.mixedRound));
});
