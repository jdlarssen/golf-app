import { describe, it, expect } from 'vitest';
import { ROUND_TEMPLATES } from './cupTemplates';
import { validateRoundSetup, type RoundSetup } from './roundBuild';
import {
  buildGroups,
  carrySwaps,
  draftFromSaved,
  draftTotals,
  everyNthHole,
  gameOn,
  intervalOf,
  newGame,
  newPart,
  partKey,
  pushedOutBy,
  regroup,
  samePoints,
  singlesOn,
  swapOpponents,
  teamBallStretches,
  toRoundSetup,
  tradePlayers,
  withGame,
  withPart,
  withScoring,
  withWinPoints,
  type DraftGame,
  type DraftGroup,
  type SavedRound,
} from './roundDraft';

const players = (...ids: [string, number][]) => ids.map(([id, hcpIndex]) => ({ id, hcpIndex }));
const RANK: Record<string, number> = { selma: 5, aksel: 12, even: 3, tuva: 20, ola: 7, kari: 9, per: 8, anne: 30 };
const rank = (id: string) => RANK[id];
const FOUR: DraftGroup = { team1: ['selma', 'aksel'], team2: ['even', 'tuva'], swapped: [] };
const OTHER: DraftGroup = { team1: ['ola', 'kari'], team2: ['per', 'anne'], swapped: [] };

/** What `loadSavedRound` reads back after the setup is written. */
function saved(setup: RoundSetup): SavedRound {
  return {
    cardIds: setup.groups.map((_, i) => `card-${i}`),
    started: false,
    groups: setup.groups.map((g) => ({
      team1: g.players.filter((p) => p.team === 1).map((p) => p.userId).sort(),
      team2: g.players.filter((p) => p.team === 2).map((p) => p.userId).sort(),
      matches: setup.matches.map(({ id, ...match }) => ({
        ...match,
        side1: [...g.sides[id].side1],
        side2: [...g.sides[id].side2],
      })),
    })),
  };
}

describe('the templates', () => {
  // The numbers on the owner's drawing of the template choice.
  it.each([
    ['Best ball + singler', { matches: 6, points: 6 }],
    ['Bare singler', { matches: 2, points: 4 }],
    ['Klassisk cup', { matches: 4, points: 4 }],
    ['Splittet cup-dag', { matches: 4, points: 4 }],
  ])('%s gives a group %o', (name, totals) => {
    const template = ROUND_TEMPLATES.find((t) => t.name === name);
    expect(draftTotals(template!.games)).toEqual(totals);
    expect(validateRoundSetup(toRoundSetup(template!.games, [FOUR, OTHER]))).toEqual([]);
  });

  it('best ball and singles: everyone meets both opponents, one on each nine', () => {
    const setup = toRoundSetup(ROUND_TEMPLATES[0].games, [FOUR]);
    const { sides } = setup.groups[0];
    expect(setup.matches.map((m) => [m.type, m.holes.from, sides[m.id].side1, sides[m.id].side2])).toEqual([
      ['fourball_matchplay', 1, ['selma', 'aksel'], ['even', 'tuva']],
      ['fourball_matchplay', 10, ['selma', 'aksel'], ['even', 'tuva']],
      ['singles_matchplay', 1, ['selma'], ['even']],
      ['singles_matchplay', 1, ['aksel'], ['tuva']],
      ['singles_matchplay', 10, ['selma'], ['tuva']],
      ['singles_matchplay', 10, ['aksel'], ['even']],
    ]);
  });
});

describe('a game', () => {
  it.each([[18, 1], [9, 2], [6, 3], [3, 6]] as const)('a new match every %i holes covers the round in %i parts', (n, parts) => {
    const ranges = everyNthHole(n);
    expect(ranges).toHaveLength(parts);
    expect(ranges[0].from).toBe(1);
    expect(ranges.at(-1)?.to).toBe(18);
    expect(intervalOf(ranges.map(newPart))).toBe(n);
  });

  it('holes of the organiser’s own are no interval', () => {
    expect(intervalOf([newPart({ from: 5, to: 5 }), newPart({ from: 12, to: 12 })])).toBeNull();
    expect(intervalOf([])).toBeNull();
  });

  it('the share follows the scoring until the organiser has changed it', () => {
    const game = newGame('g', 'bestBall', 9);
    expect(game.allowancePct).toBe(90);
    expect(withScoring(game, 'strokes').allowancePct).toBe(85);
    expect(withScoring(withScoring(game, 'strokes'), 'holes').allowancePct).toBe(90);
    expect(withScoring({ ...game, allowancePct: 70 }, 'strokes').allowancePct).toBe(70);
  });

  it('«Bytt» gives the two singles the other opponents, and back again', () => {
    const game = newGame('g', 'singles', 9);
    const key = partKey(game, game.parts[0]);
    const swapped = swapOpponents(FOUR, key);
    expect(singlesOn(game, 0, swapped)).toEqual([
      { player1: 'selma', player2: 'tuva' },
      { player1: 'aksel', player2: 'even' },
    ]);
    // The other part stands.
    expect(singlesOn(game, 1, swapped)).toEqual(singlesOn(game, 1, FOUR));
    expect(swapOpponents(swapped, key)).toEqual(FOUR);
  });

  it('the same opponents all the way', () => {
    const game: DraftGame = { ...newGame('g', 'singles', 6), opponents: 'same' };
    expect([0, 1, 2].map((i) => singlesOn(game, i, FOUR)[0].player2)).toEqual(['even', 'even', 'even']);
  });
});

describe('a changed game and the swaps made on it', () => {
  const nines = newGame('g', 'singles', 9);
  const back9 = partKey(nines, nines.parts[1]);
  const meets = (game: DraftGame, group: DraftGroup) =>
    game.parts.map((_, i) => singlesOn(game, i, group)[0].player2);

  it('another choice of opponents holds for every group, swapped or not', () => {
    const groups = [swapOpponents(FOUR, back9), OTHER];
    const same: DraftGame = { ...nines, opponents: 'same' };
    const after = carrySwaps(groups, nines, same);
    expect(after.map((g) => meets(same, g))).toEqual([['even', 'even'], ['per', 'per']]);
    const again = carrySwaps([swapOpponents(FOUR, back9), OTHER], same, nines);
    expect(again.map((g) => meets(nines, g))).toEqual([['even', 'tuva'], ['per', 'anne']]);
  });

  it('a swapped part keeps its opponents when a part before it goes', () => {
    const threes = newGame('g', 'singles', 3);
    const group = swapOpponents(FOUR, partKey(threes, threes.parts[2]));
    expect(meets(threes, group)[2]).toBe('tuva');
    const fewer = { ...threes, parts: threes.parts.slice(1) };
    expect(meets(fewer, carrySwaps([group], threes, fewer)[0])[1]).toBe('tuva');
  });

  it('points and share leave the swaps, a part that is gone takes its swap, other games keep theirs', () => {
    const group = { ...FOUR, swapped: [back9, 'other:1-9'] };
    const richer = { ...nines, allowancePct: 80, parts: nines.parts.map((p) => withWinPoints(p, 3)) };
    expect(carrySwaps([group], nines, richer)).toEqual([group]);
    const short = { ...nines, parts: nines.parts.slice(0, 1) };
    expect(carrySwaps([group], nines, short)[0].swapped).toEqual(['other:1-9']);
  });
});

describe('team ball and own ball on the same holes (#3174, criterion 9)', () => {
  const nines = newGame('s', 'singles', 9);
  const bestBall = newGame('b', 'bestBall', 9);
  const foursomes = gameOn('f', 'foursomes', { from: 1, to: 9 });
  const holesOf = (games: readonly DraftGame[]) =>
    games.map((g) => [g.id, ...g.parts.map((p) => `${p.holes.from}-${p.holes.to}`)]);

  it('foursomes on 1-9 takes the singles and best ball there, and leaves 10-18', () => {
    const pushed = pushedOutBy([bestBall, nines], foursomes);
    expect(holesOf(pushed.map(({ game, parts }) => ({ ...game, parts })))).toEqual([['b', '1-9'], ['s', '1-9']]);
    const after = withGame({ games: [bestBall, nines], groups: [FOUR] }, foursomes);
    expect(holesOf(after.games)).toEqual([['b', '10-18'], ['s', '10-18'], ['f', '1-9']]);
    expect(validateRoundSetup(toRoundSetup(after.games, after.groups))).toEqual([]);
  });

  it('a match that only shares some of the holes goes as a whole, and its game with it', () => {
    const whole = newGame('w', 'singles', 18);
    expect(withGame({ games: [whole], groups: [] }, foursomes).games.map((g) => g.id)).toEqual(['f']);
  });

  it('the other way too: singles on 1-9 take the foursomes there', () => {
    const pushed = pushedOutBy([foursomes], nines);
    expect(pushed.map(({ game }) => game.id)).toEqual(['f']);
  });

  it('greensome and foursomes never share a hole, own ball and own ball do', () => {
    expect(pushedOutBy([foursomes], gameOn('g', 'greensome', { from: 9, to: 12 }))).toHaveLength(1);
    expect(pushedOutBy([foursomes], gameOn('g', 'greensome', { from: 10, to: 18 }))).toEqual([]);
    expect(pushedOutBy([bestBall], nines)).toEqual([]);
    expect(pushedOutBy([foursomes], foursomes)).toEqual([]);
  });

  it('an edited game keeps its place, and a match that stays keeps its opponents', () => {
    const group = swapOpponents(FOUR, partKey(nines, nines.parts[1]));
    const before = singlesOn(nines, 1, group);
    const after = withGame({ games: [nines, bestBall], groups: [group] }, foursomes);
    expect(singlesOn(after.games[0], 0, after.groups[0])).toEqual(before);
    const richer = { ...nines, allowancePct: 80 };
    expect(withGame({ games: [nines, bestBall], groups: [FOUR] }, richer).games).toEqual([richer, bestBall]);
  });

  it('matches next to each other are one stretch, another format is not', () => {
    const threes = { ...newGame('t', 'foursomes', 3), parts: newGame('t', 'foursomes', 3).parts.slice(0, 2) };
    expect(teamBallStretches([threes, gameOn('g', 'greensome', { from: 7, to: 9 }), nines])).toEqual([
      { from: 1, to: 6, format: 'foursomes_matchplay' },
      { from: 7, to: 9, format: 'greensome_matchplay' },
    ]);
  });

  it('starts on the usual share of the handicap', () => {
    expect(foursomes.allowancePct).toBe(50);
    expect(newGame('g', 'greensome', 9).allowancePct).toBe(100);
  });
});

describe('the groups', () => {
  const one = players(['a', 20], ['b', 4], ['c', 11], ['d', 9], ['e', 36]);
  const two = players(['p', 18], ['q', 2], ['r', 30], ['s', 7]);

  it('by handicap: the best four together, and whoever is over is named', () => {
    expect(buildGroups(one, two, 'handicap')).toEqual({
      groups: [
        { team1: ['b', 'd'], team2: ['q', 's'], swapped: [] },
        { team1: ['c', 'a'], team2: ['p', 'r'], swapped: [] },
      ],
      left: ['e'],
    });
  });

  it('at random: everyone is placed once', () => {
    const { groups, left } = buildGroups(one, two, 'random', () => 0.3);
    const all = [...groups.flatMap((g) => [...g.team1, ...g.team2]), ...left];
    expect(all.sort()).toEqual([...one, ...two].map((p) => p.id).sort());
    expect(groups).toHaveLength(2);
  });

  it('too few on one team gives no group', () => {
    expect(buildGroups(one, two.slice(0, 1), 'handicap').groups).toEqual([]);
  });

  it('two players trade places across groups, or with someone left over', () => {
    const { groups, left } = buildGroups(one, two, 'handicap');
    expect(tradePlayers(groups, left, 'b', 'c').groups.map((g) => g.team1)).toEqual([['c', 'd'], ['b', 'a']]);
    const withLeft = tradePlayers(groups, left, 'b', 'e');
    expect(withLeft.groups[0].team1).toEqual(['e', 'd']);
    expect(withLeft.left).toEqual(['b']);
  });
});

describe('a saved round opens as what it was made from', () => {
  const roundTrip = (games: readonly DraftGame[], groups: DraftGroup[]) => {
    const setup = toRoundSetup(games, groups);
    const draft = draftFromSaved(saved(setup), rank);
    return { setup, draft, again: toRoundSetup(draft.games, draft.groups) };
  };
  /** Who plays whom for what, without the ids. */
  const meaning = (setup: RoundSetup) =>
    setup.groups.map((g) =>
      setup.matches
        .map(({ id, ...m }) => JSON.stringify([m.type, m.holes, m.winPoints, m.tiePoints, m.allowancePct, g.sides[id]]))
        .sort(),
    );

  it.each(ROUND_TEMPLATES.map((t) => [t.name, t.games] as const))('%s', (_name, games) => {
    const { draft } = roundTrip(games, [FOUR, OTHER]);
    expect(draft.groups.map(({ team1, team2 }) => ({ team1, team2, swapped: [] }))).toEqual([FOUR, OTHER]);
    expect(draft.groups.map((g) => g.swapped)).toEqual([[], []]);
    expect(draft.games.map(({ id: _id, ...game }) => game)).toEqual(games.map(({ id: _id, ...game }) => game));
  });

  it('a swap in one group only, own points on one part, and two layers of singles', () => {
    const nines = newGame('n', 'singles', 9);
    const sixes = newGame('s', 'singles', 6);
    const games: DraftGame[] = [
      { ...withScoring(newGame('b', 'bestBall', 18), 'strokes'), allowancePct: 75 },
      { ...nines, parts: nines.parts.map((p, i) => (i === 1 ? { ...p, winPoints: 3, tiePoints: 1 } : p)) },
      sixes,
    ];
    const swapped = swapOpponents(OTHER, partKey(sixes, sixes.parts[1]));
    const { setup, draft, again } = roundTrip(games, [FOUR, swapped]);
    expect(meaning(again)).toEqual(meaning(setup));
    expect(draft.games.map((g) => [g.kind, g.scoring, g.parts.length])).toEqual([
      ['bestBall', 'strokes', 1],
      ['singles', 'holes', 2],
      ['singles', 'holes', 3],
    ]);
    expect(draft.groups.map((g) => g.swapped.length)).toEqual([0, 1]);
  });

  it('everyone meets both opponents over the same 18 holes', () => {
    const first = newGame('x', 'singles', 18);
    const second = newGame('y', 'singles', 18);
    const { setup, again } = roundTrip([first, second], [swapOpponents(FOUR, partKey(second, second.parts[0]))]);
    expect(setup.matches).toHaveLength(4);
    expect(meaning(again)).toEqual(meaning(setup));
  });

  it.each([0, 1])('the same opponents in group %i only is not the choice for the round', (index) => {
    const game = newGame('g', 'singles', 9);
    const groups = [FOUR, OTHER].map((g, i) => (i === index ? swapOpponents(g, partKey(game, game.parts[1])) : g));
    const { setup, draft, again } = roundTrip([game], groups);
    expect(draft.games[0].opponents).toBe('new');
    expect(draft.groups.map((g) => g.swapped.length)).toEqual(index === 0 ? [1, 0] : [0, 1]);
    expect(meaning(again)).toEqual(meaning(setup));
  });

  it('a save cut off before the old round went: every player is in one group, from the round that has matches', () => {
    const round = saved(toRoundSetup(ROUND_TEMPLATES[0].games, [FOUR, OTHER]));
    const newer = saved(toRoundSetup(ROUND_TEMPLATES[1].games, [FOUR, OTHER]));
    const both = (second: SavedRound['groups']) =>
      draftFromSaved({ ...round, groups: [...round.groups, ...second] }, rank);
    expect(both(newer.groups).groups).toEqual([FOUR, OTHER]);
    expect(draftTotals(both(newer.groups).games)).toEqual(draftTotals(ROUND_TEMPLATES[1].games));
    // Cut off after the scorecards, or after the matches but before their players.
    const noPlayers = (m: SavedRound['groups'][number]['matches'][number]) => ({ ...m, side1: [], side2: [] });
    for (const matches of [() => [], (g: SavedRound['groups'][number]) => g.matches.map(noPlayers)]) {
      const bare = both(newer.groups.map((g) => ({ ...g, matches: matches(g) })));
      expect(bare.groups).toEqual([FOUR, OTHER]);
      expect(draftTotals(bare.games)).toEqual(draftTotals(ROUND_TEMPLATES[0].games));
    }
  });

  it('a group that has lost a player is left out, and nothing hangs', () => {
    const round = saved(toRoundSetup(ROUND_TEMPLATES[0].games, [FOUR, OTHER]));
    round.groups[0].team1 = ['selma'];
    expect(draftFromSaved(round, rank).groups).toHaveLength(1);
    expect(draftFromSaved({ ...round, groups: [] }, rank)).toEqual({ games: [], groups: [] });
  });
});

describe('the organiser’s own holes and points', () => {
  const empty: DraftGame = { ...newGame('s', 'singles', 18), parts: [] };

  it('a match goes in where it is played, with the usual points for its length', () => {
    const later = withPart(empty, { from: 10, to: 18 })!;
    const game = withPart(later, { from: 5, to: 5 })!;
    expect(game.parts).toEqual([
      { holes: { from: 5, to: 5 }, winPoints: 1, tiePoints: 0.5 },
      { holes: { from: 10, to: 18 }, winPoints: 1, tiePoints: 0.5 },
    ]);
  });

  it('two matches in one game never share a hole', () => {
    const game = withPart(empty, { from: 4, to: 6 })!;
    expect(withPart(game, { from: 6, to: 9 })).toBeNull();
    expect(withPart(game, { from: 1, to: 18 })).toBeNull();
    expect(withPart(game, { from: 7, to: 9 })).not.toBeNull();
  });

  it('the points for a tie follow the win until they are set by hand', () => {
    const part = newPart({ from: 1, to: 9 });
    expect(withWinPoints(part, 3)).toMatchObject({ winPoints: 3, tiePoints: 1.5 });
    expect(withWinPoints({ ...part, winPoints: 3, tiePoints: 1 }, 4)).toMatchObject({ tiePoints: 1 });
    expect(withWinPoints({ ...part, winPoints: 3, tiePoints: 2 }, 1)).toMatchObject({ tiePoints: 1 });
  });

  it('the same points on every part, or not', () => {
    const { parts } = newGame('b', 'bestBall', 9);
    expect(samePoints(parts)).toEqual({ winPoints: 1, tiePoints: 0.5 });
    expect(samePoints([parts[0], withWinPoints(parts[1], 2)])).toBeNull();
    expect(samePoints([])).toBeNull();
  });
});

describe('regroup', () => {
  const one = players(['selma', 5], ['aksel', 12], ['ola', 7], ['kari', 9]);
  const two = players(['even', 3], ['tuva', 20], ['per', 8], ['anne', 30]);
  const swappedFour: DraftGroup = { ...FOUR, swapped: ['s:1-9'] };

  it('starts from nothing the same way as buildGroups', () => {
    expect(regroup([], one, two, 'handicap')).toEqual(buildGroups(one, two, 'handicap'));
  });

  it('a group stands with its swaps, and new players get their own', () => {
    expect(regroup([swappedFour], one, two, 'handicap')).toEqual({
      groups: [swappedFour, { team1: ['ola', 'kari'], team2: ['per', 'anne'], swapped: [] }],
      left: [],
    });
  });

  it('a group that lost a player is taken apart', () => {
    const { groups, left } = regroup([swappedFour, OTHER], one, two.filter((p) => p.id !== 'tuva'), 'handicap');
    expect(groups).toEqual([OTHER]);
    expect([...left].sort()).toEqual(['aksel', 'even', 'selma']);
  });

  it('a player who changed team breaks the group too', () => {
    const { groups } = regroup([FOUR], [...one.filter((p) => p.id !== 'aksel')], [...two, ...players(['aksel', 12])], 'handicap');
    expect(groups).not.toContainEqual(FOUR);
  });
});
