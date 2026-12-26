import { describe, expect, it } from 'vitest';
import { buildMiniCupConfig, type MiniCupConfig, type MiniCupMatchId } from '@/lib/games/miniCup';
import {
  computeMiniCup,
  miniCupFinal,
  miniCupStrokesOnHole,
  resolveMatchSide,
  type MiniCupMatchLine,
  type MiniCupResult,
} from './miniCup';
import type { ScoringHole, ScoringHoleScore, ScoringPlayer } from './types';

// ---------------------------------------------------------------------------
// The round on the drawings: Selma, Aksel, Tuva and Even (#3199).
// ---------------------------------------------------------------------------

const PAR = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 3, 4, 4, 5];
const INDEX = [5, 13, 1, 17, 7, 15, 3, 9, 11, 4, 12, 18, 2, 8, 16, 6, 10, 14];
const HOLES: ScoringHole[] = PAR.map((par, i) => ({ number: i + 1, par, strokeIndex: INDEX[i] }));

const CARDS: Record<string, number[]> = {
  selma: [4, 4, 4, 5, 5, 4, 3, 4, 6, 4, 4, 3, 5, 4, 3, 5, 4, 5],
  aksel: [6, 4, 4, 6, 6, 5, 4, 4, 5, 5, 5, 4, 6, 4, 4, 5, 4, 5],
  tuva: [5, 5, 3, 6, 5, 5, 4, 4, 6, 4, 5, 3, 6, 5, 3, 4, 4, 6],
  even: [5, 5, 5, 5, 6, 5, 5, 5, 6, 5, 5, 3, 7, 5, 3, 4, 6, 7],
};

function player(userId: string, seat: number, courseHandicap = 0): ScoringPlayer {
  return { userId, teamNumber: seat, flightNumber: null, courseHandicap };
}

const FRIENDS = [
  player('selma', 1, 8),
  player('aksel', 2, 16),
  player('tuva', 3, 12),
  player('even', 4, 20),
];

/** New games carry the stamps singles matchplay gets (`stampNewGameModeConfig`). */
function config(options: Parameters<typeof buildMiniCupConfig>[0] = {}): MiniCupConfig {
  return { ...buildMiniCupConfig(options), match_strokes: 'difference', par_strokes: 'difference' };
}

function scoresOf(cards: Record<string, (number | null)[]>, through = 18): ScoringHoleScore[] {
  return Object.entries(cards).flatMap(([userId, card]) =>
    card.slice(0, through).map((gross, i) => ({ userId, holeNumber: i + 1, gross })),
  );
}

function matchOf(result: MiniCupResult, id: MiniCupMatchId): MiniCupMatchLine {
  const match = result.matches.find((m) => m.id === id);
  if (!match) throw new Error(`no match ${id}`);
  return match;
}

function ranks(result: MiniCupResult): Record<string, number | null> {
  return Object.fromEntries(result.players.map((p) => [p.userId, p.rank]));
}

describe('regneeksempelet på tegningene', () => {
  const result = computeMiniCup(config(), { players: FRIENDS, holes: HOLES, scores: scoresOf(CARDS) });

  it('semifinalene: Selma slår Aksel 2&1, og Tuva går videre på hull 8', () => {
    const first = matchOf(result, 'sf1');
    expect(first.winnerUserId).toBe('selma');
    expect(first.loserUserId).toBe('aksel');
    expect(first.match?.result).toMatchObject({ formatted: '2&1', decidedAtHole: 8 });
    expect(first.decision).toEqual({ by: 'play' });

    const second = matchOf(result, 'sf2');
    expect(second.match?.result?.formatted).toBe('AS');
    expect(second.winnerUserId).toBe('tuva');
    expect(second.decision).toEqual({ by: 'last_hole_won', holeNumber: 8 });
  });

  it('finalene: Selma slår Tuva 1up, og Even slår Aksel 3&2', () => {
    const final = matchOf(result, 'final');
    expect(final.sides).toEqual(['selma', 'tuva']);
    expect(final.winnerUserId).toBe('selma');
    expect(final.match?.result?.formatted).toBe('1up');

    const bronze = matchOf(result, 'bronze');
    expect(bronze.sides).toEqual(['aksel', 'even']);
    expect(bronze.winnerUserId).toBe('even');
    expect(bronze.match?.result?.formatted).toBe('3&2');
  });

  it('plassene blir Selma, Tuva, Even, Aksel', () => {
    expect(result.players.map((p) => [p.userId, p.rank])).toEqual([
      ['selma', 1],
      ['tuva', 2],
      ['even', 3],
      ['aksel', 4],
    ]);
  });

  it('etter hull 13: finalen står likt, og Even leder bronsefinalen med 2', () => {
    const live = computeMiniCup(config(), {
      players: FRIENDS,
      holes: HOLES,
      scores: scoresOf(CARDS, 13),
    });
    expect(matchOf(live, 'final')).toMatchObject({
      status: 'playing',
      winnerUserId: null,
      match: { holesUp: 0, holesPlayed: 4, holesRemaining: 5 },
    });
    expect(matchOf(live, 'bronze').match).toMatchObject({ holesUp: -2, holesPlayed: 4 });
    expect(ranks(live)).toEqual({ selma: null, aksel: null, tuva: null, even: null });
  });
});

// ---------------------------------------------------------------------------
// Matches on scratch: every hole par 4, one row of nine per player.
// ---------------------------------------------------------------------------

const FLAT: ScoringHole[] = Array.from({ length: 18 }, (_, i) => ({
  number: i + 1,
  par: 4,
  strokeIndex: i + 1,
}));
const FOURS = [4, 4, 4, 4, 4, 4, 4, 4, 4];
const FIVES = [5, 5, 5, 5, 5, 5, 5, 5, 5];

type Nine = (number | null)[];

function play(options: {
  tie?: MiniCupConfig['tie'];
  pairing?: '12-34' | '13-24' | '14-23';
  handicaps?: [number, number, number, number];
  front: [Nine, Nine, Nine, Nine];
  back?: [Nine, Nine, Nine, Nine];
}): MiniCupResult {
  const ids = ['a', 'b', 'c', 'd'];
  const handicaps = options.handicaps ?? [0, 0, 0, 0];
  const cards = Object.fromEntries(
    ids.map((id, i) => [id, [...options.front[i], ...(options.back?.[i] ?? [])]]),
  );
  return computeMiniCup(config({ tie: options.tie, pairing: options.pairing }), {
    players: ids.map((id, i) => player(id, i + 1, handicaps[i])),
    holes: FLAT,
    scores: scoresOf(cards),
  });
}

describe('når en match ender likt', () => {
  // A wins hole 1 by three strokes, B wins hole 9 by one.
  const A: Nine = [3, 4, 4, 4, 4, 4, 4, 4, 5];
  const B: Nine = [6, 4, 4, 4, 4, 4, 4, 4, 4];

  it('sist vunnet hull: den som vant hull 9, går videre', () => {
    const sf1 = matchOf(play({ tie: 'last_hole_won', front: [A, B, FOURS, FIVES] }), 'sf1');
    expect(sf1.match?.result?.formatted).toBe('AS');
    expect(sf1.winnerUserId).toBe('b');
    expect(sf1.decision).toEqual({ by: 'last_hole_won', holeNumber: 9 });
  });

  it('færrest slag: den med færrest slag på de ni hullene går videre', () => {
    const sf1 = matchOf(play({ tie: 'fewest_strokes', front: [A, B, FOURS, FIVES] }), 'sf1');
    expect(sf1.winnerUserId).toBe('a');
    expect(sf1.decision).toEqual({ by: 'fewest_strokes', strokes: [36, 38] });
  });

  it('færrest slag regnes netto, med matchens slag', () => {
    // B gets a stroke on holes 1 and 2, so 36 gross is 34 net against A's 35.
    const sf1 = matchOf(
      play({
        tie: 'fewest_strokes',
        handicaps: [0, 2, 0, 0],
        front: [[4, 4, 3, 4, 4, 4, 4, 4, 4], [3, 5, 4, 4, 4, 4, 4, 4, 4], FOURS, FIVES],
      }),
      'sf1',
    );
    expect(sf1.match?.result?.formatted).toBe('AS');
    expect(sf1.winnerUserId).toBe('b');
    expect(sf1.decision).toEqual({ by: 'fewest_strokes', strokes: [35, 34] });
  });

  it('likt på slag: sist vunnet hull avgjør når regelen er færrest slag', () => {
    const sf1 = matchOf(
      play({
        tie: 'fewest_strokes',
        front: [[3, 4, 4, 4, 4, 4, 4, 4, 4], [4, 4, 4, 4, 4, 4, 3, 4, 4], FOURS, FIVES],
      }),
      'sf1',
    );
    expect(sf1.winnerUserId).toBe('b');
    expect(sf1.decision).toEqual({ by: 'last_hole_won', holeNumber: 7 });
  });

  it.each(['last_hole_won', 'fewest_strokes'] as const)(
    'alle ni hull delt (%s): lavest handicap går videre',
    (tie) => {
      const b = [5, 5, 5, 4, 4, 4, 4, 4, 4];
      const sf1 = matchOf(play({ tie, handicaps: [13, 10, 0, 0], front: [b, FOURS, FOURS, FIVES] }), 'sf1');
      expect(sf1.match?.result?.formatted).toBe('AS');
      expect(sf1.winnerUserId).toBe('b');
      expect(sf1.decision).toEqual({ by: 'lowest_handicap' });
    },
  );

  it('alt likt: den som står først i matchen, går videre', () => {
    const sf1 = matchOf(play({ handicaps: [10, 10, 0, 0], front: [FOURS, FOURS, FOURS, FIVES] }), 'sf1');
    expect(sf1.winnerUserId).toBe('a');
    expect(sf1.decision).toEqual({ by: 'setup_order' });
  });

  // The first in the match, not the lowest seat: seat 3 and seat 2 meet, and
  // the one from the first semifinal is listed first.
  describe('alt likt i en finale med trekningen 13–24', () => {
    const back: [Nine, Nine, Nine, Nine] = [FOURS, FOURS, FOURS, FOURS];

    it('finalen: vinneren av første semifinale vinner', () => {
      const final = matchOf(play({ pairing: '13-24', front: [FIVES, FOURS, FOURS, FIVES], back }), 'final');
      expect(final.sides).toEqual(['c', 'b']);
      expect(final.winnerUserId).toBe('c');
      expect(final.decision).toEqual({ by: 'setup_order' });
    });

    it('bronsefinalen: taperen av første semifinale vinner', () => {
      const bronze = matchOf(play({ pairing: '13-24', front: [FOURS, FIVES, FIVES, FOURS], back }), 'bronze');
      expect(bronze.sides).toEqual(['c', 'b']);
      expect(bronze.winnerUserId).toBe('c');
      expect(bronze.decision).toEqual({ by: 'setup_order' });
    });
  });

  it('en finale som er lik etter hull 18, får også en vinner', () => {
    const result = play({
      front: [FOURS, FIVES, FOURS, FIVES],
      back: [[3, 4, 4, 4, 4, 4, 4, 4, 4], FOURS, [4, 4, 4, 4, 4, 4, 4, 3, 4], FIVES],
    });
    const final = matchOf(result, 'final');
    expect(final.match?.result?.formatted).toBe('AS');
    expect(final.winnerUserId).toBe('c');
    expect(final.decision).toEqual({ by: 'last_hole_won', holeNumber: 17 });
    expect(ranks(result)).toEqual({ c: 1, a: 2, b: 3, d: 4 });
  });
});

describe('semifinalen avgjort før hull 9', () => {
  const won: [Nine, Nine] = [
    [4, 4, 4, 4, 4, 9, 9, 9, 9],
    [5, 5, 5, 5, 5, 3, 3, 3, 3],
  ];

  it('5&4 på hull 5 gir finalisten fra hull 5', () => {
    const early = play({
      front: [won[0].slice(0, 5), won[1].slice(0, 5), FOURS.slice(0, 5), FIVES.slice(0, 5)],
    });
    expect(matchOf(early, 'sf1')).toMatchObject({ status: 'decided', winnerUserId: 'a' });
    expect(matchOf(early, 'final')).toMatchObject({ status: 'playing', sides: ['a', 'c'] });
  });

  it('slag på hull 6–9 endrer ikke matchen', () => {
    const sf1 = matchOf(play({ front: [...won, FOURS, FIVES] }), 'sf1');
    expect(sf1.match?.result).toMatchObject({ formatted: '5&4', decidedAtHole: 5 });
    expect(sf1.winnerUserId).toBe('a');
    expect(sf1.decision).toEqual({ by: 'play' });
  });
});

describe('slagene følger matchen hullet hører til', () => {
  // A (10) meets B (5) and wins, then D (20), who beat C (20).
  const handicaps: [number, number, number, number] = [10, 5, 20, 20];
  const front: [Nine, Nine, Nine, Nine] = [FOURS, [7, 7, 7, 7, 7, 7, 7, 7, 7], FIVES, FOURS];
  const strokes = (result: MiniCupResult, userId: string) =>
    FLAT.map((hole) => miniCupStrokesOnHole(result, userId, hole.number));

  it('A får slag i semifinalen og ingen i finalen', () => {
    const result = play({ handicaps, front });
    expect(matchOf(result, 'final').sides).toEqual(['a', 'd']);
    // Difference 5 in the semifinal: SI 1–5.
    expect(strokes(result, 'a')).toEqual([1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    // D plays off zero against C, then gets 10 against A: SI 10 falls on hole 10.
    expect(strokes(result, 'd')).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    // C gets 15 against B: SI 10–15.
    expect(strokes(result, 'c')).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0]);
  });

  it('slagene på hull 10–18 er ukjente til begge semifinalene er avgjort', () => {
    const waiting = play({ handicaps, front: [front[0], front[1], FIVES, FOURS.slice(0, 2)] });
    expect(strokes(waiting, 'a').slice(0, 9)).toEqual([1, 1, 1, 1, 1, 0, 0, 0, 0]);
    expect(strokes(waiting, 'a').slice(9)).toEqual(Array(9).fill(null));
    expect(miniCupStrokesOnHole(waiting, 'nobody', 1)).toBeNull();
  });

  it('forskjellen i par følger de ni hullene matchen går over', () => {
    // The women's par is one higher on holes 10 and 11 only, so the semifinal
    // gives nothing. Odd stroke indexes on the front nine and even on the back:
    // two strokes counted over all 18 holes would show on hole 1.
    const holes = FLAT.map((h) => ({
      ...h,
      strokeIndex: h.number <= 9 ? h.number * 2 - 1 : (h.number - 9) * 2,
      parByGender: { mens: 4, ladies: h.number === 10 || h.number === 11 ? 5 : 4, juniors: 4 },
    }));
    const result = computeMiniCup(config(), {
      players: [
        { ...player('a', 1), teeGender: 'ladies' },
        { ...player('b', 2), teeGender: 'mens' },
        player('c', 3),
        player('d', 4),
      ],
      holes,
      scores: scoresOf({ a: FOURS, b: FIVES, c: FOURS, d: FIVES }),
    });
    expect(miniCupStrokesOnHole(result, 'a', 1)).toBe(0);
    expect(miniCupStrokesOnHole(result, 'a', 2)).toBe(0);
    // Two strokes in the final, on index 1 and 2: hole 1 is not in the match.
    expect(matchOf(result, 'final').sides[0]).toBe('a');
    expect(miniCupStrokesOnHole(result, 'a', 10)).toBe(1);
    expect(miniCupStrokesOnHole(result, 'a', 11)).toBe(0);
  });
});

describe('en match som mangler hull', () => {
  const finished = scoresOf({
    a: [...FOURS, ...FOURS],
    b: [...FIVES, ...FIVES],
    c: [...FOURS, ...FIVES],
    d: [...FIVES, ...FOURS],
  });
  const on = (holes: ScoringHole[]) =>
    computeMiniCup(config(), {
      players: ['a', 'b', 'c', 'd'].map((id, i) => player(id, i + 1, i)),
      holes,
      scores: finished,
    });
  const undecided = { status: 'playing', winnerUserId: null, loserUserId: null, decision: null };

  it('uten hull i det hele tatt: ingen vinner', () => {
    const result = on([]);
    expect(matchOf(result, 'sf1')).toMatchObject({ ...undecided, match: { result: null } });
    expect(matchOf(result, 'final').status).toBe('waiting');
    expect(ranks(result)).toEqual({ a: null, b: null, c: null, d: null });
  });

  it('ett hull for lite på siste ni: semifinalene gjelder, finalene får ikke noe resultat', () => {
    const result = on(FLAT.slice(0, 17));
    expect(matchOf(result, 'sf1')).toMatchObject({ status: 'decided', winnerUserId: 'a' });
    expect(matchOf(result, 'final')).toMatchObject({ ...undecided, match: { result: null } });
    expect(matchOf(result, 'bronze')).toMatchObject(undecided);
  });
});

describe('et oppsett uten slagstempelet', () => {
  it('gir ingen matcher, aldri fullt handicap', () => {
    const unstamped: Record<string, unknown> = { ...config() };
    delete unstamped.match_strokes;
    const result = computeMiniCup(unstamped, { players: FRIENDS, holes: HOLES, scores: scoresOf(CARDS) });
    expect(result.matches).toEqual([]);
  });
});

describe('finalen venter', () => {
  const missing: [Nine, Nine, Nine, Nine] = [
    [4, 4, 4, 4, 4, 4, 4, 4, 4],
    [5, 5, 5, 5, 5, 5, 5, 5, 5],
    [3, 5, 4, 4, 4, 4, 4, 4, 4],
    [4, 4, 4, 4, 4, 4, 4, 4, null],
  ];
  const back: [Nine, Nine, Nine, Nine] = [[4], [4], [3], [4]];

  it('slag på hull 10 før semifinalen er ferdig: finalen venter', () => {
    const result = play({ front: missing, back });
    expect(matchOf(result, 'sf2')).toMatchObject({ status: 'playing', winnerUserId: null });
    expect(matchOf(result, 'final')).toMatchObject({
      status: 'waiting',
      sides: ['a', null],
      match: null,
      winnerUserId: null,
      decision: null,
    });
    expect(matchOf(result, 'bronze').sides).toEqual(['b', null]);
  });

  it('når slaget kommer, står finalen med riktige spillere og slaget på hull 10', () => {
    const complete: [Nine, Nine, Nine, Nine] = [missing[0], missing[1], missing[2], FOURS];
    const final = matchOf(play({ front: complete, back }), 'final');
    // C won hole 1 and D hole 2.
    expect(final.sides).toEqual(['a', 'd']);
    expect(final.match).toMatchObject({ holesPlayed: 1 });
  });

  it('ingen slag i det hele tatt: semifinalene er satt opp, og alle plasser er åpne', () => {
    const result = play({ front: [[], [], [], []] });
    expect(matchOf(result, 'sf1')).toMatchObject({ status: 'playing', sides: ['a', 'b'] });
    expect(matchOf(result, 'final').status).toBe('waiting');
    expect(result.players.map((p) => [p.userId, p.seat, p.rank])).toEqual([
      ['a', 1, null],
      ['b', 2, null],
      ['c', 3, null],
      ['d', 4, null],
    ]);
  });

  it('bare finalen er avgjort: plass 3 og 4 står åpne', () => {
    const result = play({
      front: [FOURS, FIVES, FOURS, FIVES],
      back: [FOURS, [5], FIVES, [5]],
    });
    expect(ranks(result)).toEqual({ a: 1, c: 2, b: null, d: null });
    expect(result.players.map((p) => p.userId)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('runden stopper med finalen åpen: finalistene står over bronsefinalen, uten plass', () => {
    // B and D are the finalists, so the order does not come from the seats.
    const front: [Nine, Nine, Nine, Nine] = [FIVES, FOURS, FIVES, FOURS];
    const list = (result: MiniCupResult) => result.players.map((p) => [p.userId, p.rank]);
    expect(list(play({ front, back: [FOURS, [4], FIVES, [4]] }))).toEqual([
      ['b', null],
      ['d', null],
      ['a', 3],
      ['c', 4],
    ]);
    // Both finals open: still the finalists first.
    expect(list(play({ front, back: [[4], [4], [4], [4]] })).map(([id]) => id)).toEqual(['b', 'd', 'a', 'c']);
  });
});

it('en rettelse i semifinalen bytter spillerne i finalen og bronsefinalen', () => {
  const back: [Nine, Nine, Nine, Nine] = [FOURS, FIVES, FIVES, FIVES];
  const before = play({ front: [FOURS, FIVES, FOURS, FIVES], back });
  expect(matchOf(before, 'final').sides).toEqual(['a', 'c']);

  const after = play({ front: [[6, 6, 6, 6, 6, 4, 4, 4, 4], FIVES, FOURS, FIVES], back });
  expect(matchOf(after, 'final').sides).toEqual(['b', 'c']);
  expect(matchOf(after, 'bronze').sides).toEqual(['a', 'd']);
  // The same strokes on the back nine, now in the other match.
  expect(matchOf(after, 'bronze').winnerUserId).toBe('a');
});

describe('mangelfulle data', () => {
  it('en ledig plass: matchen venter i stedet for å krasje', () => {
    const result = computeMiniCup(config(), {
      players: FRIENDS.slice(0, 3),
      holes: HOLES,
      scores: scoresOf(CARDS),
    });
    expect(matchOf(result, 'sf1').winnerUserId).toBe('selma');
    expect(matchOf(result, 'sf2')).toMatchObject({ status: 'waiting', sides: ['tuva', null] });
    expect(matchOf(result, 'final').status).toBe('waiting');
  });

  it('to spillere på samme plass: ingen av dem får matchen', () => {
    const result = computeMiniCup(config(), {
      players: [...FRIENDS.slice(0, 3), player('even', 3, 20)],
      holes: HOLES,
      scores: scoresOf(CARDS),
    });
    expect(matchOf(result, 'sf2')).toMatchObject({ status: 'waiting', sides: [null, null] });
  });

  it('et ugyldig oppsett gir ingen matcher og åpne plasser', () => {
    const broken = { ...config(), matches: [] };
    const result = computeMiniCup(broken, { players: FRIENDS, holes: HOLES, scores: scoresOf(CARDS) });
    expect(result.matches).toEqual([]);
    expect(ranks(result)).toEqual({ selma: null, aksel: null, tuva: null, even: null });
  });
});

describe('resolveMatchSide', () => {
  const seats = new Map([[1, 'a']]);
  const outcomes = new Map([['kvart1', { winnerUserId: 'x', loserUserId: 'y' }]]);

  it.each([
    [{ seat: 1 }, 'a'],
    [{ seat: 2 }, null],
    [{ winner_of: 'kvart1' }, 'x'],
    [{ loser_of: 'kvart1' }, 'y'],
    [{ winner_of: 'kvart2' }, null],
  ])('%o gir %s', (ref, expected) => {
    expect(resolveMatchSide(ref, seats, outcomes)).toBe(expected);
  });
});

describe('miniCupFinal', () => {
  const at = (through: number, tie?: MiniCupConfig['tie']) =>
    miniCupFinal(
      computeMiniCup(config({ tie }), {
        players: FRIENDS,
        holes: HOLES,
        scores: scoresOf(CARDS, through),
      }),
    );

  it('finnes ikke før begge semifinalene er avgjort', () => {
    expect(at(8)).toBeNull();
  });

  it('underveis: matchen mellom finalistene, uten vinner', () => {
    expect(at(13)).toMatchObject({ kind: 'singles_matchplay', holesPlayed: 4, result: null });
  });

  it('avgjort på banen: matchen slik matchplay for to regner den', () => {
    const final = at(18);
    expect(final?.sides.map((s) => s.userId)).toEqual(['selma', 'tuva']);
    expect(final?.result).toMatchObject({ winner: 'side1', formatted: '1up' });
  });

  it('lik etter hull 18: regelens vinner, og stillingen sier fortsatt at den endte likt', () => {
    const result = play({ front: [FOURS, FIVES, FOURS, FIVES], back: [FOURS, FOURS, FOURS, FOURS] });
    expect(matchOf(result, 'final').match?.result?.winner).toBe('tied');
    expect(miniCupFinal(result)?.result).toMatchObject({ winner: 'side1', formatted: 'AS' });
  });
});
