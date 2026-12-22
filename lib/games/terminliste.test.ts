// Force the host timezone to UTC, as on the Vercel server: every day boundary
// below has to come from the Oslo calendar, not from local getters (#648).
process.env.TZ = 'UTC';

import { describe, it, expect } from 'vitest';
import {
  buildClubRoundEntries,
  buildTerminEntries,
  capacityState,
  filterTermin,
  groupTerminByDate,
  hasOpenRounds,
  isPastTerminDay,
  notPastTerminDayFilter,
  parseTerminFilter,
  terminTimeNote,
  type ClubRoundGame,
  type GameSeats,
  type TerminEntry,
} from './terminliste';
import type {
  DiscoverableClubGame,
  DiscoverableFriendGame,
  DiscoverableOpenGame,
  PendingRequest,
} from './getDiscoverableGames';
import type { GameModeConfig } from '@/lib/scoring/modes/types';

/**
 * Type A — the terminliste's pure rules (#2258): which button a row gets, how
 * rows are sorted and grouped into Oslo days, the filter chips, the capacity
 * line and the note under the clock.
 */

const STABLEFORD: GameModeConfig = { kind: 'stableford', team_size: 1, points_table: 'standard' };

function open(over: Partial<DiscoverableOpenGame> = {}): DiscoverableOpenGame {
  return {
    id: 'o1',
    name: 'Åpen runde',
    short_id: 'open0001',
    scheduled_tee_off_at: '2026-10-03T07:20:00Z',
    course_name: 'Byneset North',
    registration_mode: 'open',
    game_mode: 'stableford',
    mode_config: STABLEFORD,
    hole_segment: 'full',
    hole_from: 1,
    hole_to: 18,
    start_type: 'first_tee',
    ...over,
  };
}

function club(over: Partial<DiscoverableClubGame> = {}): DiscoverableClubGame {
  return {
    id: 'c1',
    name: 'Klubbmesterskapet',
    short_id: 'club0001',
    scheduled_tee_off_at: '2026-10-03T07:20:00Z',
    course_name: 'Byneset North',
    registration_mode: 'invite_only',
    group_name: 'Byneset GK',
    game_mode: 'stableford',
    mode_config: STABLEFORD,
    hole_segment: 'full',
    hole_from: 1,
    hole_to: 18,
    start_type: 'first_tee',
    ...over,
  };
}

function friend(over: Partial<DiscoverableFriendGame> = {}): DiscoverableFriendGame {
  return {
    id: 'f1',
    name: 'Fredagsrunden',
    short_id: 'frnd0001',
    scheduled_tee_off_at: '2026-10-03T07:20:00Z',
    course_name: 'Byneset South',
    registration_mode: 'manual_approval',
    joinMode: 'request',
    game_mode: 'stableford',
    mode_config: STABLEFORD,
    hole_segment: 'full',
    hole_from: 1,
    hole_to: 18,
    start_type: 'first_tee',
    ...over,
  };
}

const NO_SEATS = new Map<string, GameSeats>();

function entry(over: Partial<TerminEntry> = {}): TerminEntry {
  return { ...buildTerminEntries({ openGames: [open()] }, NO_SEATS)[0], ...over };
}

// Thursday 1 Oct 2026, 12:00 Oslo (CEST).
const NOW = new Date('2026-10-01T10:00:00Z');

describe('buildTerminEntries — the round\'s zone (#3099)', () => {
  it('every source carries the zone to the row; a round without one stays without', () => {
    const entries = buildTerminEntries(
      {
        clubGames: [club({ timezone: 'Asia/Dubai' })],
        friendGames: [friend({ timezone: 'Asia/Dubai' })],
        openGames: [open({ timezone: 'Asia/Dubai' }), open({ id: 'o2' })],
      },
      NO_SEATS,
    );
    expect(entries.map((e) => e.timezone)).toEqual(['Asia/Dubai', 'Asia/Dubai', 'Asia/Dubai', undefined]);
  });

  it('the day grouping stays on the Oslo calendar', () => {
    // 20:30Z is 22:30 on the 3rd in Oslo (CEST) and 00:30 on the 4th in Dubai.
    const groups = groupTerminByDate(
      [entry({ scheduled_tee_off_at: '2026-10-03T20:30:00Z', timezone: 'Asia/Dubai' })],
      NOW,
    );
    expect(groups[0]).toMatchObject({ kind: 'day', key: '2026-10-03' });
  });
});

describe('buildTerminEntries — the button rule', () => {
  it('club rounds are always direct, whatever the registration mode (#442)', () => {
    const [e] = buildTerminEntries(
      { clubGames: [club({ registration_mode: 'manual_approval' })] },
      NO_SEATS,
    );
    expect(e).toMatchObject({ source: 'club', cta: 'direct' });
  });

  it("friends' rounds follow joinMode", () => {
    const entries = buildTerminEntries(
      {
        friendGames: [
          friend({ id: 'f1', joinMode: 'direct' }),
          friend({ id: 'f2', joinMode: 'request' }),
        ],
      },
      NO_SEATS,
    );
    expect(entries.map((e) => [e.id, e.source, e.cta])).toEqual([
      ['f1', 'friend', 'direct'],
      ['f2', 'friend', 'request'],
    ]);
  });

  it('open rounds ask for a seat under manual_approval, else sign up directly', () => {
    const entries = buildTerminEntries(
      {
        openGames: [
          open({ id: 'o1', registration_mode: 'open' }),
          open({ id: 'o2', registration_mode: 'manual_approval' }),
        ],
      },
      NO_SEATS,
    );
    expect(entries.map((e) => [e.id, e.source, e.cta])).toEqual([
      ['o1', 'open', 'direct'],
      ['o2', 'open', 'request'],
    ]);
  });

  it('one row per game: club beats friend beats open', () => {
    const entries = buildTerminEntries(
      {
        clubGames: [club({ id: 'g1' })],
        friendGames: [friend({ id: 'g1' }), friend({ id: 'g2' })],
        openGames: [open({ id: 'g1' }), open({ id: 'g2' }), open({ id: 'g3' })],
      },
      NO_SEATS,
    );
    expect(entries.map((e) => [e.id, e.source])).toEqual([
      ['g1', 'club'],
      ['g2', 'friend'],
      ['g3', 'open'],
    ]);
  });

  it('an empty feed gives no rows', () => {
    expect(buildTerminEntries({}, NO_SEATS)).toEqual([]);
  });
});

describe('buildTerminEntries — capacity and full', () => {
  it('a capped round carries its capacity; the rest carry null', () => {
    const seats = new Map<string, GameSeats>([['o1', { kind: 'capped', cap: 12, held: 7 }]]);
    const entries = buildTerminEntries(
      { openGames: [open({ id: 'o1' }), open({ id: 'o2' })] },
      seats,
    );
    expect(entries.map((e) => [e.id, e.capacity, e.full])).toEqual([
      ['o1', { cap: 12, held: 7 }, false],
      ['o2', null, false],
    ]);
  });

  it('a capped round with no free seat is full (held past the cap too)', () => {
    const seats = new Map<string, GameSeats>([
      ['o1', { kind: 'capped', cap: 12, held: 12 }],
      ['o2', { kind: 'capped', cap: 16, held: 18 }],
    ]);
    const entries = buildTerminEntries(
      { openGames: [open({ id: 'o1' }), open({ id: 'o2' })] },
      seats,
    );
    expect(entries.map((e) => e.full)).toEqual([true, true]);
  });

  it('a matchplay round is full only when both sides are, and has no capacity line', () => {
    const seats = new Map<string, GameSeats>([
      ['m1', { kind: 'matchplay', full: true }],
      ['m2', { kind: 'matchplay', full: false }],
    ]);
    const entries = buildTerminEntries(
      { openGames: [open({ id: 'm1' }), open({ id: 'm2' })] },
      seats,
    );
    expect(entries.map((e) => [e.id, e.capacity, e.full])).toEqual([
      ['m1', null, true],
      ['m2', null, false],
    ]);
  });
});

describe('hasOpenRounds — whether the new player\'s Terminlista row stands (#2494)', () => {
  const pending: PendingRequest = {
    id: 'r1',
    game_id: 'g1',
    short_id: 'reqs0001',
    game_name: 'Søknadsrunden',
    team_name: null,
    is_team_captain: false,
    created_at: '2026-10-01T08:00:00Z',
  };

  it.each([
    ['nothing at all', {}, false],
    ['a pending request alone is no open round', { pendingRequests: [pending] }, false],
    ['an open round', { openGames: [open()] }, true],
    ['a club round', { clubGames: [club()] }, true],
    ['a friend\'s round', { friendGames: [friend()] }, true],
    // The list still shows a round whose date has passed, with its button,
    // while the organiser keeps signups open; so does the row.
    ['a round dated before today', { openGames: [open({ scheduled_tee_off_at: '2026-09-01T07:20:00Z' })] }, true],
  ] as const)('%s', (_label, data, expected) => {
    expect(hasOpenRounds(data, NO_SEATS)).toBe(expected);
  });

  it('a full round is no round you can sign up for; the list shows it as «Fullt», without a button', () => {
    const full = new Map<string, GameSeats>([['o1', { kind: 'capped', cap: 8, held: 8 }]]);
    expect(hasOpenRounds({ openGames: [open()] }, full)).toBe(false);
    expect(hasOpenRounds({ openGames: [open(), open({ id: 'o2', short_id: 'open0002' })] }, full)).toBe(true);
  });
});

describe('groupTerminByDate', () => {
  it('no rows → no groups', () => {
    expect(groupTerminByDate([], NOW)).toEqual([]);
  });

  it('groups by Oslo day: 23:30 UTC lands on the next Oslo day', () => {
    const groups = groupTerminByDate(
      [
        entry({ id: 'a', scheduled_tee_off_at: '2026-10-02T21:30:00Z' }), // Fri 23:30 Oslo
        entry({ id: 'b', scheduled_tee_off_at: '2026-10-02T23:30:00Z' }), // Sat 01:30 Oslo
      ],
      NOW,
    );
    expect(groups.map((g) => [g.key, g.entries.map((e) => e.id)])).toEqual([
      ['2026-10-02', ['a']],
      ['2026-10-03', ['b']],
    ]);
  });

  it('sorts on tee-off, then name', () => {
    const groups = groupTerminByDate(
      [
        entry({ id: 'late', name: 'A', scheduled_tee_off_at: '2026-10-03T11:00:00Z' }),
        entry({ id: 'b', name: 'Bravo', scheduled_tee_off_at: '2026-10-03T07:20:00Z' }),
        entry({ id: 'a', name: 'Alfa', scheduled_tee_off_at: '2026-10-03T07:20:00Z' }),
      ],
      NOW,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].entries.map((e) => e.id)).toEqual(['a', 'b', 'late']);
  });

  it('labels today, tomorrow and every later day; a passed day has no label and comes first', () => {
    const groups = groupTerminByDate(
      [
        entry({ id: 'd11', scheduled_tee_off_at: '2026-10-12T15:30:00Z' }),
        entry({ id: 'd2', scheduled_tee_off_at: '2026-10-03T07:20:00Z' }),
        entry({ id: 'd1', scheduled_tee_off_at: '2026-10-02T07:20:00Z' }),
        entry({ id: 'd0', scheduled_tee_off_at: '2026-10-01T16:00:00Z' }),
        entry({ id: 'past', scheduled_tee_off_at: '2026-09-29T07:20:00Z' }),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.key, g.kind === 'day' ? g.label : 'undated'])).toEqual([
      ['2026-09-29', null],
      ['2026-10-01', { kind: 'today' }],
      ['2026-10-02', { kind: 'tomorrow' }],
      ['2026-10-03', { kind: 'days', days: 2 }],
      ['2026-10-12', { kind: 'days', days: 11 }],
    ]);
  });

  it('rounds without a time (or with an unreadable one) come last in their own group', () => {
    const groups = groupTerminByDate(
      [
        entry({ id: 'none', name: 'B', scheduled_tee_off_at: null }),
        entry({ id: 'bad', name: 'A', scheduled_tee_off_at: 'not a date' }),
        entry({ id: 'dated', scheduled_tee_off_at: '2026-10-03T07:20:00Z' }),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.kind, g.entries.map((e) => e.id)])).toEqual([
      ['day', ['dated']],
      ['undated', ['bad', 'none']],
    ]);
  });

  it('a day group keeps a tee-off of that day to format the heading from', () => {
    const [g] = groupTerminByDate(
      [entry({ scheduled_tee_off_at: '2026-10-03T07:20:00Z' })],
      NOW,
    );
    expect(g.kind === 'day' && g.teeOff).toBe('2026-10-03T07:20:00Z');
  });
});

describe('parseTerminFilter', () => {
  it.each([
    ['helg', 'helg'],
    ['klubb', 'klubb'],
    ['alle', 'alle'],
    ['tull', 'alle'],
    ['', 'alle'],
    [undefined, 'alle'],
    [null, 'alle'],
  ] as const)('%j → %s', (raw, expected) => {
    expect(parseTerminFilter(raw)).toBe(expected);
  });
});

describe('filterTermin', () => {
  const rows = [
    entry({ id: 'fri', source: 'open', scheduled_tee_off_at: '2026-10-02T10:00:00Z' }),
    entry({ id: 'sat', source: 'open', scheduled_tee_off_at: '2026-10-03T10:00:00Z' }),
    entry({ id: 'sun-club', source: 'club', scheduled_tee_off_at: '2026-10-04T10:00:00Z' }),
    entry({ id: 'next-club', source: 'club', scheduled_tee_off_at: '2026-10-10T10:00:00Z' }),
    entry({ id: 'undated-club', source: 'club', scheduled_tee_off_at: null }),
  ];

  it('«Alle» keeps everything', () => {
    expect(filterTermin(rows, 'alle', NOW)).toEqual(rows);
  });

  it('«Denne helga» keeps the coming Saturday and Sunday in Oslo', () => {
    expect(filterTermin(rows, 'helg', NOW).map((e) => e.id)).toEqual(['sat', 'sun-club']);
  });

  it('«Denne helga» on a Sunday keeps only today', () => {
    const sunday = new Date('2026-10-04T08:00:00Z');
    expect(filterTermin(rows, 'helg', sunday).map((e) => e.id)).toEqual(['sun-club']);
  });

  it('«Klubben min» keeps the club rounds, dated or not', () => {
    expect(filterTermin(rows, 'klubb', NOW).map((e) => e.id)).toEqual([
      'sun-club',
      'next-club',
      'undated-club',
    ]);
  });
});

describe('capacityState', () => {
  it('7 of 12 taken → 5 free, 58 % filled, normal', () => {
    const s = capacityState({ cap: 12, held: 7 });
    expect(s.free).toBe(5);
    expect(s.fillRatio).toBeCloseTo(0.58, 2);
    expect(s.tone).toBe('normal');
  });

  it('10 of 12 → 2 free, low', () => {
    expect(capacityState({ cap: 12, held: 10 })).toMatchObject({ free: 2, tone: 'low' });
  });

  it('11 of 12 → 1 free, low', () => {
    expect(capacityState({ cap: 12, held: 11 })).toMatchObject({ free: 1, tone: 'low' });
  });

  it('12 of 12 → 0 free, full, bar at 100 %', () => {
    expect(capacityState({ cap: 12, held: 12 })).toEqual({ free: 0, fillRatio: 1, tone: 'full' });
  });

  it('held past the cap is clamped: 0 free, bar at 100 %', () => {
    expect(capacityState({ cap: 16, held: 18 })).toEqual({ free: 0, fillRatio: 1, tone: 'full' });
  });

  it('no one yet → all free, empty bar', () => {
    expect(capacityState({ cap: 40, held: 0 })).toEqual({ free: 40, fillRatio: 0, tone: 'normal' });
  });

  it('a cap of 0 is full', () => {
    expect(capacityState({ cap: 0, held: 0 })).toEqual({ free: 0, fillRatio: 1, tone: 'full' });
  });
});

describe('terminTimeNote', () => {
  const T = '2026-10-03T07:20:00Z';

  it('nine holes → «9 hull», with or without a time and whatever the start', () => {
    expect(terminTimeNote({ hole_from: 1, hole_to: 9, start_type: 'shotgun', scheduled_tee_off_at: T })).toBe('nine_holes');
    expect(terminTimeNote({ hole_from: 10, hole_to: 18, start_type: 'first_tee', scheduled_tee_off_at: T })).toBe('nine_holes');
    expect(terminTimeNote({ hole_from: 1, hole_to: 9, start_type: 'first_tee', scheduled_tee_off_at: null })).toBe('nine_holes');
  });

  it('eighteen holes with a time → the start type', () => {
    expect(terminTimeNote({ hole_from: 1, hole_to: 18, start_type: 'shotgun', scheduled_tee_off_at: T })).toBe('shotgun');
    expect(terminTimeNote({ hole_from: 1, hole_to: 18, start_type: 'first_tee', scheduled_tee_off_at: T })).toBe('first_tee');
  });

  it('no time (or an unreadable one) → nothing', () => {
    expect(terminTimeNote({ hole_from: 1, hole_to: 18, start_type: 'shotgun', scheduled_tee_off_at: null })).toBeNull();
    expect(terminTimeNote({ hole_from: 1, hole_to: 18, start_type: 'first_tee', scheduled_tee_off_at: 'nope' })).toBeNull();
  });
});

// #2838: the native app passes the phone's calendar, because Hermes has no
// Europe/Oslo zone. The default stays Oslo for the web.
describe('groupTerminByDate / filterTermin — injected date parts (#2838)', () => {
  const utcParts = (date: Date) => ({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate(),
  });

  it('groups on the injected calendar: 23:30 UTC stays on its own day', () => {
    const groups = groupTerminByDate(
      [
        entry({ id: 'a', scheduled_tee_off_at: '2026-10-02T21:30:00Z' }),
        entry({ id: 'b', scheduled_tee_off_at: '2026-10-02T23:30:00Z' }),
      ],
      NOW,
      utcParts,
    );
    expect(groups.map((g) => [g.key, g.entries.map((e) => e.id)])).toEqual([
      ['2026-10-02', ['a', 'b']],
    ]);
  });

  it('labels the days from the injected calendar', () => {
    const groups = groupTerminByDate(
      [entry({ id: 'd2', scheduled_tee_off_at: '2026-10-03T07:20:00Z' })],
      NOW,
      utcParts,
    );
    expect(groups[0]).toMatchObject({ kind: 'day', label: { kind: 'days', days: 2 } });
  });

  it('«Denne helga» reads the weekend on the injected calendar', () => {
    const rows = [
      entry({ id: 'sat', scheduled_tee_off_at: '2026-10-03T10:00:00Z' }),
      entry({ id: 'sun', scheduled_tee_off_at: '2026-10-04T10:00:00Z' }),
    ];
    expect(filterTermin(rows, 'helg', NOW, utcParts).map((e) => e.id)).toEqual(['sat', 'sun']);
  });
});

describe('buildClubRoundEntries — the club page\'s rounds (#2326)', () => {
  const ME = 'user-me';

  function round(over: Partial<ClubRoundGame> = {}): ClubRoundGame {
    return {
      id: 'r1',
      name: 'Onsdagsgolfen',
      short_id: 'rnd00001',
      scheduled_tee_off_at: '2026-10-08T15:30:00Z',
      course_name: 'Byneset North',
      game_mode: 'stableford',
      mode_config: STABLEFORD,
      hole_segment: 'full',
      hole_from: 1,
      hole_to: 18,
      start_type: 'first_tee',
      created_by: 'someone-else',
      signups_closed_at: null,
      ...over,
    };
  }

  const build = (games: ClubRoundGame[], joined: string[] = [], seats = NO_SEATS) =>
    buildClubRoundEntries(games, { joinedIds: new Set(joined), userId: ME, seats, now: NOW });

  it('is empty without rounds', () => {
    expect(build([])).toEqual([]);
  });

  it('marks a round you are on «joined», one you set up «organizer», others none', () => {
    const rows = build(
      [
        round({ id: 'a', name: 'A', scheduled_tee_off_at: '2026-10-05T10:00:00Z' }),
        round({ id: 'b', name: 'B', scheduled_tee_off_at: '2026-10-06T10:00:00Z', created_by: ME }),
        round({ id: 'c', name: 'C', scheduled_tee_off_at: '2026-10-07T10:00:00Z' }),
      ],
      ['a'],
    );
    expect(rows.map((r) => [r.id, r.mine])).toEqual([
      ['a', 'joined'],
      ['b', 'organizer'],
      ['c', null],
    ]);
  });

  it('«joined» wins over «organizer» when you set up the round and play it', () => {
    const [row] = build([round({ created_by: ME })], ['r1']);
    expect(row.mine).toBe('joined');
  });

  it('a round without an organiser is nobody\'s', () => {
    const [row] = build([round({ created_by: null })]);
    expect(row.mine).toBeNull();
  });

  it('is a club row with a direct button', () => {
    const [row] = build([round()]);
    expect(row.source).toBe('club');
    expect(row.cta).toBe('direct');
  });

  it('sorts on tee-off, then name, with undated rounds last by name', () => {
    const rows = build([
      round({ id: 'u2', name: 'Zulu', scheduled_tee_off_at: null }),
      round({ id: 'late', name: 'Sen', scheduled_tee_off_at: '2026-10-09T10:00:00Z' }),
      round({ id: 'tieB', name: 'Bravo', scheduled_tee_off_at: '2026-10-04T07:00:00Z' }),
      round({ id: 'u1', name: 'Alfa', scheduled_tee_off_at: null }),
      round({ id: 'tieA', name: 'Alfa', scheduled_tee_off_at: '2026-10-04T07:00:00Z' }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['tieA', 'tieB', 'late', 'u1', 'u2']);
  });

  it('reads an unreadable tee-off as undated', () => {
    const rows = build([
      round({ id: 'bad', name: 'A', scheduled_tee_off_at: 'not-a-date' }),
      round({ id: 'ok', name: 'B' }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['ok', 'bad']);
  });

  it('keeps a round earlier today and drops one before today\'s Oslo date', () => {
    const rows = build([
      // 06:00 Oslo today (NOW is 12:00 Oslo on 1 Oct): already teed off, still today.
      round({ id: 'today', scheduled_tee_off_at: '2026-10-01T04:00:00Z' }),
      // 23:59 Oslo yesterday.
      round({ id: 'yesterday', scheduled_tee_off_at: '2026-09-30T21:59:00Z' }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['today']);
  });

  it('reads the day on the Oslo calendar, not UTC', () => {
    // 22:30Z on 30 Sep is 00:30 on 1 Oct in Oslo: today, so it stays.
    const rows = build([round({ id: 'oslo', scheduled_tee_off_at: '2026-09-30T22:30:00Z' })]);
    expect(rows.map((r) => r.id)).toEqual(['oslo']);
  });

  it('drops a closed round that is not yours, keeps a closed one you are in or set up', () => {
    const closed = '2026-09-29T10:00:00Z';
    const rows = build(
      [
        round({ id: 'other', name: 'A', signups_closed_at: closed }),
        round({ id: 'joined', name: 'B', signups_closed_at: closed }),
        round({ id: 'mine', name: 'C', signups_closed_at: closed, created_by: ME }),
      ],
      ['joined'],
    );
    expect(rows.map((r) => r.id)).toEqual(['joined', 'mine']);
  });

  it('carries the seats like the terminliste', () => {
    const seats = new Map<string, GameSeats>([['r1', { kind: 'capped', cap: 12, held: 12 }]]);
    const [row] = build([round()], [], seats);
    expect(row.capacity).toEqual({ cap: 12, held: 12 });
    expect(row.full).toBe(true);
  });
});

describe('isPastTerminDay / notPastTerminDayFilter (#3030)', () => {
  // 15 July 2026, 12:00 Oslo (summer, UTC+2).
  const now = new Date('2026-07-15T10:00:00Z');

  it.each([
    ['yesterday', '2026-07-14T09:00:00Z', true],
    ['the evening before, 23:59 Oslo', '2026-07-14T21:59:00Z', true],
    ['today, 00:00 Oslo', '2026-07-14T22:00:00Z', false],
    ['today, earlier than now', '2026-07-15T05:00:00Z', false],
    ['today, 23:59 Oslo', '2026-07-15T21:59:00Z', false],
    ['tomorrow', '2026-07-16T09:00:00Z', false],
    ['no tee-off', null, false],
    ['an unreadable tee-off', 'not-a-date', false],
  ] as const)('%s', (_label, teeOff, expected) => {
    expect(isPastTerminDay(teeOff, now)).toBe(expected);
  });

  it('the SQL filter keeps a round without a tee-off and any tee-off from the start of today (Oslo)', () => {
    expect(notPastTerminDayFilter(now)).toBe(
      'scheduled_tee_off_at.is.null,scheduled_tee_off_at.gte.2026-07-14T22:00:00.000Z',
    );
  });

  it('the SQL filter and the predicate agree on the instant the day starts', () => {
    const start = notPastTerminDayFilter(now).split('.gte.')[1];
    expect(isPastTerminDay(start, now)).toBe(false);
    expect(isPastTerminDay(new Date(new Date(start).getTime() - 1).toISOString(), now)).toBe(true);
  });
});
