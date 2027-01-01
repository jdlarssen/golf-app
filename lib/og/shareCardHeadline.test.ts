import { describe, expect, it } from 'vitest';

import { FLAGGED_POINTS } from '@/lib/games/__fixtures__/flaggedPointsGames';
import { buildShareCardData, type ShareCardModel, type ShareCardRow } from '@/lib/games/buildShareCardData';
import type { KnockoutBracket } from '@/lib/knockout/setup';
import type { ModeResult } from '@/lib/scoring/modes/types';

import { createTranslator } from 'next-intl';
import messages from '@/messages/no.json';

import { brokenLines, headlineSpec, resultWords, scoreFigure, signedCount, type ShareResultT } from './shareCardHeadline';

function row(rank: number, members: string[], score: ShareCardRow['score']): ShareCardRow {
  return { rank, name: members.join(' / '), memberNames: members, score, isSharer: false };
}

function placement(winners: ShareCardRow[], extra: ShareCardRow[] = []): ShareCardModel {
  return {
    band: 'placement',
    podium: [...winners, ...extra],
    winners,
    sharerStrip: null,
    match: null,
    sideTournaments: [],
  };
}

const POINTS_38 = { kind: 'points', value: 38 } as const;

describe('headlineSpec — placement', () => {
  it('one winner: first name and the points', () => {
    expect(headlineSpec(placement([row(1, ['Marte L.'], POINTS_38)]))).toEqual({
      kind: 'won',
      names: ['Marte'],
      result: { kind: 'points', value: 38 },
    });
  });

  it('a tie for first names everyone', () => {
    const spec = headlineSpec(
      placement([row(1, ['Marte L.'], POINTS_38), row(1, ['Jonas B.'], POINTS_38)]),
    );
    expect(spec).toEqual({
      kind: 'shared',
      names: ['Marte', 'Jonas'],
      result: { kind: 'points', value: 38 },
    });
  });

  it('a team of four that wins alone gets all four names', () => {
    const spec = headlineSpec(
      placement([row(1, ['Marte L.', 'Jonas B.', 'Ola N.', 'Kari H.'], POINTS_38)]),
    );
    expect(spec).toMatchObject({ kind: 'won', names: ['Marte', 'Jonas', 'Ola', 'Kari'] });
  });

  it('two teams of two tied: four names still fit', () => {
    const spec = headlineSpec(
      placement([
        row(1, ['Marte L.', 'Jonas B.'], POINTS_38),
        row(1, ['Ola N.', 'Kari H.'], POINTS_38),
      ]),
    );
    expect(spec).toMatchObject({ kind: 'shared', names: ['Marte', 'Jonas', 'Ola', 'Kari'] });
  });

  it('two teams of four tied: no names, «Delt seier»', () => {
    const spec = headlineSpec(
      placement([
        row(1, ['A', 'B', 'C', 'D'], POINTS_38),
        row(1, ['E', 'F', 'G', 'H'], POINTS_38),
      ]),
    );
    expect(spec).toEqual({
      kind: 'sharedMany',
      result: { kind: 'points', value: 38 },
    });
  });

  it.each([
    ['skins', { kind: 'skins', value: 6 }],
    ['vs par', { kind: 'vsPar', label: '−4' }],
    ['even par', { kind: 'vsPar', label: 'E' }],
  ] as const)('carries the %s result as scored', (_label, score) => {
    const spec = headlineSpec(placement([row(1, ['Marte L.'], score)]));
    expect(spec).toMatchObject({ kind: 'won', result: score });
  });

  it('four tied singles are all named', () => {
    const rows = ['Marte L.', 'Jonas B.', 'Ola N.', 'Kari H.'].map((n) => row(1, [n], POINTS_38));
    expect(headlineSpec(placement(rows))).toMatchObject({
      kind: 'shared',
      names: ['Marte', 'Jonas', 'Ola', 'Kari'],
    });
  });

  it('two winners with the same first name keep their public names', () => {
    const spec = headlineSpec(
      placement([row(1, ['Ole H.'], POINTS_38), row(1, ['Ole B.'], POINTS_38)]),
    );
    expect(spec).toMatchObject({ kind: 'shared', names: ['Ole H.', 'Ole B.'] });
  });

  it('only the colliding names are lengthened', () => {
    const spec = headlineSpec(
      placement([row(1, ['Ole H.', 'Kari N.'], POINTS_38), row(1, ['Ole B.'], POINTS_38)]),
    );
    expect(spec).toMatchObject({ names: ['Ole H.', 'Kari', 'Ole B.'] });
  });

  it('five tied singles read «Delt seier»', () => {
    const rows = ['A', 'B', 'C', 'D', 'E'].map((n) => row(1, [n], POINTS_38));
    expect(headlineSpec(placement(rows))).toMatchObject({ kind: 'sharedMany' });
  });

  it('skins nobody won (no winners) is just «finished»', () => {
    expect(headlineSpec(placement([], [row(1, ['A'], { kind: 'skins', value: 0 })]))).toEqual({
      kind: 'finished',
    });
  });

  it('a round of Byttelag where nobody won a point has no winner (#3209)', () => {
    const rows = ['A', 'B', 'C', 'D'].map((n) => row(1, [n], { kind: 'points', value: 0 }));
    expect(headlineSpec(placement([], rows))).toEqual({ kind: 'noWinner' });
  });

  it('a card without a model is «finished»', () => {
    expect(headlineSpec(null)).toEqual({ kind: 'finished' });
  });
});

describe('headlineSpec — matchplay', () => {
  function match(
    headline: NonNullable<ShareCardModel['match']>['headline'],
    won: [boolean, boolean],
  ): ShareCardModel {
    return {
      band: 'matchplay',
      podium: [],
      winners: [],
      sharerStrip: null,
      sideTournaments: [],
      match: {
        sharerOutcome: null,
        headline,
        sides: [
          { name: 'Marte L. / Jonas B.', memberNames: ['Marte L.', 'Jonas B.'], won: won[0] },
          { name: 'Ola N.', memberNames: ['Ola N.'], won: won[1] },
        ],
      },
    };
  }

  it('names the winning side by first names', () => {
    expect(
      headlineSpec(match({ kind: 'winner', winnerName: 'x', margin: '3&2' }, [true, false])),
    ).toEqual({ kind: 'matchWon', names: ['Marte', 'Jonas'], margin: '3&2' });
  });

  it('side 2 can win', () => {
    expect(
      headlineSpec(match({ kind: 'winner', winnerName: 'x', margin: '2up' }, [false, true])),
    ).toEqual({ kind: 'matchWon', names: ['Ola'], margin: '2up' });
  });

  it('halved', () => {
    expect(headlineSpec(match({ kind: 'tied' }, [false, false]))).toEqual({ kind: 'tied' });
  });

  it('no result yet is «finished»', () => {
    expect(headlineSpec(match({ kind: 'undecided' }, [false, false]))).toEqual({
      kind: 'finished',
    });
  });
});

describe('signedCount', () => {
  const points = (n: number) => `${n} points`;

  it('sets a real minus sign on a negative count', () => {
    expect(signedCount(-3, points)).toBe('\u22123 points');
  });

  it('leaves zero and positive counts alone', () => {
    expect(signedCount(0, points)).toBe('0 points');
    expect(signedCount(38, points)).toBe('38 points');
  });

  it('words the absolute value, so the plural follows the size', () => {
    const word = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
    expect(signedCount(-1, word)).toBe('\u22121 point');
  });
});

describe('scoreFigure', () => {
  it.each([
    [{ kind: 'points', value: 38 }, '38'],
    [{ kind: 'points', value: -3 }, '\u22123'],
    [{ kind: 'skins', value: 6 }, '6'],
    [{ kind: 'vsPar', label: '\u22124' }, '\u22124'],
    [{ kind: 'vsPar', label: 'E' }, 'E'],
  ] as const)('%j → %s', (score, expected) => {
    expect(scoreFigure(score)).toBe(expected);
  });
});

describe('resultWords — the result as the headline words it (#2625)', () => {
  const t = createTranslator({ locale: 'no', messages, namespace: 'leaderboard.shareCard' }) as unknown as ShareResultT;
  it.each([
    // No hole played: the dash stands alone, as in the round report's facts.
    [{ kind: 'vsPar', label: '\u2014' }, { text: '\u2014', at: true }],
    [{ kind: 'vsPar', label: '\u22124' }, { text: '\u22124', at: true }],
    [{ kind: 'vsPar', label: 'E' }, { text: 'par', at: true }],
    [{ kind: 'points', value: 38 }, { text: '38 poeng', at: false }],
    [{ kind: 'points', value: -3 }, { text: '\u22123 poeng', at: false }],
    [{ kind: 'skins', value: 6 }, { text: '6 skins', at: false }],
  ] as const)('%j → %j', (score, expected) => {
    expect(resultWords(score, t)).toEqual(expected);
  });
});

// #2712, #2850 (owner 12.11): a league flight has no place and no win, alone
// or with others, so the card says it was approved.
describe('headlineSpec — a league flight (#2712, #2850)', () => {
  const alone = placement([row(1, ['Siri S.'], { kind: 'points', value: 29 })]);
  it('one player in a league flight: approved, no «vant»', () => {
    expect(headlineSpec(alone, { leagueFlight: true })).toEqual({ kind: 'approved' });
  });
  it('the same card outside a league names the winner', () => {
    expect(headlineSpec(alone)).toMatchObject({ kind: 'won', names: ['Siri'] });
  });
  it('a league flight of two: approved, no winner', () => {
    const two = placement([row(1, ['Siri S.'], POINTS_38)], [row(2, ['Ola N.'], { kind: 'points', value: 30 })]);
    expect(headlineSpec(two, { leagueFlight: true })).toEqual({ kind: 'approved' });
  });
  it('two outside a league name the winner', () => {
    const two = placement([row(1, ['Siri S.'], POINTS_38)], [row(2, ['Ola N.'], { kind: 'points', value: 30 })]);
    expect(headlineSpec(two)).toMatchObject({ kind: 'won', names: ['Siri'] });
  });
});

// #2738: a points game the #2625 flag ranked on par pace wins on its points:
// «Karl vant med 25 poeng», never «vant på +3 mot par».
describe('the headline of a points game with the #2625 flag (#2738)', () => {
  const t = createTranslator({ locale: 'no', messages, namespace: 'leaderboard.shareCard' }) as unknown as ShareResultT;
  const nameByUserId = new Map([
    ['u1', 'Karl B.'],
    ['u2', 'Jørgen L.'],
    ['u3', 'Ola N.'],
    ['u4', 'Kari H.'],
  ]);
  const spec = (result: ModeResult) =>
    headlineSpec(buildShareCardData({ result, nameByUserId, sharerId: null, parByHole: new Map(), sideWinners: [] }));

  it.each([
    ['the round of 30.10', FLAGGED_POINTS.prodRound, ['Karl'], '25 poeng'],
    ['solo stableford mid-round', FLAGGED_POINTS.solo, ['Jørgen'], '22 poeng'],
    ['team stableford mid-round', FLAGGED_POINTS.team, ['Ola', 'Kari'], '22 poeng'],
    ['patsome mid-round', FLAGGED_POINTS.patsome, ['Ola', 'Kari'], '22 poeng'],
  ] as const)('%s', (_name, result, names, words) => {
    const headline = spec(result);
    if (headline.kind !== 'won') throw new Error(`expected a winner, got ${headline.kind}`);
    expect(headline.names).toEqual(names);
    expect(resultWords(headline.result, t)).toEqual({ text: words, at: false });
  });
});

describe('headlineSpec — a minicup (#3199)', () => {
  const cup = (names: string[], ranks: (number | null)[] = [1, 2, 3, 4]): ShareCardModel => ({
    ...placement([]),
    band: 'matchplay',
    cupPlaces: names.map((name, i) => ({ rank: ranks[i], name, memberNames: [name] })),
  });

  it('names the winner by first name', () => {
    expect(headlineSpec(cup(['Selma L.', 'Tuva M.', 'Even A.', 'Aksel B.']))).toEqual({ kind: 'cupWon', name: 'Selma' });
  });

  it('says which one when two of the four share a first name', () => {
    expect(headlineSpec(cup(['Selma L.', 'Tuva M.', 'Selma B.', 'Aksel B.']))).toEqual({
      kind: 'cupWon',
      name: 'Selma L.',
    });
  });

  it('an open final has no winner to name', () => {
    expect(headlineSpec(cup(['Selma L.', 'Tuva M.', 'Even A.', 'Aksel B.'], [null, null, 3, 4]))).toEqual({
      kind: 'finished',
    });
  });
});

// The drawing «Delekortet» for eight and sixteen (#3199).
describe('headlineSpec: a ball in a knockout', () => {
  const ball = (cupBall: KnockoutBracket, ranks: (number | null)[]): ShareCardModel => ({
    ...placement([]),
    band: 'matchplay',
    cupPlaces: ['Anna L.', 'Bo M.', 'Cato A.', 'Dina B.'].map((name, i) => ({ rank: ranks[i], name, memberNames: [name] })),
    cupBall,
  });

  it('round 1 says what number 1 goes on to, and nobody has won', () => {
    expect(headlineSpec(ball({ size: 8, round: 1, ball: 1 }, [1, 2, 3, 4]))).toEqual({ kind: 'cupNext', name: 'Anna', match: 'final' });
    expect(headlineSpec(ball({ size: 16, round: 1, ball: 3 }, [1, 2, 3, 4]))).toEqual({
      kind: 'cupNext',
      name: 'Anna',
      match: 'semifinal',
    });
  });

  it('round 2 says who won the knockout, or which place number 1 in the ball got', () => {
    expect(headlineSpec(ball({ size: 8, round: 2, ball: 1 }, [1, 2, 3, 4]))).toEqual({ kind: 'cupWon', name: 'Anna' });
    expect(headlineSpec(ball({ size: 16, round: 2, ball: 4 }, [13, 14, 15, 16]))).toEqual({
      kind: 'cupPlace',
      name: 'Anna',
      place: 13,
    });
    expect(headlineSpec(ball({ size: 16, round: 2, ball: 4 }, [null, null, 15, 16]))).toEqual({ kind: 'finished' });
  });

  it('breaks where the text says', () => {
    expect(brokenLines('Anna er\ni semifinalen').map((line) => line.map((w) => w.text))).toEqual([
      ['Anna', 'er'],
      ['i', 'semifinalen'],
    ]);
  });
});
