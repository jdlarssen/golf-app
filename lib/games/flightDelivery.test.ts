import { describe, expect, it } from 'vitest';
import {
  flightDeliveryCandidates,
  flightDeliveryCards,
  flightDeliveryPool,
  guestsNobodyDelivers,
  splitDayGuests,
  type DeliveryGame,
  type DeliveryPlayer,
  type DeliveryScore,
} from './flightDelivery';

// Type A (#2200): who the one keeping score may deliver along with their own
// card. One test per rule row in the contract's edge-case table.

const SUBMITTED = '2026-09-27T10:00:00Z';
const WITHDRAWN = '2026-09-27T09:00:00Z';

function player(
  user_id: string,
  opts: Partial<Omit<DeliveryPlayer, 'user_id'>> = {},
): DeliveryPlayer {
  return {
    user_id,
    flight_number: null,
    team_number: null,
    withdrawn_at: null,
    submitted_at: null,
    is_guest: false,
    ...opts,
  };
}

/** A card with every hole in `holes` entered by `enteredBy`. */
function card(
  userId: string,
  enteredBy: string | null,
  holes: number[] = range(1, 18),
): DeliveryScore[] {
  return holes.map((hole_number) => ({
    user_id: userId,
    hole_number,
    strokes: 4,
    entered_by: enteredBy,
  }));
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

const stableford: DeliveryGame = {
  game_mode: 'stableford',
  mode_config: null,
  hole_from: 1,
  hole_to: 18,
  tournament_id: null, source_game_id: null, is_round_card: false,
};

describe('flightDeliveryCandidates', () => {
  it('nobody else in the game → empty', () => {
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari')],
        scores: card('kari', 'kari'),
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('one flightmate whose every hole I entered → that flightmate', () => {
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari'), player('ola')],
        scores: [...card('kari', 'kari'), ...card('ola', 'kari')],
        game: stableford,
      }),
    ).toEqual(['ola']);
  });

  it('many flightmates → all of them, in roster order', () => {
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('per'), player('kari'), player('ola')],
        scores: [...card('ola', 'kari'), ...card('per', 'kari')],
        game: stableford,
      }),
    ).toEqual(['per', 'ola']);
  });

  it('a guest whose card two people shared → candidate for both', () => {
    const scores = [
      ...card('gjest', 'kari', range(1, 9)),
      ...card('gjest', 'ola', range(10, 18)),
    ];
    const players = [player('kari'), player('ola'), player('gjest', { is_guest: true })];
    expect(flightDeliveryCandidates('kari', { players, scores, game: stableford })).toEqual([
      'gjest',
    ]);
    expect(flightDeliveryCandidates('ola', { players, scores, game: stableford })).toEqual([
      'gjest',
    ]);
  });

  // #3174: a match is often decided before hole 18, and a guest cannot deliver.
  describe('a guest with holes left on a round card', () => {
    const roundCard: DeliveryGame = { ...stableford, game_mode: 'solo_strokeplay', tournament_id: 'cup', is_round_card: true };
    const delivered = { submitted_at: SUBMITTED };
    const ask = (game: DeliveryGame, me: Partial<DeliveryPlayer>, mate: Partial<DeliveryPlayer>, holes = range(1, 15)) =>
      flightDeliveryCards('kari', {
        players: [player('kari', me), player('ola', mate)],
        scores: card('ola', 'kari', holes),
        game,
      });

    it('my card is in → the guest’s can go, with the holes that are left', () => {
      expect(ask(roundCard, delivered, { is_guest: true })).toEqual([{ userId: 'ola', missingHoles: 3 }]);
      expect(ask(roundCard, delivered, { is_guest: true }, [])).toEqual([{ userId: 'ola', missingHoles: 18 }]);
    });

    it('my card is not in → never along with mine; the guest may still be playing', () => {
      expect(ask(roundCard, {}, { is_guest: true })).toEqual([]);
      expect(ask(roundCard, {}, { is_guest: true }, range(1, 18))).toEqual([{ userId: 'ola', missingHoles: 0 }]);
    });

    it('a flightmate with an account delivers their own', () => {
      expect(ask(roundCard, delivered, {})).toEqual([]);
    });

    describe('with holes the team shares', () => {
      // Tor (guest) and Una share a ball on holes 1–9; Kari has delivered and keeps score.
      const shared: DeliveryGame = {
        ...roundCard,
        mode_config: {
          kind: 'solo_strokeplay',
          team_size: 1,
          team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }],
        },
      };
      const team = (una: Partial<DeliveryPlayer>, holes: number[]) =>
        flightDeliveryCards('kari', {
          players: [
            player('kari', { team_number: 1, ...delivered }),
            player('tor', { team_number: 2, is_guest: true }),
            player('una', { team_number: 2, ...una }),
          ],
          scores: card('tor', 'kari', holes),
          game: shared,
        });
      const withoutHole9 = [...range(1, 8), ...range(10, 18)];

      it('an empty shared hole waits for the partner: delivering would lock it for them too', () => {
        expect(team({}, withoutHole9)).toEqual([]);
      });

      it('only own-ball holes are empty → the guest’s can go', () => {
        expect(team({}, range(1, 16))).toEqual([{ userId: 'tor', missingHoles: 2 }]);
      });

      it.each([
        ['has delivered', delivered],
        ['has withdrawn', { withdrawn_at: WITHDRAWN }],
      ])('the partner %s → the guest’s can go', (_label, una) => {
        expect(team(una, withoutHole9)).toEqual([{ userId: 'tor', missingHoles: 1 }]);
      });

      it('the partner is a guest too → both can go', () => {
        expect(team({ is_guest: true }, withoutHole9).map((c) => c.userId)).toEqual(['tor', 'una']);
      });
    });

  });

  // A guest who picks up has an empty hole, and can neither log in nor deliver.
  describe('a guest with holes left in any other round', () => {
    const delivered = { submitted_at: SUBMITTED };
    const without7 = [...range(1, 6), ...range(8, 18)];
    const ask = (game: DeliveryGame, me: Partial<DeliveryPlayer>, mate: Partial<DeliveryPlayer>, holes = without7) =>
      flightDeliveryCards('kari', {
        players: [player('kari', { team_number: 1, ...me }), player('ola', { team_number: 2, ...mate })],
        scores: card('ola', 'kari', holes),
        game,
      });

    it.each(['solo_strokeplay', 'stableford', 'modified_stableford', 'best_ball', 'singles_matchplay', 'skins'] as const)(
      '%s: my card is in → the guest’s can go, with the hole that is left',
      (game_mode) => {
        expect(ask({ ...stableford, game_mode }, delivered, { is_guest: true })).toEqual([{ userId: 'ola', missingHoles: 1 }]);
      },
    );

    it('my card is not in → the guest’s waits', () => {
      expect(ask(stableford, {}, { is_guest: true })).toEqual([]);
    });

    it('a flightmate with an account delivers their own', () => {
      expect(ask(stableford, delivered, {})).toEqual([]);
    });

    it('nine holes: only those count', () => {
      expect(ask({ ...stableford, hole_to: 9 }, delivered, { is_guest: true }, range(1, 8))).toEqual([{ userId: 'ola', missingHoles: 1 }]);
    });
  });

  it('a flightmate who entered one hole themselves → not a candidate', () => {
    const scores = [...card('ola', 'kari', range(1, 17)), ...card('ola', 'ola', [18])];
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari'), player('ola')],
        scores,
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('a hole with no entered_by (legacy row) → not a candidate', () => {
    const scores = [...card('ola', 'kari', range(1, 17)), ...card('ola', null, [18])];
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari'), player('ola')],
        scores,
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('17 of 18 holes → not a candidate', () => {
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari'), player('ola')],
        scores: card('ola', 'kari', range(1, 17)),
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('a hole row without strokes does not count as filled', () => {
    const scores = [
      ...card('ola', 'kari', range(1, 17)),
      { user_id: 'ola', hole_number: 18, strokes: null, entered_by: 'kari' },
    ];
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari'), player('ola')],
        scores,
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('a withdrawn flightmate → not a candidate', () => {
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari'), player('ola', { withdrawn_at: WITHDRAWN })],
        scores: card('ola', 'kari'),
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('an already delivered card → not a candidate', () => {
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari'), player('ola', { submitted_at: SUBMITTED })],
        scores: card('ola', 'kari'),
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('my own card being delivered already does not matter', () => {
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari', { submitted_at: SUBMITTED }), player('ola')],
        scores: card('ola', 'kari'),
        game: stableford,
      }),
    ).toEqual(['ola']);
  });

  it('a withdrawn actor → empty', () => {
    expect(
      flightDeliveryCandidates('kari', {
        players: [player('kari', { withdrawn_at: WITHDRAWN }), player('ola')],
        scores: card('ola', 'kari'),
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('an actor outside the roster → empty', () => {
    expect(
      flightDeliveryCandidates('fremmed', {
        players: [player('kari'), player('ola')],
        scores: card('ola', 'fremmed'),
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('another flight (more than four, assigned flights) → not a candidate', () => {
    const players = [
      player('kari', { flight_number: 1 }),
      player('a', { flight_number: 1 }),
      player('b', { flight_number: 1 }),
      player('ola', { flight_number: 2 }),
      player('c', { flight_number: 2 }),
    ];
    const scores = [...card('a', 'kari'), ...card('ola', 'kari')];
    expect(flightDeliveryCandidates('kari', { players, scores, game: stableford })).toEqual([
      'a',
    ]);
  });

  it('more than four with no flights assigned → empty', () => {
    const players = ['kari', 'a', 'b', 'c', 'd'].map((id) => player(id));
    expect(
      flightDeliveryCandidates('kari', {
        players,
        scores: card('a', 'kari'),
        game: stableford,
      }),
    ).toEqual([]);
  });

  it('wolf with five → one flight, every full card I entered', () => {
    const players = ['kari', 'a', 'b', 'c', 'd'].map((id, i) =>
      player(id, { team_number: i + 1 }),
    );
    const scores = [...card('a', 'kari'), ...card('b', 'kari'), ...card('c', 'c')];
    expect(
      flightDeliveryCandidates('kari', {
        players,
        scores,
        game: { game_mode: 'wolf', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false },
      }),
    ).toEqual(['a', 'b']);
  });

  describe('format gate', () => {
    const players = [
      player('kari', { team_number: 1 }),
      player('ola', { team_number: 1 }),
      player('per', { team_number: 2 }),
    ];
    const scores = [...card('ola', 'kari'), ...card('per', 'kari')];

    it.each([
      ['texas_scramble'],
      ['foursomes_matchplay'],
      ['patsome'],
    ] as const)('%s (one ball per team) → empty', (game_mode) => {
      expect(
        flightDeliveryCandidates('kari', {
          players,
          scores,
          game: { game_mode, mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false },
        }),
      ).toEqual([]);
    });

    it.each([
      ['the front nine', 1, 9],
      ['the back nine', 10, 18],
    ])('a match of its own over %s → the flightmate and the guest (#3198)', (_name, from, to) => {
      const holes = range(from, to);
      const match: DeliveryGame = {
        game_mode: 'fourball_matchplay',
        mode_config: null,
        hole_from: from,
        hole_to: to,
        tournament_id: null,
        source_game_id: null, is_round_card: false,
      };
      const roster = [player('kari'), player('ola'), player('gjest', { is_guest: true })];
      const scores = [...card('kari', 'kari', holes), ...card('ola', 'kari', holes), ...card('gjest', 'ola', holes)];
      expect(flightDeliveryCandidates('kari', { players: roster, scores, game: match })).toEqual(['ola', 'gjest']);
      // One hole short is not a full card.
      expect(
        flightDeliveryCandidates('kari', {
          players: roster,
          scores: scores.filter((s) => !(s.user_id === 'gjest' && s.hole_number === to)),
          game: match,
        }),
      ).toEqual(['ola']);
      // The same holes in a cup are half of a split round: delivered through its sibling.
      expect(
        flightDeliveryCandidates('kari', { players: roster, scores, game: { ...match, tournament_id: 'cup' } }),
      ).toEqual([]);
    });

    it('a split-cup half (front9/back9) → empty', () => {
      expect(
        flightDeliveryCandidates('kari', {
          players,
          scores,
          game: { game_mode: 'best_ball', mode_config: null, hole_from: 10, hole_to: 18, tournament_id: 'cup', source_game_id: null, is_round_card: false },
        }),
      ).toEqual([]);
    });

    it('a derived game → empty', () => {
      expect(
        flightDeliveryCandidates('kari', {
          players,
          scores,
          game: { game_mode: 'singles_matchplay', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: 'host', is_round_card: false },
        }),
      ).toEqual([]);
    });

    it('best ball (each player their own ball) still delivers', () => {
      expect(
        flightDeliveryCandidates('kari', {
          players,
          scores,
          game: { game_mode: 'best_ball', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false },
        }),
      ).toEqual(['ola', 'per']);
    });
  });
});

describe('guestsNobodyDelivers (#3174)', () => {
  const guest = (id: string, opts: Partial<DeliveryPlayer> = {}) => player(id, { is_guest: true, ...opts });
  const twoTeams = [
    player('kari', { team_number: 1 }),
    guest('g1', { team_number: 1 }),
    guest('g2', { team_number: 2 }),
    guest('g3', { team_number: 2 }),
  ];

  it.each<[string, DeliveryGame['game_mode'], DeliveryPlayer[], string[]]>([
    ['one card per team: the team with only guests', 'texas_scramble', twoTeams, ['g2', 'g3']],
    ['one card per team in matchplay', 'foursomes_matchplay', twoTeams, ['g2', 'g3']],
    ['patsome: no guest, and not the one with a partner', 'patsome', twoTeams, ['g1', 'g2', 'g3']],
    ['own balls in one flight: the one who keeps score delivers them all', 'best_ball', twoTeams, []],
    [
      'own balls in flights: the flight with only guests',
      'best_ball',
      [
        player('kari', { flight_number: 1 }),
        guest('g1', { flight_number: 1 }),
        ...['g2', 'g3', 'g4', 'g5'].map((id) => guest(id, { flight_number: 2 })),
      ],
      ['g2', 'g3', 'g4', 'g5'],
    ],
    [
      'the one with an account has withdrawn',
      'texas_scramble',
      [player('kari', { team_number: 1, withdrawn_at: WITHDRAWN }), guest('g1', { team_number: 1 })],
      ['g1'],
    ],
    ['a delivered card and a withdrawn guest owe nothing', 'patsome', [guest('g1', { submitted_at: SUBMITTED }), guest('g2', { withdrawn_at: WITHDRAWN })], []],
  ])('%s', (_, mode, players, expected) => {
    expect([...guestsNobodyDelivers(players, { game_mode: mode, is_round_card: false })]).toEqual(expected);
  });

  it('a cup round card: the group can deliver through its scoring link', () => {
    expect(guestsNobodyDelivers(twoTeams, { game_mode: 'patsome', is_round_card: true }).size).toBe(0);
  });
});

describe('flightDeliveryPool', () => {
  it('the flightmates who could be candidates, before any scores are read', () => {
    const players = [
      player('kari'),
      player('ola'),
      player('per', { submitted_at: SUBMITTED }),
      player('lise', { withdrawn_at: WITHDRAWN }),
    ];
    expect(flightDeliveryPool('kari', { players, game: stableford })).toEqual(['ola']);
  });

  it('the format gate empties the pool too', () => {
    expect(
      flightDeliveryPool('kari', {
        players: [player('kari', { team_number: 1 }), player('ola', { team_number: 1 })],
        game: { game_mode: 'ambrose', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false },
      }),
    ).toEqual([]);
  });
});

// #3174: each player delivers their own card on a round card, also when the
// team shares a ball on some of the holes.
describe('a round card with team ball on some holes', () => {
  const game: DeliveryGame = {
    game_mode: 'solo_strokeplay',
    mode_config: {
      kind: 'solo_strokeplay',
      team_size: 1,
      team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }],
    },
    hole_from: 1,
    hole_to: 18,
    tournament_id: null, source_game_id: null, is_round_card: false,
  };
  const players = [
    player('anna', { team_number: 1 }),
    player('bo', { team_number: 1 }),
    player('eva', { team_number: 2 }),
  ];
  const entered = (user_id: string, from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => ({
      user_id,
      hole_number: from + i,
      strokes: 4,
      entered_by: 'eva',
    }));

  it('the partner’s card is full when the captain has the shared holes', () => {
    const scores = [...entered('anna', 1, 18), ...entered('bo', 10, 18)];
    expect(flightDeliveryCandidates('eva', { players, scores, game })).toEqual(['anna', 'bo']);
  });

  it('the partner’s card is not full while a shared hole is missing', () => {
    const scores = [...entered('anna', 1, 8), ...entered('anna', 10, 18), ...entered('bo', 10, 18)];
    expect(flightDeliveryCandidates('eva', { players, scores, game })).toEqual([]);
  });
});

describe('the guests on a split cup day', () => {
  // Kari and a guest (team 1) against Ola and another guest (team 2).
  // `frontNine` holds the holes each has on the open card for 1–9.
  const back: DeliveryGame = { game_mode: 'best_ball', mode_config: null, hole_from: 10, hole_to: 18, tournament_id: 'cup', source_game_id: null, is_round_card: false };
  const roster = [
    player('kari', { team_number: 1 }),
    player('gjest-1', { team_number: 1, is_guest: true }),
    player('ola', { team_number: 2 }),
    player('gjest-2', { team_number: 2, is_guest: true }),
  ];
  const backScores = roster.flatMap((p) => card(p.user_id, 'kari', range(10, 18)));
  const nine = range(1, 9);
  const front = new Map(roster.map((p) => [p.user_id, nine]));
  const ask = (over: Partial<Parameters<typeof splitDayGuests>[1]> = {}, actor = 'kari') =>
    splitDayGuests(actor, { players: roster, scores: backScores, game: back, frontNine: front, ...over });

  it('every hole is in on both halves → the guests, on either team, and nobody with an account', () => {
    expect(ask()).toEqual(['gjest-1', 'gjest-2']);
  });

  it('a hole is missing on 10–18 → that guest stays, the other goes', () => {
    expect(ask({ scores: backScores.filter((s) => !(s.user_id === 'gjest-2' && s.hole_number === 18)) })).toEqual(['gjest-1']);
  });

  it('a hole is missing on 1–9 → that guest stays', () => {
    expect(ask({ frontNine: new Map(front).set('gjest-1', nine.filter((hole) => hole !== 3)) })).toEqual(['gjest-2']);
  });

  it('a row without strokes is an empty hole', () => {
    expect(ask({ scores: backScores.map((s) => (s.user_id === 'gjest-1' && s.hole_number === 12 ? { ...s, strokes: null } : s)) })).toEqual(['gjest-2']);
  });

  it('nothing is left on 1–9 (delivered or over) → only 10–18 counts', () => {
    expect(ask({ frontNine: new Map(roster.map((p) => [p.user_id, null])) })).toEqual(['gjest-1', 'gjest-2']);
  });

  it('a guest whose 1–9 nobody has looked at stays', () => {
    expect(ask({ frontNine: new Map() })).toEqual([]);
    expect(ask({ frontNine: new Map([['gjest-1', nine]]) })).toEqual(['gjest-1']);
  });

  it('a delivered or withdrawn guest is left alone', () => {
    expect(ask({ players: roster.map((p) => (p.user_id === 'gjest-1' ? { ...p, submitted_at: SUBMITTED } : p.user_id === 'gjest-2' ? { ...p, withdrawn_at: WITHDRAWN } : p)) })).toEqual([]);
  });

  it('my own card is in already → the guests can still go', () => {
    expect(ask({ players: roster.map((p) => (p.user_id === 'kari' ? { ...p, submitted_at: SUBMITTED } : p)) })).toEqual(['gjest-1', 'gjest-2']);
  });

  it('a guest delivers for nobody else, and neither does a withdrawn player', () => {
    expect(ask({}, 'gjest-1')).toEqual([]);
    expect(ask({ players: roster.map((p) => (p.user_id === 'kari' ? { ...p, withdrawn_at: WITHDRAWN } : p)) })).toEqual([]);
  });

  it.each([
    ['holes 1–9', { hole_from: 1, hole_to: 9 }],
    ['a round of its own over nine holes', { tournament_id: null }],
    ['a derived match', { source_game_id: 'host' }],
    ['the whole round', { hole_from: 1, hole_to: 18 }],
    ['one ball per team on 10–18', { game_mode: 'greensome_matchplay' as const }],
  ])('%s → nobody', (_name, over) => {
    expect(ask({ game: { ...back, ...over } })).toEqual([]);
  });

  it('the cards a button may name stay out of a split day: the app shows nothing new', () => {
    expect(flightDeliveryCards('kari', { players: roster, scores: backScores, game: back })).toEqual([]);
  });
});
