import { describe, it, expect } from 'vitest';
import {
  MAX_FLIGHT_SIZE,
  isSingleFlightGame,
  needsFlightAssignment,
  unassignedActivePlayers,
  suggestFlightSplit,
  flightBuckets,
  peersForApproval,
  canApproveScorecardFor,
  isFlightMate,
  pendingApprovalsFor,
  eligibleForFlightAssignment,
  flightIsFreeGrouping,
  hasStartlista,
  noPeerApproves,
  organizerApprovalRow,
  resolveFlight,
  type FlightPlayer,
  type OrganizerApprovalRow,
} from './flightScope';
import { MODE_LABELS, type GameMode } from '@/lib/scoring/modes/types';

// Helper: active player with flight
function p(
  user_id: string,
  flight_number: number | null = null,
  withdrawn_at: string | null = null,
): FlightPlayer {
  return { user_id, flight_number, withdrawn_at };
}

// Helper: withdrawn player
function withdrawn(user_id: string, flight_number: number | null = null): FlightPlayer {
  return p(user_id, flight_number, '2026-01-01T00:00:00Z');
}

// ─── MAX_FLIGHT_SIZE ─────────────────────────────────────────────────────────

describe('MAX_FLIGHT_SIZE', () => {
  it('er 4', () => {
    expect(MAX_FLIGHT_SIZE).toBe(4);
  });
});

// ─── isSingleFlightGame ───────────────────────────────────────────────────────

describe('isSingleFlightGame', () => {
  const stableford: GameMode = 'stableford';
  const wolf: GameMode = 'wolf';
  const skins: GameMode = 'skins';
  const singles: GameMode = 'singles_matchplay';

  it.each<[string, GameMode, FlightPlayer[], boolean]>([
    [
      '1 aktiv spiller → single flight',
      stableford,
      [p('u1')],
      true,
    ],
    [
      '4 aktive spillere → single flight (grense)',
      stableford,
      [p('u1'), p('u2'), p('u3'), p('u4')],
      true,
    ],
    [
      '5 aktive spillere → ikke single flight',
      skins,
      [p('u1'), p('u2'), p('u3'), p('u4'), p('u5')],
      false,
    ],
    [
      '6 aktive spillere → ikke single flight',
      stableford,
      [p('u1'), p('u2'), p('u3'), p('u4'), p('u5'), p('u6')],
      false,
    ],
    [
      'wolf med 5 spillere → single flight (wolf-unntak)',
      wolf,
      [p('u1'), p('u2'), p('u3'), p('u4'), p('u5')],
      true,
    ],
    [
      'wolf med 3 spillere → single flight',
      wolf,
      [p('u1'), p('u2'), p('u3')],
      true,
    ],
    [
      'trukkede teller ikke: 5 totalt, 1 trukket → 4 aktive → single flight',
      stableford,
      [p('u1'), p('u2'), p('u3'), p('u4'), withdrawn('u5')],
      true,
    ],
    [
      'trukkede teller ikke: 6 totalt, 1 trukket → 5 aktive → ikke single flight',
      skins,
      [p('u1'), p('u2'), p('u3'), p('u4'), p('u5'), withdrawn('u6')],
      false,
    ],
    [
      'singles matchplay, 2 spillere → single flight',
      singles,
      [p('u1', 1), p('u2', 2)],
      true,
    ],
    [
      'tom roster → single flight (0 ≤ 4)',
      stableford,
      [],
      true,
    ],
  ])('%s', (_, mode, players, expected) => {
    expect(isSingleFlightGame(mode, players)).toBe(expected);
  });
});

// ─── needsFlightAssignment ────────────────────────────────────────────────────

describe('needsFlightAssignment', () => {
  const skins: GameMode = 'skins';
  const stableford: GameMode = 'stableford';
  const wolf: GameMode = 'wolf';

  it.each<[string, GameMode, FlightPlayer[], boolean]>([
    [
      '≤4 aktive (single-flight) → false',
      stableford,
      [p('u1'), p('u2'), p('u3')],
      false,
    ],
    [
      'wolf med 5 → false (wolf = alltid single-flight)',
      wolf,
      [p('u1'), p('u2'), p('u3'), p('u4'), p('u5')],
      false,
    ],
    [
      '>4 aktive, alle har flight → false',
      skins,
      [p('u1', 1), p('u2', 1), p('u3', 1), p('u4', 1), p('u5', 2), p('u6', 2)],
      false,
    ],
    [
      '>4 aktive, noen uten flight → true',
      skins,
      [p('u1', 1), p('u2', 1), p('u3', null), p('u4', null), p('u5', null)],
      true,
    ],
    [
      '>4 aktive, alle uten flight → true',
      skins,
      [p('u1'), p('u2'), p('u3'), p('u4'), p('u5')],
      true,
    ],
    [
      'trukkede ignoreres: 6 spillere, 1 trukket → 5 aktive uten flight → true',
      skins,
      [p('u1'), p('u2'), p('u3'), p('u4'), p('u5'), withdrawn('u6')],
      true,
    ],
    [
      'trukkede ignoreres: 6 spillere, 2 trukkede → 4 aktive → false',
      stableford,
      [p('u1'), p('u2'), p('u3'), p('u4'), withdrawn('u5'), withdrawn('u6')],
      false,
    ],
  ])('%s', (_, mode, players, expected) => {
    expect(needsFlightAssignment(mode, players)).toBe(expected);
  });
});

// ─── unassignedActivePlayers ─────────────────────────────────────────────────

describe('unassignedActivePlayers', () => {
  it('returnerer bare aktive spillere uten flight', () => {
    const players: FlightPlayer[] = [
      p('u1', 1),
      p('u2', null),
      p('u3', 2),
      p('u4', null),
      withdrawn('u5', null),
    ];
    const result = unassignedActivePlayers(players);
    expect(result.map((r) => r.user_id)).toEqual(['u2', 'u4']);
  });

  it('tom liste når alle har flight', () => {
    const players = [p('u1', 1), p('u2', 1)];
    expect(unassignedActivePlayers(players)).toEqual([]);
  });

  it('ignorerer trukkede selv med null flight', () => {
    const players = [withdrawn('u1', null), withdrawn('u2', null)];
    expect(unassignedActivePlayers(players)).toEqual([]);
  });
});

// ─── suggestFlightSplit ───────────────────────────────────────────────────────

describe('suggestFlightSplit', () => {
  it('4 spillere → alle flight 1', () => {
    const players = [p('u1'), p('u2'), p('u3'), p('u4')];
    const result = suggestFlightSplit(players);
    expect(result).toHaveLength(4);
    for (const r of result) {
      expect(r.flight_number).toBe(1);
    }
  });

  it('8 spillere → flight 1 (fire) + flight 2 (fire)', () => {
    const players = Array.from({ length: 8 }, (_, i) => p(`u${i + 1}`));
    const result = suggestFlightSplit(players);
    const byFlight = new Map<number, number>();
    for (const r of result) {
      byFlight.set(r.flight_number, (byFlight.get(r.flight_number) ?? 0) + 1);
    }
    expect(byFlight.get(1)).toBe(4);
    expect(byFlight.get(2)).toBe(4);
  });

  it('5 spillere → flight 1 (fire) + flight 2 (én)', () => {
    const players = Array.from({ length: 5 }, (_, i) => p(`u${i + 1}`));
    const result = suggestFlightSplit(players);
    const byFlight = new Map<number, number>();
    for (const r of result) {
      byFlight.set(r.flight_number, (byFlight.get(r.flight_number) ?? 0) + 1);
    }
    expect(byFlight.get(1)).toBe(4);
    expect(byFlight.get(2)).toBe(1);
  });

  it('9 spillere → tre flighter (4+4+1)', () => {
    const players = Array.from({ length: 9 }, (_, i) => p(`u${i + 1}`));
    const result = suggestFlightSplit(players);
    const byFlight = new Map<number, number>();
    for (const r of result) {
      byFlight.set(r.flight_number, (byFlight.get(r.flight_number) ?? 0) + 1);
    }
    expect(byFlight.size).toBe(3);
    expect(byFlight.get(1)).toBe(4);
    expect(byFlight.get(2)).toBe(4);
    expect(byFlight.get(3)).toBe(1);
  });

  it('returnerer user_id og flight_number per spiller', () => {
    const players = [p('alice'), p('bob')];
    const result = suggestFlightSplit(players);
    expect(result).toEqual([
      { user_id: 'alice', flight_number: 1 },
      { user_id: 'bob', flight_number: 1 },
    ]);
  });

  it('trukkede spillere hoppes over', () => {
    const players = [p('u1'), withdrawn('u2'), p('u3'), p('u4'), p('u5')];
    const result = suggestFlightSplit(players);
    const ids = result.map((r) => r.user_id);
    expect(ids).not.toContain('u2');
    // 4 aktive → flight 1
    expect(result.every((r) => r.flight_number === 1)).toBe(true);
  });

  it('respekterer rekkefølgen i arrayet (signups-rekkefølge)', () => {
    const players = Array.from({ length: 5 }, (_, i) => p(`u${i + 1}`));
    const result = suggestFlightSplit(players);
    // u1..u4 → flight 1, u5 → flight 2
    expect(result.find((r) => r.user_id === 'u1')?.flight_number).toBe(1);
    expect(result.find((r) => r.user_id === 'u4')?.flight_number).toBe(1);
    expect(result.find((r) => r.user_id === 'u5')?.flight_number).toBe(2);
  });
});

// ─── peersForApproval ────────────────────────────────────────────────────────

describe('peersForApproval', () => {
  const singles: GameMode = 'singles_matchplay';
  const stableford: GameMode = 'stableford';
  const skins: GameMode = 'skins';
  const wolf: GameMode = 'wolf';

  it('singles matchplay, 2 spillere: motstander er peer', () => {
    // Én-flight-regel: 2 aktive → singleFlight.
    const players = [p('alice', 1), p('bob', 2)];
    expect(peersForApproval(players, singles, 'alice')).toEqual(['bob']);
    expect(peersForApproval(players, singles, 'bob')).toEqual(['alice']);
  });

  it('foursomes, 4 spillere: alle tre andre er peers (kryss-lag)', () => {
    const foursomes: GameMode = 'foursomes_matchplay';
    const players = [p('a', 1), p('b', 1), p('c', 2), p('d', 2)];
    const peers = peersForApproval(players, foursomes, 'a');
    expect(peers.sort()).toEqual(['b', 'c', 'd']);
  });

  it('wolf med 5 spillere: alle fire andre er peers', () => {
    const players = Array.from({ length: 5 }, (_, i) => p(`u${i + 1}`, null));
    const peers = peersForApproval(players, wolf, 'u1');
    expect(peers.sort()).toEqual(['u2', 'u3', 'u4', 'u5']);
  });

  it('>4 spillere med tildelte flighter: kun samme flight', () => {
    // 6 spillere: flight 1 = a,b,c,d; flight 2 = e,f
    const players = [
      p('a', 1), p('b', 1), p('c', 1), p('d', 1),
      p('e', 2), p('f', 2),
    ];
    const peers = peersForApproval(players, skins, 'a');
    expect(peers.sort()).toEqual(['b', 'c', 'd']);
    // flight 2
    expect(peersForApproval(players, skins, 'e').sort()).toEqual(['f']);
  });

  it('>4 spillere uten flight: ingen peers', () => {
    const players = Array.from({ length: 5 }, (_, i) => p(`u${i + 1}`, null));
    expect(peersForApproval(players, stableford, 'u1')).toEqual([]);
  });

  it('trukkede spillere ekskluderes alltid', () => {
    // 4 aktive + 1 trukket → singleFlight, men trukket teller ikke som peer.
    const players = [p('a', 1), p('b', 2), p('c', null), p('d', null), withdrawn('wd')];
    const peers = peersForApproval(players, singles, 'a');
    expect(peers).not.toContain('wd');
    expect(peers.sort()).toEqual(['b', 'c', 'd']);
  });

  it('userId selv ekskluderes alltid', () => {
    const players = [p('me', 1), p('other', 2)];
    const peers = peersForApproval(players, singles, 'me');
    expect(peers).not.toContain('me');
  });

  it('#2200: den som leverte kortet for eieren, er ikke attestant', () => {
    const players = [p('a', 1), p('b', 1), p('c', 1)];
    expect(peersForApproval(players, stableford, 'a', 'b')).toEqual(['c']);
  });

  it('#2200: eget levert kort (submittedBy = eieren) endrer ingenting', () => {
    const players = [p('a', 1), p('b', 1), p('c', 1)];
    expect(peersForApproval(players, stableford, 'a', 'a').sort()).toEqual(['b', 'c']);
  });
});

// ─── canApproveScorecardFor ──────────────────────────────────────────────────

describe('canApproveScorecardFor', () => {
  it('#2200: den som leverte kortet, kan ikke godkjenne det (eierens valg 2026-09-27)', () => {
    const players = [p('ola', 1), p('kari', 1), p('per', 1)];
    expect(canApproveScorecardFor(players, 'stableford', 'kari', 'ola', 'kari')).toBe(false);
    expect(canApproveScorecardFor(players, 'stableford', 'per', 'ola', 'kari')).toBe(true);
  });

  it('#2661: a card that names a marker has no attestant in the flight', () => {
    const players: FlightPlayer[] = [{ ...p('ola', 1), marker_user_id: 'mia' }, p('kari', 1)];
    expect(canApproveScorecardFor(players, 'stableford', 'kari', 'ola')).toBe(false);
    // The marker is not in the flight, so the in-flight rule never names them.
    expect(canApproveScorecardFor(players, 'stableford', 'mia', 'ola')).toBe(false);
    // The flightmate's own card, without a marker, keeps the rule.
    expect(canApproveScorecardFor(players, 'stableford', 'ola', 'kari')).toBe(true);
  });

  it('#2200: uten kjent leverandør gjelder regelen som før', () => {
    const players = [p('ola', 1), p('kari', 1)];
    expect(canApproveScorecardFor(players, 'stableford', 'kari', 'ola', null)).toBe(true);
    expect(canApproveScorecardFor(players, 'stableford', 'kari', 'ola')).toBe(true);
  });

  const singles: GameMode = 'singles_matchplay';
  const foursomes: GameMode = 'foursomes_matchplay';
  const stableford: GameMode = 'stableford';
  const skins: GameMode = 'skins';
  const wolf: GameMode = 'wolf';

  // 6 spillere med tildelte flighter: 1 = a,b,c,d — 2 = e,f
  const splitSix: FlightPlayer[] = [
    p('a', 1), p('b', 1), p('c', 1), p('d', 1),
    p('e', 2), p('f', 2),
  ];

  it.each<[string, GameMode, FlightPlayer[], string, string, boolean]>([
    [
      'singles matchplay: motstander på side 2 kan attestere side 1 (#543)',
      singles,
      [p('alice', 1), p('bob', 2)],
      'bob',
      'alice',
      true,
    ],
    [
      'singles matchplay: og motsatt vei',
      singles,
      [p('alice', 1), p('bob', 2)],
      'alice',
      'bob',
      true,
    ],
    [
      'foursomes: kryss-lag attestering (4 aktive → én flight)',
      foursomes,
      [p('a', 1), p('b', 1), p('c', 2), p('d', 2)],
      'a',
      'c',
      true,
    ],
    [
      'wolf med 5 flight-løse: alle attesterer alle',
      wolf,
      Array.from({ length: 5 }, (_, i) => p(`u${i + 1}`, null)),
      'u1',
      'u5',
      true,
    ],
    ['>4 med flighter: samme flight → true', skins, splitSix, 'a', 'b', true],
    ['>4 med flighter: kryss-flight → false', skins, splitSix, 'a', 'e', false],
    [
      '>4 uten flight: ingen kan attestere',
      stableford,
      Array.from({ length: 6 }, (_, i) => p(`u${i + 1}`, null)),
      'u1',
      'u2',
      false,
    ],
    [
      'selv-godkjenning → false',
      singles,
      [p('alice', 1), p('bob', 2)],
      'alice',
      'alice',
      false,
    ],
    [
      'trukket attestant → false',
      singles,
      [p('alice', 1), withdrawn('bob', 2)],
      'bob',
      'alice',
      false,
    ],
    [
      'trukket eier → false',
      singles,
      [withdrawn('alice', 1), p('bob', 2)],
      'bob',
      'alice',
      false,
    ],
    [
      'ukjent attestant → false',
      singles,
      [p('alice', 1), p('bob', 2)],
      'ghost',
      'alice',
      false,
    ],
    [
      'ukjent eier → false',
      singles,
      [p('alice', 1), p('bob', 2)],
      'alice',
      'ghost',
      false,
    ],
  ])('%s', (_, mode, players, approver, owner, expected) => {
    expect(canApproveScorecardFor(players, mode, approver, owner)).toBe(
      expected,
    );
  });

  it('er enig med peersForApproval for alle oppsett (regelen har ett hjem)', () => {
    const setups: [GameMode, FlightPlayer[]][] = [
      [singles, [p('alice', 1), p('bob', 2)]],
      [foursomes, [p('a', 1), p('b', 1), p('c', 2), p('d', 2)]],
      [wolf, Array.from({ length: 5 }, (_, i) => p(`u${i + 1}`, null))],
      [skins, splitSix],
      [stableford, Array.from({ length: 6 }, (_, i) => p(`u${i + 1}`, null))],
      [singles, [p('a', 1), p('b', 2), p('c', null), withdrawn('wd')]],
    ];
    for (const [mode, players] of setups) {
      for (const approver of players) {
        for (const owner of players) {
          expect(
            peersForApproval(players, mode, owner.user_id).includes(
              approver.user_id,
            ),
          ).toBe(
            canApproveScorecardFor(
              players,
              mode,
              approver.user_id,
              owner.user_id,
            ),
          );
        }
      }
    }
  });
});

// ─── isFlightMate ────────────────────────────────────────────────────────────

describe('isFlightMate (#2262)', () => {
  const splitSix: FlightPlayer[] = [
    p('a', 1), p('b', 1), p('c', 1), p('d', 1),
    p('e', 2), p('f', 2),
  ];

  it.each<[string, GameMode, FlightPlayer[], string, string, boolean]>([
    ['én-flight-spill: på tvers av sider', 'singles_matchplay', [p('alice', 1), p('bob', 2)], 'bob', 'alice', true],
    ['>4 med flighter: samme flight', 'skins', splitSix, 'a', 'b', true],
    ['>4 med flighter: annen flight', 'skins', splitSix, 'a', 'e', false],
    ['>4 uten flight', 'stableford', Array.from({ length: 6 }, (_, i) => p(`u${i + 1}`, null)), 'u1', 'u2', false],
    ['markør som har trukket seg, er fortsatt kamerat', 'skins', [...splitSix, withdrawn('g', 1)], 'g', 'a', true],
    ['trukket eier i samme flight', 'skins', [...splitSix.slice(1), withdrawn('a', 1)], 'b', 'a', true],
    ['seg selv', 'singles_matchplay', [p('alice', 1), p('bob', 2)], 'alice', 'alice', false],
    ['ukjent spiller', 'singles_matchplay', [p('alice', 1), p('bob', 2)], 'ghost', 'alice', false],
  ])('%s', (_, mode, players, a, b, expected) => {
    expect(isFlightMate(players, mode, a, b)).toBe(expected);
  });

  it('er alltid sann der canApproveScorecardFor er sann (samme regel, uten aktiv-kravet)', () => {
    const setups: [GameMode, FlightPlayer[]][] = [
      ['singles_matchplay', [p('alice', 1), p('bob', 2)]],
      ['wolf', Array.from({ length: 5 }, (_, i) => p(`u${i + 1}`, null))],
      ['skins', splitSix],
      ['singles_matchplay', [p('a', 1), p('b', 2), p('c', null), withdrawn('wd')]],
    ];
    for (const [mode, players] of setups) {
      for (const approver of players) {
        for (const owner of players) {
          if (canApproveScorecardFor(players, mode, approver.user_id, owner.user_id)) {
            expect(isFlightMate(players, mode, approver.user_id, owner.user_id)).toBe(true);
          }
        }
      }
    }
  });
});

// ─── organizerApprovalRow ────────────────────────────────────────────────────

describe('a guest never approves (#3174)', () => {
  const guest = (id: string, flight: number | null = null) => ({ ...p(id, flight), is_guest: true, submitted_by_user_id: null });
  const account = (id: string, flight: number | null = null) => ({ ...p(id, flight), is_guest: false, submitted_by_user_id: null });

  it('only the players with an account are peers', () => {
    const players = [account('kari'), account('ola'), guest('g1'), guest('g2')];
    expect(peersForApproval(players, 'stableford', 'kari')).toEqual(['ola']);
    expect(peersForApproval(players, 'stableford', 'g1').sort()).toEqual(['kari', 'ola']);
    expect(canApproveScorecardFor(players, 'stableford', 'g1', 'kari')).toBe(false);
  });

  it('alone with guests: nobody can approve the own card, and the organiser approves the guests', () => {
    const players = [account('kari'), guest('g1'), guest('g2')];
    const viewer = { userId: 'kari', isAdmin: false };
    expect(organizerApprovalRow(players, 'stableford', viewer, 'kari')).toBe('own_card_no_peer');
    expect(organizerApprovalRow(players, 'stableford', viewer, 'g1')).toBe('can_approve');
  });

  it('is still a flightmate: the stamp on the card asks about the flight only', () => {
    expect(isFlightMate([account('kari'), guest('g1')], 'stableford', 'kari', 'g1')).toBe(true);
  });
});

describe('noPeerApproves (#3174)', () => {
  const row = (id: string, is_guest: boolean, submitted_by_user_id: string | null, marker_user_id: string | null = null) =>
    ({ ...p(id), is_guest, submitted_by_user_id, marker_user_id });

  it.each([
    ['a guest card the organiser delivered', [row('kari', false, 'kari'), row('g1', true, 'kari')], ['kari', 'g1'], true],
    ['one of the cards has a peer', [row('kari', false, 'kari'), row('ola', false, 'kari'), row('g1', true, 'kari')], ['ola', 'g1'], false],
    ['a card that waits for its marker', [row('kari', false, 'kari', 'mia'), row('g1', true, 'kari')], ['kari', 'g1'], false],
    ['no cards', [row('kari', false, 'kari')], [], false],
  ] as const)('%s', (_, players, cards, expected) => {
    expect(noPeerApproves([...players], 'stableford', cards)).toBe(expected);
  });
});

describe('organizerApprovalRow (#2213)', () => {
  const stableford: GameMode = 'stableford';
  const organizer = { userId: 'kari', isAdmin: false };
  const admin = { userId: 'kari', isAdmin: true };
  // >4 aktive: flight-regelen gjelder, ikke én-flight.
  const bigGame = [
    p('kari', 1),
    withdrawn('ola', 1),
    p('c', 2),
    p('d', 2),
    p('e', 2),
    p('f', 2),
  ];

  it.each<
    [string, FlightPlayer[], { userId: string; isAdmin: boolean }, string, OrganizerApprovalRow]
  >([
    ['admin ser godkjenn også på eget kort', [p('kari'), p('ola')], admin, 'kari', 'can_approve'],
    ['arrangør på en annens kort', [p('kari'), p('ola')], organizer, 'ola', 'can_approve'],
    [
      'eget kort med aktiv medspiller trenger medspilleren',
      [p('kari'), p('ola')],
      organizer,
      'kari',
      'own_card_needs_peer',
    ],
    [
      'eget kort der eneste medspiller er trukket: ingen kan godkjenne',
      [p('kari'), withdrawn('ola')],
      organizer,
      'kari',
      'own_card_no_peer',
    ],
    [
      '>4 med flight: egen flight er trukket mens andre er aktive',
      bigGame,
      organizer,
      'kari',
      'own_card_no_peer',
    ],
  ])('%s', (_, players, viewer, card, expected) => {
    const rows = players.map((row) => ({ ...row, submitted_by_user_id: null, is_guest: false }));
    expect(organizerApprovalRow(rows, stableford, viewer, card)).toBe(expected);
  });

  it('#2661: a card that names a marker waits for the marker, own or not; admin still can', () => {
    const players = [
      { ...p('kari'), is_guest: false, submitted_by_user_id: null, marker_user_id: 'mia' },
      { ...p('ola'), is_guest: false, submitted_by_user_id: null, marker_user_id: 'mia' },
    ];
    expect([
      organizerApprovalRow(players, stableford, organizer, 'ola'),
      organizerApprovalRow(players, stableford, organizer, 'kari'),
      organizerApprovalRow(players, stableford, admin, 'ola'),
      // mayApproveAsMarker: never the owner, never the one who delivered, admin included.
      organizerApprovalRow(players, stableford, admin, 'kari'),
      organizerApprovalRow(
        [players[0], { ...players[1], submitted_by_user_id: 'kari' }],
        stableford,
        admin,
        'ola',
      ),
    ]).toEqual(['card_awaits_marker', 'card_awaits_marker', 'can_approve', 'card_awaits_marker', 'card_awaits_marker']);
  });

  it('#2200: eget kort levert av eneste medspiller: ingen kan godkjenne', () => {
    const players = [
      { ...p('kari'), is_guest: false, submitted_by_user_id: 'ola' },
      { ...p('ola'), is_guest: false, submitted_by_user_id: null },
    ];
    expect(organizerApprovalRow(players, stableford, organizer, 'kari')).toBe(
      'own_card_no_peer',
    );
  });
});

// ─── pendingApprovalsFor ─────────────────────────────────────────────────────

describe('pendingApprovalsFor', () => {
  const singles: GameMode = 'singles_matchplay';
  const skins: GameMode = 'skins';

  // Helper: spiller-rad med innleverings-status
  function card(
    user_id: string,
    flight_number: number | null,
    submitted_at: string | null,
    approved_at: string | null = null,
    withdrawn_at: string | null = null,
  ) {
    return {
      user_id,
      flight_number,
      withdrawn_at,
      submitted_at,
      approved_at,
      submitted_by_user_id: null as string | null,
    };
  }

  const SUBMITTED = '2026-07-28T10:00:00Z';

  it('singles matchplay: motstanderens leverte kort venter på meg', () => {
    const players = [
      card('alice', 1, SUBMITTED),
      card('bob', 2, null),
    ];
    expect(
      pendingApprovalsFor(players, singles, 'bob').map((x) => x.user_id),
    ).toEqual(['alice']);
  });

  it('ekskluderer eget kort, ikke-levert og allerede godkjent', () => {
    const players = [
      card('me', 1, SUBMITTED), // eget kort
      card('submitted', 1, SUBMITTED), // venter → med
      card('notSubmitted', 2, null),
      card('alreadyApproved', 2, SUBMITTED, '2026-07-28T11:00:00Z'),
    ];
    expect(
      pendingApprovalsFor(players, singles, 'me').map((x) => x.user_id),
    ).toEqual(['submitted']);
  });

  it('>4 med flighter: kun egen flight teller', () => {
    const players = [
      card('a', 1, null),
      card('b', 1, SUBMITTED),
      card('c', 1, null),
      card('d', 1, null),
      card('e', 2, SUBMITTED),
      card('f', 2, SUBMITTED),
    ];
    expect(pendingApprovalsFor(players, skins, 'a').map((x) => x.user_id)).toEqual(
      ['b'],
    );
  });

  it('trukket eier faller ut (can_score_for krever to aktive)', () => {
    const players = [
      card('alice', 1, SUBMITTED, null, '2026-07-28T09:00:00Z'),
      card('bob', 2, null),
    ];
    expect(pendingApprovalsFor(players, singles, 'bob')).toEqual([]);
  });

  it('#2200: et kort jeg leverte for en annen, venter ikke på meg', () => {
    const players = [
      { ...card('ola', 1, SUBMITTED), submitted_by_user_id: 'kari' },
      { ...card('per', 1, SUBMITTED), submitted_by_user_id: 'per' },
      { ...card('kari', 1, SUBMITTED), submitted_by_user_id: 'kari' },
    ];
    expect(pendingApprovalsFor(players, skins, 'kari').map((x) => x.user_id)).toEqual([
      'per',
    ]);
    expect(
      pendingApprovalsFor(players, skins, 'per').map((x) => x.user_id).sort(),
    ).toEqual(['kari', 'ola']);
  });
});

// ─── flightIsFreeGrouping (#2290) ────────────────────────────────────────────

describe('flightIsFreeGrouping', () => {
  // Kartet er porten: en ny GameMode uten rad gir rød tsc. Lagstørrelsen er den
  // formatet faktisk spilles med, og svaret er om flighten er en fri gruppering
  // (solo) eller bundet til laget/siden.
  const EXPECTED = {
    solo_strokeplay: [1, true],
    stableford: [1, true],
    modified_stableford: [1, true],
    skins: [1, true],
    nassau: [1, true],
    bingo_bango_bongo: [1, true],
    nines: [1, true],
    round_robin: [1, true],
    acey_deucey: [1, true],
    mini_cup: [1, true],
    mixed_round: [1, true],
    wolf: [1, false],
    best_ball: [2, false],
    texas_scramble: [4, false],
    ambrose: [4, false],
    florida_scramble: [4, false],
    shamble: [4, false],
    patsome: [2, false],
    singles_matchplay: [1, false],
    fourball_matchplay: [2, false],
    foursomes_matchplay: [2, false],
    greensome_matchplay: [2, false],
    chapman_matchplay: [2, false],
    gruesome_matchplay: [2, false],
  } as const satisfies Record<GameMode, readonly [number, boolean]>;

  it('dekker alle GameMode-verdiene', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(Object.keys(MODE_LABELS).sort());
  });

  it.each(Object.entries(EXPECTED) as [GameMode, readonly [number, boolean]][])(
    '%s → %j',
    (mode, [teamSize, expected]) => {
      expect(flightIsFreeGrouping(mode, teamSize)).toBe(expected);
    },
  );

  it('par-stableford (team_size 2) er lag, ikke fri gruppering', () => {
    expect(flightIsFreeGrouping('stableford', 2)).toBe(false);
    expect(flightIsFreeGrouping('modified_stableford', 2)).toBe(false);
  });

  it('ukjent format under kjøring → false (lukket)', () => {
    expect(flightIsFreeGrouping('ukjent' as GameMode, 1)).toBe(false);
  });
});

// ─── eligibleForFlightAssignment ─────────────────────────────────────────────

describe('eligibleForFlightAssignment', () => {
  const skins: GameMode = 'skins';
  const stableford: GameMode = 'stableford';
  const wolf: GameMode = 'wolf';
  const singles: GameMode = 'singles_matchplay';

  /** `n` aktive spillere fordelt fire og fire, slik lagene står i flighten sin. */
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => p(`u${i + 1}`, Math.floor(i / 4) + 1));

  it.each<[string, GameMode, number, FlightPlayer[], boolean]>([
    [
      '5 aktive skins-spillere → eligible',
      skins,
      1,
      Array.from({ length: 5 }, (_, i) => p(`u${i + 1}`)),
      true,
    ],
    [
      '8 aktive solo-stableford-spillere → eligible',
      stableford,
      1,
      Array.from({ length: 8 }, (_, i) => p(`u${i + 1}`)),
      true,
    ],
    [
      '4 aktive spillere → ikke eligible (single-flight)',
      skins,
      1,
      [p('u1'), p('u2'), p('u3'), p('u4')],
      false,
    ],
    [
      '3 aktive spillere → ikke eligible (single-flight)',
      stableford,
      1,
      [p('u1'), p('u2'), p('u3')],
      false,
    ],
    [
      'wolf med 5 spillere → ikke eligible (wolf = alltid én gruppe)',
      wolf,
      1,
      Array.from({ length: 5 }, (_, i) => p(`u${i + 1}`)),
      false,
    ],
    [
      'singles matchplay 2 spillere → ikke eligible (single-flight)',
      singles,
      1,
      [p('u1', 1), p('u2', 2)],
      false,
    ],
    [
      'trukkede teller ikke: 6 totalt, 2 trukkede → 4 aktive → ikke eligible',
      skins,
      1,
      [p('u1'), p('u2'), p('u3'), p('u4'), withdrawn('u5'), withdrawn('u6')],
      false,
    ],
    [
      'trukkede teller ikke: 6 totalt, 1 trukket → 5 aktive → eligible',
      skins,
      1,
      [p('u1'), p('u2'), p('u3'), p('u4'), p('u5'), withdrawn('u6')],
      true,
    ],
    // #2290: i lagformatene er flighten laget — ingen fri inndeling, uansett
    // hvor mange aktive spillere påmeldingen har gitt.
    ['Texas à 4 med 12 aktive → ikke eligible (flight = lag)', 'texas_scramble', 4, many(12), false],
    ['Ambrose à 4 med 8 aktive → ikke eligible', 'ambrose', 4, many(8), false],
    ['Florida à 4 med 8 aktive → ikke eligible', 'florida_scramble', 4, many(8), false],
    ['shamble à 4 med 8 aktive → ikke eligible', 'shamble', 4, many(8), false],
    ['patsome à 2 med 8 aktive → ikke eligible', 'patsome', 2, many(8), false],
    ['best ball à 2 med 8 aktive → ikke eligible (flighten holder hele par)', 'best_ball', 2, many(8), false],
    ['par-stableford (team_size 2) med 8 aktive → ikke eligible', stableford, 2, many(8), false],
    ['singles matchplay med 8 aktive → ikke eligible (formatvakta, ikke antallet)', singles, 1, many(8), false],
  ])('%s', (_, mode, teamSize, players, expected) => {
    expect(eligibleForFlightAssignment(mode, teamSize, players)).toBe(expected);
  });
});

// ─── flightBuckets ────────────────────────────────────────────────────────────

describe('flightBuckets', () => {
  it('returnerer tildelte flighter og unassigned-liste', () => {
    // Kallstedene sender visningsrader med ekstra felt (#2225); de skal komme
    // ut uendret.
    const players = [p('u1', 1), p('u2', 1), p('u3', 2), p('u4', null)].map(
      (r) => ({ ...r, displayName: `Navn ${r.user_id}` }),
    );
    const result = flightBuckets(players);
    expect(result.assigned.get(1)?.map((r) => r.user_id)).toEqual(['u1', 'u2']);
    expect(result.assigned.get(2)?.map((r) => r.user_id)).toEqual(['u3']);
    expect(result.unassigned.map((r) => r.user_id)).toEqual(['u4']);
    expect(result.assigned.get(1)?.map((r) => r.displayName)).toEqual([
      'Navn u1',
      'Navn u2',
    ]);
    expect(result.unassigned[0].displayName).toBe('Navn u4');
  });

  it('trukkede ekskluderes fra alle buckets', () => {
    const players: FlightPlayer[] = [
      p('u1', 1),
      withdrawn('u2', 1),
      p('u3', null),
      withdrawn('u4', null),
    ];
    const result = flightBuckets(players);
    expect(result.assigned.get(1)?.map((r) => r.user_id)).toEqual(['u1']);
    expect(result.unassigned.map((r) => r.user_id)).toEqual(['u3']);
  });

  it('tom roster → tomt resultat', () => {
    const result = flightBuckets([]);
    expect(result.assigned.size).toBe(0);
    expect(result.unassigned).toEqual([]);
  });

  it('alle uassignert → tom assigned-map + alle i unassigned', () => {
    const players = [p('u1'), p('u2'), p('u3')];
    const result = flightBuckets(players);
    expect(result.assigned.size).toBe(0);
    expect(result.unassigned).toHaveLength(3);
  });
});

// ─── resolveFlight ───────────────────────────────────────────────────────────
// #2228: who shows as a card on the hole page. One home for the web's
// holePagePlayers.ts and the native app's roster.ts. Cases moved from the
// native roster.test.ts.

describe('resolveFlight', () => {
  const SOLO: GameMode = 'solo_strokeplay';
  const ids = (players: FlightPlayer[]) => players.map((x) => x.user_id);

  it('≤4 aktive: alle er i samme gruppe, uansett flight-nummer', () => {
    const players = [p('a', 1), p('b', 2), p('c', 2)];
    expect(ids(resolveFlight(SOLO, players, players[0]))).toEqual(['a', 'b', 'c']);
  });

  it('>4 aktive: bare min egen flight', () => {
    const players = [p('a', 1), p('b', 1), p('c', 2), p('d', 2), p('e', 2)];
    expect(ids(resolveFlight(SOLO, players, players[0]))).toEqual(['a', 'b']);
  });

  it('>4 aktive uten egen flight: hele rosteret (arv fra flight-løse spill)', () => {
    const players = [p('a'), p('b', 1), p('c', 1), p('d', 2), p('e', 2)];
    expect(ids(resolveFlight(SOLO, players, players[0]))).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('wolf er én gruppe også med fem spillere', () => {
    const players = [p('a', 1), p('b', 2), p('c', 2), p('d', 2), p('e', 2)];
    expect(resolveFlight('wolf', players, players[0])).toHaveLength(5);
  });

  it('trukkede spillere står aldri på banen — heller ikke som kapasitet', () => {
    // Fem rader, men bare fire aktive: spillet ER én flight, og den trukkede
    // vises ikke.
    const players = [p('a', 1), p('b', 2), p('c', 2), p('d', 2), withdrawn('e', 2)];
    expect(ids(resolveFlight(SOLO, players, players[0]))).toEqual(['a', 'b', 'c', 'd']);
  });
});

// ─── hasStartlista (#2483) ───────────────────────────────────────────────────

describe('hasStartlista', () => {
  const six = Array.from({ length: 6 }, (_, i) => p(`u${i + 1}`));

  it.each<[string, string, GameMode, FlightPlayer[], boolean]>([
    ['scheduled solo round of six', 'scheduled', 'stableford', six, true],
    ['the same round in progress', 'active', 'stableford', six, true],
    ['the same round as a draft', 'draft', 'stableford', six, false],
    ['the same round finished', 'finished', 'stableford', six, false],
    ['four players: one flight, nothing to split', 'scheduled', 'stableford', six.slice(0, 4), false],
    ['wolf: always one group', 'scheduled', 'wolf', six, false],
  ])('%s → %s', (_label, status, mode, players, expected) => {
    expect(hasStartlista(status, mode, 1, players)).toBe(expected);
  });
});
