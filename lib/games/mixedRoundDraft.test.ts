import { describe, expect, it } from 'vitest';
import { FOUR_SEAT_PAIRINGS } from './fourSeats';
import {
  buildMixedRoundConfig,
  MIXED_ROUND_READY_SETUPS,
  readMixedRoundConfig,
  type MixedRoundPart,
} from './mixedRound';
import {
  changePart,
  draftFact,
  draftForTemplate,
  draftName,
  emptyStretches,
  filledStretches,
  isDraftReady,
  markHole,
  newPart,
  putPart,
  shuffleTeams,
  tieChoices,
  type MixedRoundPartChange,
  type MixedRoundTemplate,
} from './mixedRoundDraft';

const bestBall = (from: number, to: number, fields: object = {}) =>
  ({ from, to, game: 'best_ball', pairing: '12-34', per: 'hole', points: 1, ...fields }) as MixedRoundPart;
const singles = (from: number, to: number, fields: object = {}) =>
  ({ from, to, game: 'singles', pairing: '12-34', per: 'hole', tie: 'none', points: 1, ...fields }) as MixedRoundPart;
const all = (from: number, to: number, fields: object = {}) =>
  ({ from, to, game: 'all', per: 'hole', tie: 'none', points: 1, ...fields }) as MixedRoundPart;

const PAR_2 = { pairing: '13-24' };
const without = (parts: MixedRoundPart[], part: MixedRoundPart) => parts.filter((other) => other !== part);
/** Opens the part that has the hole, changes it and saves. */
function edit(parts: MixedRoundPart[], hole: number, change: MixedRoundPartChange): MixedRoundPart[] {
  const part = parts.find(({ from, to }) => from <= hole && hole <= to)!;
  return putPart(parts, changePart(part, change, without(parts, part)));
}
/** Sets up a stretch that has no game. */
const add = (parts: MixedRoundPart[], game: MixedRoundPart['game'], from: number, to: number) =>
  putPart(parts, newPart(game, { from, to }, parts));
const stretches = (template: MixedRoundTemplate, parts: MixedRoundPart[]) =>
  emptyStretches({ template, parts }).map(({ from, to }) => `${from}–${to}`);

/** 1–4 best ball, 5–9 all against all, 10–18 singles, made by hand. */
const BY_HAND = add(add(add([], 'best_ball', 1, 4), 'all', 5, 9), 'singles', 10, 18);

describe('a new setup', () => {
  it.each<[MixedRoundTemplate, string[]]>([
    ['nine_nine', ['1–9', '10–18']],
    ['six_six_six', []],
    ['three_by_six', []],
    ['own', ['1–18']],
  ])('%s has these holes left', (template, left) => {
    const draft = draftForTemplate(template);
    expect(stretches(template, draft.parts)).toEqual(left);
    expect(isDraftReady(draft)).toBe(left.length === 0);
  });

  it('starts on the standard rules, and keeps the ones chosen when the card changes', () => {
    expect(draftForTemplate('nine_nine')).toMatchObject({
      scoring: 'net',
      allowance: { best_ball: 90, own: 100 },
      withdrawal: 'play_on',
    });
    const chosen = { scoring: 'gross', allowance: { best_ball: 80, own: 95 }, withdrawal: 'stop' } as const;
    expect(draftForTemplate('own', { ...draftForTemplate('six_six_six'), ...chosen })).toEqual({
      template: 'own',
      parts: [],
      ...chosen,
    });
  });

  it('a new part has the standard, and only the keys its game has', () => {
    expect(newPart('best_ball', { from: 1, to: 9 }, [])).toEqual(bestBall(1, 9));
    expect(newPart('singles', { from: 1, to: 9 }, [])).toEqual(singles(1, 9));
    expect(newPart('all', { from: 1, to: 9 }, [])).toEqual(all(1, 9));
  });

  it.each([
    ['1–9 first', [1, 9], [10, 18]],
    ['10–18 first', [10, 18], [1, 9]],
  ])('in 9 + 9 the part set up first gets the first pair, and the other the second: %s', (_name, one, two) => {
    const parts = add(add([], 'best_ball', one[0], one[1]), 'best_ball', two[0], two[1]);
    const pairOf = (from: number) => parts.find((p) => p.from === from);
    expect(pairOf(one[0])).toMatchObject({ pairing: '12-34' });
    expect(pairOf(two[0])).toMatchObject({ pairing: '13-24' });
  });

  it('suggests the pair used on the fewest holes, not in the fewest parts', () => {
    const parts = [bestBall(1, 2), bestBall(3, 4), singles(5, 10, PAR_2), bestBall(11, 15, { pairing: '14-23' })];
    expect(newPart('best_ball', { from: 16, to: 18 }, parts)).toMatchObject({ pairing: '12-34' });
  });
});

describe('saving a part', () => {
  it('a: three parts by hand', () => {
    expect(stretches('own', add([], 'best_ball', 1, 4))).toEqual(['5–18']);
    expect(stretches('own', add(add([], 'best_ball', 1, 4), 'all', 5, 9))).toEqual(['10–18']);
    expect(BY_HAND).toEqual([bestBall(1, 4), all(5, 9), singles(10, 18, PAR_2)]);
  });

  const TAKEN_OUT = edit(BY_HAND, 10, { from: 12, to: 12, game: 'all', points: 2 });

  it('b: hole 12 out of 10–18 makes three parts, also with nothing else changed', () => {
    expect(TAKEN_OUT.slice(2)).toEqual([singles(10, 11, PAR_2), all(12, 12, { points: 2 }), singles(13, 18, PAR_2)]);
    expect(edit(BY_HAND, 10, { from: 12, to: 12 }).slice(2)).toEqual([
      singles(10, 11, PAR_2),
      singles(12, 12, PAR_2),
      singles(13, 18, PAR_2),
    ]);
  });

  it('c: a part that takes all the holes of others removes them', () => {
    expect(edit(TAKEN_OUT, 13, { from: 10, to: 18 })).toEqual([bestBall(1, 4), all(5, 9), singles(10, 18, PAR_2)]);
  });

  it('d: the part it was made from keeps the rest, with its old rules', () => {
    const longer = edit(BY_HAND, 5, { from: 3, to: 9 });
    expect(longer.slice(0, 2)).toEqual([bestBall(1, 2), all(3, 9)]);
    expect(edit(longer, 3, { to: 7, points: 2 }).slice(1, 3)).toEqual([all(3, 7, { points: 2 }), all(8, 9)]);
  });

  it('e: the points for a part are not divided', () => {
    const total = { ...PAR_2, per: 'part', points: 3 };
    expect(edit([all(1, 9), singles(10, 18, total)], 10, { from: 12, to: 12 }).slice(1)).toEqual([
      singles(10, 11, total),
      singles(12, 12, { ...total, per: 'hole' }),
      singles(13, 18, total),
    ]);
  });

  it('f: a part of one hole cannot move its point', () => {
    expect(edit([all(4, 6, { tie: 'carry' })], 4, { from: 5, to: 5 })).toEqual([all(4, 4), all(5, 5), all(6, 6)]);
  });

  it('g: 1–4 of 9 + 9', () => {
    const parts = add([], 'best_ball', 1, 4);
    expect(stretches('nine_nine', parts)).toEqual(['5–9', '10–18']);
  });

  it('the same part saved twice gives the same answer, and two alike stay two', () => {
    const part = all(12, 14);
    expect(putPart(putPart(BY_HAND, part), part)).toEqual(putPart(BY_HAND, part));
    expect(putPart([all(1, 3)], all(4, 6))).toEqual([all(1, 3), all(4, 6)]);
  });
});

describe('two best balls after each other have different teams', () => {
  const PAR_3 = { pairing: '14-23' };
  const teams = (parts: MixedRoundPart[]) =>
    parts.map((p) => `${p.from}–${p.to} ${p.game === 'all' ? 'all' : p.pairing}`);

  it.each<[string, MixedRoundPart[], MixedRoundPart, string[]]>([
    ['one hole of another game in the middle', [bestBall(1, 18)], all(12, 12), ['1–11 12-34', '12–12 all', '13–18 13-24']],
    ['singles in the middle', [bestBall(1, 18)], singles(7, 12), ['1–6 12-34', '7–12 12-34', '13–18 13-24']],
    ['the saved part keeps its teams, and both rests get new ones', [bestBall(1, 18)], bestBall(5, 9), ['1–4 13-24', '5–9 12-34', '10–18 14-23']],
    ['the rest after a shorter part', [bestBall(1, 9), all(10, 18)], bestBall(1, 4), ['1–4 12-34', '5–9 13-24', '10–18 all']],
    ['a rest that differs keeps its teams', [bestBall(1, 9), bestBall(10, 18, PAR_2)], all(8, 12), ['1–7 12-34', '8–12 all', '13–18 13-24']],
    ['parts nobody touched stay, also when they become neighbours', [bestBall(1, 6), bestBall(7, 12, PAR_2), bestBall(13, 18)], all(7, 12), ['1–6 12-34', '7–12 all', '13–18 12-34']],
    ['the rests of singles keep their pairs', [singles(1, 18)], all(12, 12), ['1–11 12-34', '12–12 all', '13–18 12-34']],
  ])('%s', (_name, parts, saved, expected) => {
    expect(teams(putPart(parts, saved))).toEqual(expected);
    expect(putPart(putPart(parts, saved), saved)).toEqual(putPart(parts, saved));
  });

  it('a rest keeps every rule but the teams', () => {
    const rules = { per: 'part', points: 3 };
    expect(putPart([bestBall(1, 18, rules)], all(12, 12))[2]).toEqual(bestBall(13, 18, { ...rules, ...PAR_2 }));
  });

  it.each<[string, MixedRoundPart[], number, number, string]>([
    ['between two, the third', [bestBall(1, 3), bestBall(7, 9, PAR_2)], 4, 6, '14-23'],
    ['not the first when it is level', [bestBall(1, 3), bestBall(7, 9, PAR_2), bestBall(13, 15, PAR_3)], 4, 6, '14-23'],
    ['past a part without teams', [bestBall(1, 3), all(4, 6), singles(10, 18, PAR_2)], 7, 9, '14-23'],
    ['not the least used when it is next to it', [bestBall(1, 9), bestBall(10, 15, PAR_2), singles(16, 16, PAR_3)], 17, 18, '14-23'],
    ['over the end of another part', [bestBall(1, 9), bestBall(10, 18, PAR_2)], 8, 12, '14-23'],
  ])('a new best ball: %s', (_name, parts, from, to, pairing) => {
    expect(newPart('best_ball', { from, to }, parts)).toMatchObject({ pairing });
  });

  it('singles made into best ball: new teams only when a neighbour has the same', () => {
    const { parts } = MIXED_ROUND_READY_SETUPS.three_by_six;
    expect(teams(edit(parts, 11, { game: 'best_ball' }))).toEqual([
      '1–3 12-34', '4–6 all', '7–9 13-24', '10–12 12-34', '13–15 14-23', '16–18 all',
    ]);
    // The pair stays when it is free, and when the organiser picks it in the same change.
    expect(changePart(singles(10, 18, PAR_3), { game: 'best_ball' }, [bestBall(1, 9)])).toEqual(bestBall(10, 18, PAR_3));
    expect(changePart(singles(10, 18), { game: 'best_ball', pairing: '12-34' }, [bestBall(1, 9)])).toEqual(bestBall(10, 18));
  });

  it('a new part that was singles first', () => {
    const others = [bestBall(1, 6), bestBall(7, 12, PAR_2), bestBall(13, 15, PAR_3)];
    const first = newPart('singles', { from: 16, to: 18 }, others);
    expect(first).toMatchObject(PAR_3);
    expect(changePart(first, { game: 'best_ball' }, others)).toEqual(bestBall(16, 18));
  });

  it.each<[string, MixedRoundPartChange]>([
    ['the holes', { to: 16 }],
    ['the points', { points: 3 }],
    ['per part', { per: 'part' }],
    ['best ball again', { game: 'best_ball' }],
  ])('a best ball keeps the teams the organiser gave it: %s', (_name, change) => {
    expect(changePart(bestBall(10, 18), change, [bestBall(1, 9)])).toMatchObject({ pairing: '12-34' });
  });

  it('«Bland lagene» keeps them different, through all three splits', () => {
    const parts = putPart([bestBall(1, 18)], all(12, 12));
    const once = shuffleTeams(parts);
    expect(teams(once)).toEqual(['1–11 13-24', '12–12 all', '13–18 14-23']);
    expect(teams(shuffleTeams(once))).toEqual(['1–11 14-23', '12–12 all', '13–18 12-34']);
    expect(shuffleTeams(shuffleTeams(once))).toEqual(parts);
  });
});

describe('the holes picked on the page', () => {
  it.each<[string, number[], [number, number, boolean]]>([
    ['one tap', [4], [4, 4, true]],
    ['first and last', [1, 4], [1, 4, false]],
    ['backwards', [9, 5], [5, 9, false]],
    ['the same hole twice', [12, 12], [12, 12, false]],
    ['a third tap starts over', [1, 4, 7], [7, 7, true]],
  ])('%s', (_name, taps, [from, to, open]) => {
    const mark = taps.reduce<ReturnType<typeof markHole> | null>(markHole, null);
    expect(mark).toEqual({ from, to, open });
  });

  it('the holes of a part are a finished pick, so the first tap starts over', () => {
    expect(markHole({ from: 1, to: 9 }, 5)).toEqual({ from: 5, to: 5, open: true });
  });

  it('neighbours with a game are one stretch', () => {
    const filled = (parts: MixedRoundPart[]) => filledStretches(parts).map(({ from, to }) => `${from}–${to}`);
    expect(filled([])).toEqual([]);
    expect(filled([bestBall(1, 4), all(10, 12)])).toEqual(['1–4', '10–12']);
    expect(filled([bestBall(1, 9), all(10, 12)])).toEqual(['1–12']);
  });
});

describe('changing a part', () => {
  const others = [bestBall(1, 9)];
  it.each<[string, MixedRoundPart, MixedRoundPartChange, MixedRoundPart]>([
    ['one hole gives points on the hole', singles(10, 18, { per: 'part' }), { from: 12, to: 12 }, singles(12, 12)],
    ['a moved point needs all against all', all(10, 18, { tie: 'carry' }), { game: 'singles' }, singles(10, 18, PAR_2)],
    ['a moved point needs points on every hole', all(10, 18, { tie: 'carry' }), { per: 'part' }, all(10, 18, { per: 'part' })],
    ['a moved point needs two holes', all(10, 18, { tie: 'carry' }), { to: 10 }, all(10, 10)],
    ['a moved point stays when it fits', all(10, 18, { tie: 'carry' }), { to: 11, points: 3 }, all(10, 11, { tie: 'carry', points: 3 })],
    ['half stays from singles to all against all', singles(10, 18, { tie: 'half' }), { game: 'all' }, all(10, 18, { tie: 'half' })],
    ['best ball has no rule for a level hole', singles(10, 18, { tie: 'half', points: 4, ...PAR_2 }), { game: 'best_ball' }, bestBall(10, 18, { points: 4, ...PAR_2 })],
    ['the pair stays between best ball and singles', bestBall(10, 18, { pairing: '14-23' }), { game: 'singles' }, singles(10, 18, { pairing: '14-23' })],
    ['the pair is suggested anew after all against all', all(10, 18), { game: 'best_ball' }, bestBall(10, 18, PAR_2)],
    ['the points for a part stay with another game', singles(10, 18, { per: 'part', points: 5 }), { game: 'all' }, all(10, 18, { per: 'part', points: 5 })],
  ])('%s', (_name, part, change, expected) => {
    expect(changePart(part, change, others)).toEqual(expected);
  });

  it.each([
    ['best ball', bestBall(1, 9), []],
    ['singles', singles(1, 9), ['none', 'half']],
    ['all against all', all(1, 9), ['none', 'half', 'carry']],
    ['all against all for the part', all(1, 9, { per: 'part' }), ['none', 'half']],
    ['all against all on one hole', all(9, 9), ['none', 'half']],
  ])('the choices for a level hole: %s', (_name, part, choices) => {
    expect(tieChoices(part)).toEqual(choices);
  });
});

describe('«Bland lagene»', () => {
  it.each(['six_six_six', 'three_by_six'] as const)('every pair is still a team on equally many holes: %s', (name) => {
    const { parts } = MIXED_ROUND_READY_SETUPS[name];
    const once = shuffleTeams(parts);
    const holesPerPair = FOUR_SEAT_PAIRINGS.map((pairing) =>
      once.reduce((sum, p) => sum + (p.game === 'best_ball' && p.pairing === pairing ? p.to - p.from + 1 : 0), 0),
    );
    expect(new Set(holesPerPair).size).toBe(1);
    expect(once).not.toEqual(parts);
    expect(shuffleTeams(shuffleTeams(once))).toEqual(parts);
  });

  it('moves nothing but the pairs', () => {
    expect(shuffleTeams([singles(1, 9, { per: 'part', points: 3 }), all(10, 18)])).toEqual([
      singles(1, 9, { per: 'part', points: 3, ...PAR_2 }),
      all(10, 18),
    ]);
  });
});

describe('the name and the sentence', () => {
  it.each<[string, MixedRoundTemplate, MixedRoundPart[], MixedRoundTemplate]>([
    ['9 + 9 without a game', 'nine_nine', [], 'nine_nine'],
    ['two halves by hand', 'own', [all(1, 9), all(10, 18)], 'nine_nine'],
    ['9 + 9 cut in three', 'nine_nine', [bestBall(1, 4)], 'own'],
    ['6 + 6 + 6 with another game in the middle', 'six_six_six', [bestBall(1, 6), all(7, 12), bestBall(13, 18)], 'six_six_six'],
    ['six by three', 'three_by_six', MIXED_ROUND_READY_SETUPS.three_by_six.parts, 'three_by_six'],
    ['by hand', 'own', BY_HAND, 'own'],
    ['nothing yet', 'own', [], 'own'],
    ['one game all the way', 'own', [all(1, 18)], 'own'],
  ])('%s', (_name, template, parts, name) => {
    expect(draftName({ template, parts })).toBe(name);
  });

  it.each<[string, MixedRoundPart[], ReturnType<typeof draftFact>]>([
    ['6 + 6 + 6', MIXED_ROUND_READY_SETUPS.six_six_six.parts, { kind: 'every_pair', holes: 6 }],
    ['six by three', MIXED_ROUND_READY_SETUPS.three_by_six.parts, { kind: 'every_pair', holes: 3 }],
    ['two teams of nine', [bestBall(1, 9), bestBall(10, 18, PAR_2)], { kind: 'one_switch' }],
    ['the switch after hole 4', [bestBall(1, 4), bestBall(5, 9, PAR_2), bestBall(10, 18, PAR_2)], { kind: 'one_switch' }],
    ['the same team all the way', [bestBall(1, 9), bestBall(10, 18)], null],
    ['best ball on the first nine', [bestBall(1, 9), singles(10, 18)], { kind: 'first_nine' }],
    ['best ball on the last nine', [singles(1, 9), bestBall(10, 18)], null],
    ['no teams', [all(1, 18)], null],
    ['not finished', [bestBall(1, 9)], null],
  ])('%s', (_name, parts, fact) => {
    expect(draftFact({ ...draftForTemplate('own'), parts })).toEqual(fact);
  });
});

describe('what is stored', () => {
  const stored = (parts: MixedRoundPart[]) => readMixedRoundConfig(buildMixedRoundConfig({ parts }));

  it.each(['six_six_six', 'three_by_six'] as const)('%s goes through unchanged', (template) => {
    expect(buildMixedRoundConfig(draftForTemplate(template))).toEqual(MIXED_ROUND_READY_SETUPS[template]);
  });

  it('a finished setup is read by the engine after every change on the sheet, in every order', () => {
    const changes: MixedRoundPartChange[] = [
      { game: 'all' },
      { tie: 'carry' },
      { per: 'part' },
      { tie: 'half' },
      { game: 'singles' },
      { from: 12, to: 12 },
      { game: 'best_ball' },
      { from: 8, to: 14 },
      { points: 5 },
      { pairing: '14-23' },
    ];
    for (const first of changes) {
      for (const second of changes) {
        for (const third of changes) {
          const parts = [first, second, third].reduce((now, change, i) => edit(now, [10, 12, 3][i], change), BY_HAND);
          expect(emptyStretches({ template: 'own', parts })).toEqual([]);
          expect(stored(parts), JSON.stringify([first, second, third])).not.toBeNull();
          expect(stored(shuffleTeams(parts))).not.toBeNull();
        }
      }
    }
  });
});
