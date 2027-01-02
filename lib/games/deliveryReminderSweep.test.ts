import { describe, it, expect } from 'vitest';
import {
  DECIDED_QUIET_MS,
  REMINDER_QUIET_MS,
  deliveryReminderGroups,
  type SweepPlayer,
  type SweepScore,
} from './deliveryReminderSweep';
import type { DeliveryGame } from './flightDelivery';
import { segmentCard, type SegmentCard } from './segmentSiblingRules';

// Type A (#2200 del 2): who gets the delivery reminder, and for which cards.
// A card is due a quarter of an hour after its last hole (the owner's answer
// 2026-09-27: «Et kvarter, én gang»). The reminder goes to the one who keyed
// the last hole when they can deliver the card, otherwise to its owner.

const NOW = Date.parse('2026-09-29T12:00:00.000Z');
const OLD = new Date(NOW - REMINDER_QUIET_MS - 60_000).toISOString();

const stableford: DeliveryGame = {
  game_mode: 'stableford',
  mode_config: null,
  hole_from: 1,
  hole_to: 18,
  tournament_id: null,
  source_game_id: null, is_round_card: false,
};

function player(user_id: string, overrides: Partial<SweepPlayer> = {}): SweepPlayer {
  return {
    user_id,
    team_number: null,
    flight_number: 1,
    withdrawn_at: null,
    submitted_at: null,
    deliver_reminder_sent_at: null,
    is_guest: false,
    ...overrides,
  };
}

/** A card with `holes` holes, all keyed by `by`, the last one at `lastAt`. */
function card(
  user_id: string,
  by: string,
  { holes = 18, lastAt = OLD, lastBy = by }: { holes?: number; lastAt?: string; lastBy?: string } = {},
): SweepScore[] {
  return Array.from({ length: holes }, (_, i) => ({
    user_id,
    hole_number: i + 1,
    strokes: 4,
    entered_by: i === holes - 1 ? lastBy : by,
    updated_at: i === holes - 1 ? lastAt : new Date(Date.parse(lastAt) - (holes - i) * 60_000).toISOString(),
    client_updated_at: new Date(Date.parse(lastAt) - (holes - i) * 60_000).toISOString(),
  }));
}

function groups(players: SweepPlayer[], scores: SweepScore[], opts: { game?: DeliveryGame; siblings?: Set<string>; front?: Map<string, SegmentCard>; decided?: boolean } = {}) {
  return deliveryReminderGroups({
    players,
    scores,
    game: opts.game ?? stableford,
    now: NOW,
    undeliveredSiblingUserIds: opts.siblings,
    frontNineCards: opts.front,
    decided: opts.decided,
  });
}

describe('deliveryReminderGroups', () => {
  it('tomt spill: ingen påminnelser', () => {
    expect(groups([], [])).toEqual([]);
  });

  it('ett fullt eget kort, siste hull for over et kvarter siden: eieren får én påminnelse', () => {
    expect(groups([player('kari')], card('kari', 'kari'))).toEqual([
      { recipientId: 'kari', cardUserIds: ['kari'], otherCardUserIds: [] },
    ]);
  });

  it('føreren av tre kort får én samlet påminnelse, gjestekortet med', () => {
    const players = [player('kari'), player('ola'), player('gjest', { is_guest: true })];
    const scores = [...card('kari', 'kari'), ...card('ola', 'kari'), ...card('gjest', 'kari')];

    expect(groups(players, scores)).toEqual([
      { recipientId: 'kari', cardUserIds: ['kari', 'ola', 'gjest'], otherCardUserIds: ['ola', 'gjest'] },
    ]);
  });

  it('føreren har levert sitt eget: påminnelsen gjelder bare makkerkortene', () => {
    const players = [player('kari', { submitted_at: OLD }), player('ola')];
    const scores = [...card('kari', 'kari'), ...card('ola', 'kari')];

    expect(groups(players, scores)).toEqual([
      { recipientId: 'kari', cardUserIds: ['ola'], otherCardUserIds: ['ola'] },
    ]);
  });

  it.each([
    ['nøyaktig et kvarter siden: purres', REMINDER_QUIET_MS, true],
    ['ett sekund under et kvarter: purres ikke ennå', REMINDER_QUIET_MS - 1000, false],
  ])('%s', (_label, ageMs, due) => {
    const lastAt = new Date(NOW - ageMs).toISOString();
    const result = groups([player('kari')], card('kari', 'kari', { lastAt }));
    expect(result.length).toBe(due ? 1 : 0);
  });

  it('en fører med flere kort får én påminnelse et kvarter etter det siste av dem, ikke én per kort', () => {
    // Evaluator F1: Kari keyed three cards. Ola's hole 7 was corrected two
    // minutes after the last hole, so his card went quiet later than the other
    // two. A run in between must not remind Kari twice.
    const T0 = Date.parse('2026-09-29T11:00:00.000Z');
    const at = (ms: number) => new Date(ms).toISOString();
    const players = [player('kari'), player('ola'), player('gjest', { is_guest: true })];
    const scores = [
      ...card('kari', 'kari', { lastAt: at(T0) }),
      ...card('ola', 'kari', { lastAt: at(T0) }).map((s) =>
        s.hole_number === 7 ? { ...s, updated_at: at(T0 + 2 * 60_000) } : s,
      ),
      ...card('gjest', 'kari', { lastAt: at(T0) }),
    ];
    const runAt = (minutes: number) =>
      deliveryReminderGroups({ players, scores, game: stableford, now: T0 + minutes * 60_000 });

    expect(runAt(16)).toEqual([]);
    expect(runAt(17)).toEqual([
      { recipientId: 'kari', cardUserIds: ['kari', 'ola', 'gjest'], otherCardUserIds: ['ola', 'gjest'] },
    ]);
  });

  it('17 av 18 hull: ikke ferdig, ingen påminnelse', () => {
    expect(groups([player('kari')], card('kari', 'kari', { holes: 17 }))).toEqual([]);
  });

  it.each([
    ['alt purret', { deliver_reminder_sent_at: OLD }],
    ['levert', { submitted_at: OLD }],
    ['trukket', { withdrawn_at: OLD }],
  ])('et kort som er %s, er ikke med', (_label, overrides) => {
    expect(groups([player('kari', overrides)], card('kari', 'kari'))).toEqual([]);
  });

  it('en trukket fører får ingenting; eieren av et vanlig kort får sitt eget', () => {
    const players = [player('kari', { withdrawn_at: OLD }), player('ola'), player('gjest', { is_guest: true })];
    const scores = [...card('ola', 'kari'), ...card('gjest', 'kari')];

    // Ola can deliver his own card; the guest cannot, and nobody else keyed it.
    expect(groups(players, scores)).toEqual([
      { recipientId: 'ola', cardUserIds: ['ola'], otherCardUserIds: [] },
    ]);
  });

  it('siste hull tastet av en som ikke kan levere kortet: eieren får påminnelsen', () => {
    // Ola keyed 1–17 himself and Kari keyed 18. Kari may not deliver Ola's
    // card (flightDeliveryCandidates), so a reminder to her would be a dead end.
    const players = [player('kari'), player('ola')];
    const scores = card('ola', 'ola', { lastBy: 'kari' });

    expect(groups(players, scores)).toEqual([
      { recipientId: 'ola', cardUserIds: ['ola'], otherCardUserIds: [] },
    ]);
  });

  it('likt tidspunkt på to hull: høyest hullnummer avgjør hvem som tastet sist', () => {
    // A guest card may be delivered by anyone in the flight once it is full,
    // so both Ola and Kari could get this reminder. Hole 17 (Ola) and hole 18
    // (Kari) were written at the same instant: hole 18 wins.
    const players = [player('kari'), player('ola'), player('gjest', { is_guest: true })];
    const scores = card('gjest', 'ola').map((s) =>
      s.hole_number >= 17 ? { ...s, updated_at: OLD, entered_by: s.hole_number === 18 ? 'kari' : 'ola' } : s,
    );
    expect(groups(players, scores)).toEqual([
      { recipientId: 'kari', cardUserIds: ['gjest'], otherCardUserIds: ['gjest'] },
    ]);
  });

  it('split-cup: en front9-spiller med ulevert back9-søsken purres ikke her', () => {
    const front9: DeliveryGame = { game_mode: 'stableford', mode_config: null, hole_from: 1, hole_to: 9, tournament_id: 'cup', source_game_id: null, is_round_card: false };
    const scores = card('kari', 'kari', { holes: 9 });

    expect(groups([player('kari')], scores, { game: front9, siblings: new Set(['kari']) })).toEqual([]);
    expect(groups([player('kari')], scores, { game: front9 })).toEqual([
      { recipientId: 'kari', cardUserIds: ['kari'], otherCardUserIds: [] },
    ]);
  });

  // #3174: a group that started on hole 10 still has holes 1–9 in the other game.
  describe('split cup day, holes 10–18 are full', () => {
    const back9: DeliveryGame = { game_mode: 'best_ball', mode_config: null, hole_from: 10, hole_to: 18, tournament_id: 'cup', source_game_id: null, is_round_card: false };
    const full = card('kari', 'kari', { holes: 9 }).map((row) => ({ ...row, hole_number: row.hole_number + 9 }));
    // Entered a minute apart. The phone sends them later, so the server's time says nothing about the order.
    const front = (holes: number, firstAt: number, newestAt = OLD) =>
      new Map([['kari', segmentCard(Array.from({ length: holes }, (_, i) => ({
        hole_number: i + 1,
        client_updated_at: new Date(firstAt + i * 60_000).toISOString(),
        updated_at: newestAt,
      })))]]);
    const BEFORE = Date.parse(OLD) - 3 * 3_600_000;
    const AFTER = Date.parse(OLD) + 60_000;
    const reminder = [{ recipientId: 'kari', cardUserIds: ['kari'], otherCardUserIds: [] }];
    const JUST_NOW = new Date(NOW - 60_000).toISOString();

    it.each([
      ['holes 1–9 are not played', front(0, 0), []],
      ['one of holes 1–9 is left, and she started on hole 10', front(8, AFTER), []],
      ['one of holes 1–9 is left, and she started on hole 1', front(8, BEFORE), reminder],
      ['the match was over on hole 7, and she started on hole 1', front(7, BEFORE), reminder],
      ['holes 1–9 are full, and the last one is a minute old', front(9, AFTER, JUST_NOW), []],
      ['holes 1–9 are full and quiet', front(9, AFTER), reminder],
      ['holes 1–9 are delivered, or not hers', new Map(), reminder],
    ])('%s', (_what, cards, expected) => {
      expect(groups([player('kari')], full, { game: back9, front: cards })).toEqual(expected);
    });

    // A match that was over early leaves holes open for good, so the wait has an end.
    const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
    const quietFor = (holes: number, backMinutes: number, frontMinutes: number) =>
      groups(
        [player('kari')],
        card('kari', 'kari', { holes: 9, lastAt: ago(backMinutes) }).map((row) => ({ ...row, hole_number: row.hole_number + 9 })),
        { game: back9, front: front(holes, NOW - (backMinutes - 1) * 60_000, ago(frontMinutes)) },
      );

    it.each<[string, number, number, number, typeof reminder]>([
      ['one hole is left, quiet for over two hours', 8, 240, 121, reminder],
      ['one hole is left, quiet for 30 minutes', 8, 150, 30, []],
      ['none of holes 1–9 is played, quiet for over two hours', 0, 121, 0, reminder],
      ['none of holes 1–9 is played, quiet for 30 minutes', 0, 30, 0, []],
      ['one hole is left, and only holes 10–18 are quiet', 8, 240, 119, []],
    ])('started on hole 10: %s', (_what, holes, backMinutes, frontMinutes, expected) => {
      expect(quietFor(holes, backMinutes, frontMinutes)).toEqual(expected);
    });
  });

  // #3198: an app build from before the change cannot deliver another player's
  // card in a short round, so the owner of the card gets the reminder.
  describe('a match of its own over nine holes', () => {
    const match: DeliveryGame = { game_mode: 'singles_matchplay', mode_config: null, hole_from: 1, hole_to: 9, tournament_id: null, source_game_id: null, is_round_card: false };
    const kari = player('kari', { team_number: 1 });
    const nine = (id: string) => card(id, 'kari', { holes: 9 });

    it('the opponent with an account gets their own reminder, not the scorekeeper', () => {
      expect(groups([kari, player('ola', { team_number: 2 })], [...nine('kari'), ...nine('ola')], { game: match })).toEqual([
        { recipientId: 'kari', cardUserIds: ['kari'], otherCardUserIds: [] },
        { recipientId: 'ola', cardUserIds: ['ola'], otherCardUserIds: [] },
      ]);
    });

    it('a guest with an empty hole may still be playing, so nobody is reminded', () => {
      const players = [{ ...kari, submitted_at: OLD }, player('gjest', { team_number: 2, is_guest: true })];
      expect(groups(players, [...nine('kari'), ...nine('gjest').slice(1)], { game: match })).toEqual([]);
      expect(groups(players, nine('gjest'), { game: match })).toEqual([
        { recipientId: 'kari', cardUserIds: ['gjest'], otherCardUserIds: ['gjest'] },
      ]);
    });

    it('a guest has no account, so the scorekeeper gets the reminder for that card', () => {
      const players = [kari, player('gjest', { team_number: 2, is_guest: true })];
      expect(groups(players, [...nine('kari'), ...nine('gjest')], { game: match })).toEqual([
        { recipientId: 'kari', cardUserIds: ['kari', 'gjest'], otherCardUserIds: ['gjest'] },
      ]);
    });
  });

  // #3174: a match can be won with holes left, and those are never entered.
  describe('a match that is decided with holes left', () => {
    const match: DeliveryGame = { ...stableford, game_mode: 'singles_matchplay' };
    const players = [player('kari', { team_number: 1 }), player('ola', { team_number: 2 })];
    const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
    const fourteen = (lastAt = ago(46)) => [...card('kari', 'kari', { holes: 14, lastAt }), ...card('ola', 'kari', { holes: 14, lastAt })];
    const own = (id: string) => ({ recipientId: id, cardUserIds: [id], otherCardUserIds: [] });

    it('the cards are finished, and each goes to its owner', () => {
      expect(groups(players, fourteen(), { game: match, decided: true })).toEqual([own('kari'), own('ola')]);
      expect(groups(players, fourteen(), { game: match })).toEqual([]);
    });

    it.each([
      [44, []],
      [45, [own('kari'), own('ola')]],
    ])('no more strokes after hole 14, %i minutes later', (minutes, expected) => {
      expect(DECIDED_QUIET_MS).toBe(45 * 60_000);
      expect(groups(players, fourteen(ago(minutes)), { game: match, decided: true })).toEqual(expected);
    });

    it('the wait counts from the last stroke in the match, whoever it was for', () => {
      const scores = [...card('kari', 'kari', { holes: 15, lastAt: ago(44) }), ...card('ola', 'ola', { holes: 14, lastAt: ago(60) })];
      expect(groups(players, scores, { game: match, decided: true })).toEqual([]);
    });

    it('the group plays on, a hole every 16 minutes: one reminder, a quarter of an hour after hole 18', () => {
      const start = NOW;
      const strokes = ['kari', 'ola'].flatMap((user_id) =>
        Array.from({ length: 18 }, (_, i): SweepScore => {
          const at = new Date(start + (i + 1 - 14) * 16 * 60_000).toISOString();
          return { user_id, hole_number: i + 1, strokes: 4, entered_by: 'kari', updated_at: at, client_updated_at: at };
        }),
      );
      const sent: [number, string][] = [];
      const stamped = new Map<string, string>();
      for (let minute = 0; minute <= 4 * 16 + 120; minute += 1) {
        const now = start + minute * 60_000;
        for (const group of deliveryReminderGroups({
          players: players.map((p) => ({ ...p, deliver_reminder_sent_at: stamped.get(p.user_id) ?? null })),
          scores: strokes.filter((s) => Date.parse(s.updated_at) <= now),
          game: match,
          now,
          decided: true,
        })) {
          sent.push([minute, group.cardUserIds.join()]);
          group.cardUserIds.forEach((id) => stamped.set(id, 'sent'));
        }
      }
      // Kari keyed both full cards, so she gets one reminder for the two.
      expect(sent).toEqual([[4 * 16 + 15, 'kari,ola']]);
    });

    it.each([
      ['the other card has its own owner', 'ola'],
      ['the same player is reminded about both', 'kari'],
    ])('a full card goes after a quarter of an hour while another has holes left: %s', (_what, keyer) => {
      const guest = keyer === 'kari';
      const two = [{ ...players[0], submitted_at: guest ? OLD : null }, { ...players[1], is_guest: guest }, player('per', { team_number: 2, is_guest: guest })];
      const game: DeliveryGame = { ...match, game_mode: 'fourball_matchplay' };
      const scores = (full: number, open: number) => [
        ...card('kari', 'kari', { lastAt: ago(full) }),
        ...card('ola', keyer, { lastAt: ago(full) }),
        ...card('per', guest ? 'kari' : 'per', { holes: 14, lastAt: ago(open) }),
      ];
      const cards = (full: number, open: number) =>
        groups(two, scores(full, open), { game, decided: true }).flatMap((group) => group.cardUserIds);
      const fullCards = guest ? ['ola'] : ['kari', 'ola'];
      expect(cards(16, 1)).toEqual(fullCards);
      expect(cards(16, 44)).toEqual(fullCards);
      expect(cards(46, 46)).toEqual([...fullCards, 'per']);
    });

    it('a partner without a stroke gets the reminder too, as on «Avslutt»', () => {
      const four = [...players, player('per', { team_number: 2 })];
      const fourball: DeliveryGame = { ...match, game_mode: 'fourball_matchplay' };
      expect(groups(four, fourteen(), { game: fourball, decided: true })).toEqual([own('kari'), own('ola'), own('per')]);
    });

    it('the guest\'s card follows once the scorekeeper has delivered their own', () => {
      const withGuest = (submitted_at: string | null) => [{ ...players[0], submitted_at }, { ...players[1], is_guest: true }];
      expect(groups(withGuest(null), fourteen(), { game: match, decided: true })).toEqual([own('kari')]);
      expect(groups(withGuest(OLD), fourteen(), { game: match, decided: true })).toEqual([
        { recipientId: 'kari', cardUserIds: ['ola'], otherCardUserIds: ['ola'] },
      ]);
    });
  });

  it('ett-balls-lag: lagkameratens kort går til den som førte, og teller ikke som andres', () => {
    const scramble: DeliveryGame = { game_mode: 'texas_scramble', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false };
    // Kari is the captain (lex-min on team 1) and holds the team's rows.
    const players = [player('kari', { team_number: 1 }), player('ola', { team_number: 1 })];
    const scores = card('kari', 'kari');

    expect(groups(players, scores, { game: scramble })).toEqual([
      { recipientId: 'kari', cardUserIds: ['kari', 'ola'], otherCardUserIds: [] },
    ]);
  });

  // Porterte fra den gamle sidebesøk-purringen (#2041, #2067): lagkortene.
  function rows(user_id: string, from: number, to: number, by = user_id): SweepScore[] {
    return Array.from({ length: to - from + 1 }, (_, i) => ({
      user_id,
      hole_number: from + i,
      strokes: 4,
      entered_by: by,
      updated_at: new Date(Date.parse(OLD) - (to - from - i) * 60_000).toISOString(),
      client_updated_at: OLD,
    }));
  }

  it('patsome: hver leverer sitt eget, så kapteinen får ikke makkerens påminnelse', () => {
    // Makker has 6 own rows and 12 on the captain's shared ball. Patsome has
    // no team cascade and no flight delivery: the captain cannot deliver the
    // makker's card, so the makker gets their own reminder.
    const game: DeliveryGame = { game_mode: 'patsome', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false };
    const players = [player('kaptein', { team_number: 1 }), player('makker', { team_number: 1 })];
    const scores = [...rows('kaptein', 1, 18), ...rows('makker', 1, 6)];

    expect(groups(players, scores, { game })).toEqual([
      { recipientId: 'kaptein', cardUserIds: ['kaptein'], otherCardUserIds: [] },
      { recipientId: 'makker', cardUserIds: ['makker'], otherCardUserIds: [] },
    ]);
  });

  it('best ball: makkeren uten egne rader er ikke ferdig, selv om kapteinen har 18', () => {
    const game: DeliveryGame = { game_mode: 'best_ball', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false };
    const players = [player('kaptein', { team_number: 1 }), player('makker', { team_number: 1 })];

    expect(groups(players, rows('kaptein', 1, 18), { game })).toEqual([
      { recipientId: 'kaptein', cardUserIds: ['kaptein'], otherCardUserIds: [] },
    ]);
  });

  it('texas scramble med trukket kaptein: makkeren med 9 hull på kapteinen og 9 egne purres (#2067)', () => {
    const game: DeliveryGame = { game_mode: 'texas_scramble', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false };
    const players = [
      player('kaptein', { team_number: 1, withdrawn_at: '2026-09-29T09:00:00.000Z' }),
      player('makker', { team_number: 1 }),
    ];
    const scores = [...rows('kaptein', 1, 9), ...rows('makker', 10, 18)];

    expect(groups(players, scores, { game })).toEqual([
      { recipientId: 'makker', cardUserIds: ['makker'], otherCardUserIds: [] },
    ]);
  });

  it('lagkort ført av en fra det andre laget: én påminnelse til laget, ikke én per medlem', () => {
    // Evaluator F3: four players are one flight, so Per (team 2) could key
    // team 1's shared ball. Per cannot deliver it, but anyone on team 1 can,
    // with one delivery. One reminder goes to the team's row owner (Kari).
    const game: DeliveryGame = { game_mode: 'texas_scramble', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false };
    const players = [
      player('kari', { team_number: 1 }),
      player('ola', { team_number: 1 }),
      player('per', { team_number: 2 }),
      player('pia', { team_number: 2 }),
    ];

    expect(groups(players, rows('kari', 1, 18, 'per'), { game })).toEqual([
      { recipientId: 'kari', cardUserIds: ['kari', 'ola'], otherCardUserIds: [] },
    ]);
  });

  it('er lagets radeier en gjest, går lagets ene påminnelse til første medlem som kan få den', () => {
    // Round 2 residual: 'agjest' is lex-min, so the captain, but a guest can
    // never be reminded. The team still gets one reminder, not one each.
    const game: DeliveryGame = { game_mode: 'texas_scramble', mode_config: null, hole_from: 1, hole_to: 18, tournament_id: null, source_game_id: null, is_round_card: false };
    const players = [
      player('agjest', { team_number: 1, is_guest: true }),
      player('bo', { team_number: 1 }),
      player('cato', { team_number: 1 }),
      player('per', { team_number: 2 }),
    ];

    expect(groups(players, rows('agjest', 1, 18, 'per'), { game })).toEqual([
      { recipientId: 'bo', cardUserIds: ['agjest', 'bo', 'cato'], otherCardUserIds: [] },
    ]);
  });

  it('en gjest som ingen aktiv kan levere for, gir ingen påminnelse', () => {
    const players = [player('gjest', { is_guest: true })];
    expect(groups(players, card('gjest', 'gjest'))).toEqual([]);
  });
});

// #2814: in a simulator league the one who kept the card hands it over and
// becomes its marker. The card is then the owner's to deliver, so the
// reminder goes to the owner, never to the one who kept it.
describe('deliveryReminderGroups: a card handed over in a simulator league', () => {
  it('reminds the owner, not the one who kept it', () => {
    const players = [
      player('a', { submitted_at: OLD, marker_user_id: 'b' }),
      player('b', { marker_user_id: 'a' }),
    ];
    expect(groups(players, card('b', 'a'))).toEqual([
      { recipientId: 'b', cardUserIds: ['b'], otherCardUserIds: [] },
    ]);
  });

  it('still reminds the one who kept a card that was never handed over', () => {
    const players = [player('a', { submitted_at: OLD }), player('b')];
    expect(groups(players, card('b', 'a'))).toEqual([
      { recipientId: 'a', cardUserIds: ['b'], otherCardUserIds: ['b'] },
    ]);
  });
});
