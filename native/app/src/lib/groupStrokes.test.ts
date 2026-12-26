// #3042 K17: slag for alle i gruppa (Type A). Tallet er summen av hullenes slag.
import type { BundleGame, BundlePlayer, GameBundle } from '../data/gameBundle';
import { homeBundle, homePlayer } from '../test/homeFixtures';
import { mixedBundle } from '../test/mixedRoundFixtures';
import {
  groupStrokes,
  hasGroupToShow,
  seatRoundStrokes,
  strokesPatternLine,
  type HoleExtra,
} from './groupStrokes';

function bundle(game: Partial<BundleGame>, players: BundlePlayer[]): GameBundle {
  return homeBundle({ game, players });
}

const player = (userId: string, courseHandicap: number, extra: Partial<BundlePlayer> = {}) =>
  homePlayer({ userId, courseHandicap, ...extra });

/** Summene per sete, i radenes rekkefølge. */
const totals = (b: GameBundle, me = 'a') =>
  groupStrokes(b, [], me)?.seats.map((seat) => [seat.id, seat.total]);

const DIFFERENCE = { kind: 'singles_matchplay', match_strokes: 'difference' };

describe('groupStrokes — summen er hullenes slag', () => {
  it.each([
    [
      'stableford 100 %, gjest med',
      bundle({ gameMode: 'stableford' }, [player('a', 12), player('b', 24, { isGuest: true })]),
      [['a', 12], ['b', 24]],
    ],
    [
      'four-ball 85 %',
      bundle(
        { gameMode: 'fourball_matchplay', modeConfig: { kind: 'fourball_matchplay', allowance_pct: 85 } },
        [player('a', 20, { teamNumber: 1 }), player('b', 10, { teamNumber: 2 })],
      ),
      [['a', 17], ['b', 9]],
    ],
    [
      'singel med forskjell: 12 og 24',
      bundle({ gameMode: 'singles_matchplay', modeConfig: DIFFERENCE }, [
        player('a', 12, { teamNumber: 1 }),
        player('b', 24, { teamNumber: 2 }),
      ]),
      [['a', 0], ['b', 12]],
    ],
    [
      'singel uten forskjell',
      bundle({ gameMode: 'singles_matchplay', modeConfig: { kind: 'singles_matchplay' } }, [
        player('a', 12, { teamNumber: 1 }),
        player('b', 24, { teamNumber: 2 }),
      ]),
      [['a', 12], ['b', 24]],
    ],
    [
      '9 hull: bare hullene spillet teller',
      bundle({ gameMode: 'stableford', holeRange: { from: 10, to: 18 } }, [player('a', 12), player('b', 27)]),
      // Indeks = hullnummer: 12 slag gir hull 10–12, og 27 gir alle ni pluss ingen ekstra over indeks 9.
      [['a', 3], ['b', 9]],
    ],
    [
      'plusshandicap gir slag tilbake',
      bundle({ gameMode: 'stableford' }, [player('a', -2), player('b', 3)]),
      [['a', -2], ['b', 3]],
    ],
    [
      'brutto-valget gir ingen slag',
      bundle({ gameMode: 'skins', modeConfig: { kind: 'skins', skins_scoring: 'gross' } }, [
        player('a', 12),
        player('b', 24),
      ]),
      [['a', 0], ['b', 0]],
    ],
  ])('%s', (_name, b, expected) => {
    expect(totals(b)).toEqual(expected);
  });

  it('scramble: ett sete per lag, med lagshandicapen', () => {
    const group = groupStrokes(
      bundle(
        { gameMode: 'texas_scramble', modeConfig: { kind: 'texas_scramble', team_size: 2, team_handicap_pct: 25 } },
        [
          player('a', 12, { teamNumber: 1 }),
          player('b', 20, { teamNumber: 1 }),
          player('c', 8, { teamNumber: 2 }),
          player('d', 12, { teamNumber: 2 }),
        ],
      ),
      [],
      'a',
    )!;
    expect(group.teamBall).toBe(true);
    expect(group.seats.map((seat) => [seat.total, seat.isMe])).toEqual([[8, true], [5, false]]);
  });

  it('foursomes: forskjellen mellom sidene, også før et slag er ført', () => {
    const group = groupStrokes(
      bundle({ gameMode: 'foursomes_matchplay' }, [
        player('a', 10, { teamNumber: 1 }),
        player('b', 10, { teamNumber: 1 }),
        player('c', 14, { teamNumber: 2 }),
        player('d', 12, { teamNumber: 2 }),
      ]),
      [],
      'a',
    )!;
    expect(group.difference).toBe(true);
    expect(group.seats.map((seat) => seat.total)).toEqual([0, 6]);
  });

  it('singel med forskjell er merket, uten forskjell ikke', () => {
    const players = [player('a', 12, { teamNumber: 1 }), player('b', 24, { teamNumber: 2 })];
    const make = (modeConfig: unknown) =>
      groupStrokes(bundle({ gameMode: 'singles_matchplay', modeConfig }, players), [], 'a')!.difference;
    expect(make(DIFFERENCE)).toBe(true);
    expect(make({ kind: 'singles_matchplay' })).toBe(false);
  });
});

describe('groupStrokes — tekstene rundt tallet', () => {
  it('9 hull: bare den laveste merkes, ikke alle med 0', () => {
    const fourball = { kind: 'fourball_matchplay', allowance_pct: 100, match_strokes: 'difference' };
    const group = groupStrokes(
      bundle({ gameMode: 'fourball_matchplay', modeConfig: fourball, holeRange: { from: 10, to: 18 } }, [
        player('a', 12, { teamNumber: 1 }),
        player('b', 20, { teamNumber: 1 }),
        player('c', 8, { teamNumber: 2 }),
        player('d', 12, { teamNumber: 2 }),
      ]),
      [],
      'a',
    )!;
    expect(group.seats.map((seat) => [seat.id, seat.total, seat.lowest])).toEqual([
      ['a', 0, false],
      ['b', 3, false],
      ['c', 0, true],
      ['d', 0, false],
    ]);
  });

  it('lagnavnet har utslagsvalgets rekkefølge, som hullsiden', () => {
    const players = [
      player('a', 12, { teamNumber: 1, name: 'Zoe Berg' }),
      player('b', 20, { teamNumber: 1, name: 'Arne Dahl' }),
    ];
    const config = { kind: 'texas_scramble', team_size: 2, team_handicap_pct: 25 };
    const label = (modeConfig: unknown) =>
      groupStrokes(bundle({ gameMode: 'texas_scramble', modeConfig }, players), [], 'a')!.seats[0].name;
    expect(label({ ...config, min_tee_shots: 4 })).toMatch(/Arne.*Zoe/);
    expect(label(config)).toMatch(/Zoe.*Arne/);
  });
});

const ORPHAN_CARD: Partial<BundleGame> = {
  gameMode: 'solo_strokeplay',
  modeConfig: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] },
};

describe('groupStrokes — når ingen sum vises', () => {
  const players = [player('a', 12), player('b', 24)];
  it.each([
    ['før start', { status: 'scheduled' }],
    ['blind runde som pågår', { scoreVisibility: 'reveal' }],
    ['patsome', { gameMode: 'patsome' }],
    ['rundekort', { isRoundCard: true }],
    ['rundekort med lagball i en slettet cup (#3174)', ORPHAN_CARD],
  ] as [string, Partial<BundleGame>][])('%s', (_name, game) => {
    expect(groupStrokes(bundle(game, players), [], 'a')).toBeUndefined();
  });

  it('en blind runde som er ferdig, viser summen', () => {
    expect(totals(bundle({ status: 'finished', scoreVisibility: 'reveal' }, players))).toEqual([
      ['a', 12],
      ['b', 24],
    ]);
  });

  it('null når motoren ikke kan svare', () => {
    expect(groupStrokes(bundle({ modeConfig: { kind: 'skins' } }, players), [], 'a')).toBeNull();
    const short = homeBundle({ players, holes: 17 });
    expect(groupStrokes(short, [], 'a')).toBeNull();
    expect(seatRoundStrokes(short, () => 1)).toBeNull();
  });

  // #3209: slagene skifter fra del til del, så ingen spiller har ett tall for runden.
  it('Byttelag viser ingen sum', () => {
    expect(hasGroupToShow(groupStrokes(mixedBundle(), [], 'selma'))).toBe(false);
  });

  it('«Se alle» krever to seter og minst ett slag', () => {
    expect(hasGroupToShow(groupStrokes(bundle({}, players), [], 'a'))).toBe(true);
    expect(hasGroupToShow(groupStrokes(bundle({}, [player('a', 12)]), [], 'a'))).toBe(false);
    expect(hasGroupToShow(groupStrokes(bundle({}, [player('a', 0), player('b', 0)]), [], 'a'))).toBe(false);
  });
});

/** Slag per hull slik fordelingen på indeks gir dem. */
const spread = (total: number, holes = 18): HoleExtra[] =>
  Array.from({ length: holes }, (_, i) => ({
    strokeIndex: i + 1,
    extra: Math.floor(total / 18) + (i + 1 <= total % 18 ? 1 : 0),
  }));

describe('strokesPatternLine', () => {
  it.each([
    [0, 'Ingen slag'],
    [1, '1 slag på indeks 1'],
    [12, '1 slag på indeks 1–12'],
    [18, '1 slag på alle hull'],
    [19, '1 slag på alle hull, 1 ekstra på indeks 1'],
    [24, '1 slag på alle hull, 1 ekstra på indeks 1–6'],
    [36, '2 slag på alle hull'],
    [40, '2 slag på alle hull, 1 ekstra på indeks 1–4'],
  ])('%i slag', (total, line) => {
    expect(strokesPatternLine(spread(total))).toBe(line);
  });

  it('ingen linje ved plusshandicap, 9 hull eller tilleggsslag', () => {
    const plus = spread(0).map((hole) => ({ ...hole, extra: hole.strokeIndex > 16 ? -1 : 0 }));
    expect(strokesPatternLine(plus)).toBeNull();
    expect(strokesPatternLine(spread(5, 9))).toBeNull();
    const parExtra = spread(2).map((hole) => (hole.strokeIndex === 9 ? { ...hole, extra: 1 } : hole));
    expect(strokesPatternLine(parExtra)).toBeNull();
  });
});
