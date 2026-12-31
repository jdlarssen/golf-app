import { describe, it, expect } from 'vitest';
import {
  deliveryCounts,
  deskGroups,
  endGameReadiness,
  findScoreGaps,
  flightProgress,
  gapLocation,
  missingScoreTargets,
  pultInitialTab,
  elapsedParts,
  type DeskPlayer,
  type DeliveryCounts,
} from './organizerDesk';
import { splitFinishRoster, stampsFromRow } from './finishGate';
import type { GameMode } from '@/lib/scoring';
import type { StartType } from './startType';
import { FULL_ROUND, rangeForSegment, type HoleRange } from '@/lib/scoring/holeSegment';

const FRONT9 = rangeForSegment('front9');
const BACK9 = rangeForSegment('back9');

/**
 * #2268: the organiser's desk (arrangørpulten) reads its counts, gaps and
 * progress from this module, and #2269 reuses the counts. Type A: the rules,
 * not the rendering.
 */

const SUBMITTED = '2026-09-01T09:00:00.000Z';
const APPROVED = '2026-09-01T09:30:00.000Z';
const WITHDRAWN = '2026-09-01T10:00:00.000Z';

type Row = DeskPlayer & { approved_at: string | null };

const player = (user_id: string, over: Partial<Row> = {}): Row => ({
  user_id,
  team_number: null,
  flight_number: null,
  submitted_at: null,
  approved_at: null,
  withdrawn_at: null,
  ...over,
});

/** Score rows for `user_id` on the given hole numbers (strokes already filtered). */
const holes = (user_id: string, ...nums: number[]) =>
  nums.map((hole_number) => ({ user_id, hole_number }));

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** The same rows, entered one minute apart in this order. */
const inOrder = (user_id: string, ...nums: number[]) =>
  nums.map((hole_number, i) => ({
    user_id,
    hole_number,
    client_updated_at: new Date(Date.UTC(2026, 8, 1, 9, i)).toISOString(),
  }));

/** The game a roster is in, for what its flights are. */
const gameOf = (mode: GameMode = 'stableford') => ({ game_mode: mode, mode_config: null, tournament_id: null });

describe('deliveryCounts', () => {
  const roster = [
    player('a', { submitted_at: SUBMITTED, approved_at: APPROVED }),
    player('b', { submitted_at: SUBMITTED }),
    player('c'),
    player('d', { withdrawn_at: WITHDRAWN }),
    player('e', { submitted_at: SUBMITTED, withdrawn_at: WITHDRAWN }),
  ];

  it.each([
    ['uten peer: ventende teller ikke', false, { total: 3, submitted: 2, notSubmitted: 1, pendingApproval: 0 }],
    ['med peer: levert uten godkjenning venter', true, { total: 3, submitted: 2, notSubmitted: 1, pendingApproval: 1 }],
  ] as const)('%s, trukne er ute', (_label, peer, expected) => {
    expect(deliveryCounts(roster, peer)).toEqual(expected);
  });

  // Contract test (#2269 reads these counts): they are the finish gate's own
  // lists, so a rewrite of deliveryCounts cannot drift from what endGame blocks on.
  it.each([false, true])('kontrakt: samme tall som sperrens lister (peer=%s)', (peer) => {
    const lists = splitFinishRoster(roster, stampsFromRow, peer);
    const counts = deliveryCounts(roster, peer);
    expect(counts.total).toBe(lists.active.length);
    expect(counts.notSubmitted).toBe(lists.missing.length);
    expect(counts.pendingApproval).toBe(lists.unapproved.length);
    expect(counts.submitted).toBe(lists.active.length - lists.missing.length);
  });

  it('tomt roster gir bare nuller', () => {
    expect(deliveryCounts([], true)).toEqual({
      total: 0,
      submitted: 0,
      notSubmitted: 0,
      pendingApproval: 0,
    });
  });
});

describe('endGameReadiness', () => {
  const c = (total: number, notSubmitted: number, pendingApproval: number): DeliveryCounts => ({
    total,
    submitted: total - notSubmitted,
    notSubmitted,
    pendingApproval,
  });

  it.each([
    ['alle trukket', c(0, 0, 0), 'no_active'],
    ['alle levert og godkjent', c(12, 0, 0), 'ready'],
    ['bare manglende levering', c(12, 3, 0), 'only_missing'],
    ['ventende godkjenning', c(12, 0, 2), 'blocked'],
    ['både manglende og ventende', c(12, 3, 2), 'blocked'],
  ] as const)('%s → %s', (_label, counts, expected) => {
    expect(endGameReadiness(counts)).toBe(expected);
  });
});

describe('findScoreGaps', () => {
  type Case = {
    name: string;
    mode?: GameMode;
    segment?: HoleRange;
    startType?: StartType;
    players: Row[];
    scores: { user_id: string; hole_number: number }[];
    expected: { userIds: string[]; holes: number[]; lastHole: number }[];
  };

  const cases: Case[] = [
    {
      name: 'hull midt i runden',
      players: [player('tore', { flight_number: 2 })],
      scores: holes('tore', ...range(1, 9), 11, 12),
      expected: [{ userIds: ['tore'], holes: [10], lastHole: 12 }],
    },
    {
      name: 'flere hull i samme rad',
      players: [player('tore')],
      scores: holes('tore', 1, 2, 5),
      expected: [{ userIds: ['tore'], holes: [3, 4], lastHole: 5 }],
    },
    {
      name: 'ingen rad etter siste førte hull',
      players: [player('kari')],
      scores: holes('kari', ...range(1, 7)),
      expected: [],
    },
    {
      name: 'ingen rader i det hele tatt',
      players: [player('kari')],
      scores: [],
      expected: [],
    },
    {
      name: 'back9: ekte hullnummer',
      mode: 'singles_matchplay',
      segment: BACK9,
      players: [player('ola', { team_number: 1, flight_number: 1 })],
      scores: holes('ola', 11, 12),
      expected: [{ userIds: ['ola'], holes: [10], lastHole: 12 }],
    },
    {
      name: 'back9: rader utenfor segmentet ignoreres',
      mode: 'singles_matchplay',
      segment: BACK9,
      players: [player('ola', { team_number: 1, flight_number: 1 })],
      scores: holes('ola', 3, 10, 12),
      expected: [{ userIds: ['ola'], holes: [11], lastHole: 12 }],
    },
    {
      name: 'trukket og levert hoppes over',
      players: [
        player('wd', { withdrawn_at: WITHDRAWN }),
        player('done', { submitted_at: SUBMITTED }),
        player('play'),
      ],
      scores: [...holes('wd', 1, 3), ...holes('done', 1, 3), ...holes('play', 1, 3)],
      expected: [{ userIds: ['play'], holes: [2], lastHole: 3 }],
    },
    {
      name: 'lagsammenslåing: felles kort gir én rad',
      mode: 'texas_scramble',
      players: [
        player('kari', { team_number: 1, flight_number: 1 }),
        player('ola', { team_number: 1, flight_number: 1 }),
      ],
      // The captain (lex-min, «kari») owns the team's rows.
      scores: holes('kari', 1, 2, 4),
      expected: [{ userIds: ['kari', 'ola'], holes: [3], lastHole: 4 }],
    },
    {
      name: 'lag med ulike hull gir to rader',
      mode: 'best_ball',
      players: [
        player('kari', { team_number: 1, flight_number: 1 }),
        player('ola', { team_number: 1, flight_number: 1 }),
      ],
      scores: [...holes('kari', 1, 3), ...holes('ola', 1, 2, 4)],
      expected: [
        { userIds: ['kari'], holes: [2], lastHole: 3 },
        { userIds: ['ola'], holes: [3], lastHole: 4 },
      ],
    },
    {
      name: 'kapteinsbytte: radene til den trukne kapteinen foldes inn',
      mode: 'texas_scramble',
      players: [
        player('a', { team_number: 1, flight_number: 1, withdrawn_at: WITHDRAWN }),
        player('b', { team_number: 1, flight_number: 1 }),
      ],
      // «a» entered 1-5, then left; «b» owns the team's rows from then on.
      scores: [...holes('a', 1, 2, 3, 4, 5), ...holes('b', 6, 8)],
      expected: [{ userIds: ['b'], holes: [7], lastHole: 8 }],
    },
    {
      name: 'shotgun: flighter på ulike starthull gir ingen rader',
      startType: 'shotgun',
      players: [
        player('f1', { flight_number: 1 }),
        player('f2', { flight_number: 2 }),
      ],
      scores: [...holes('f1', 10, 11, 12), ...holes('f2', 15, 16, 17, 18, 1)],
      expected: [],
    },
    {
      name: '#3174: fra hull 10, på hull 15: ingen hull er hoppet over',
      players: [player('kari', { flight_number: 1 })],
      scores: holes('kari', ...range(10, 15)),
      expected: [],
    },
    {
      name: '#3174: fra hull 10, på hull 2: hull 3–9 er ikke spilt ennå',
      players: [player('kari', { flight_number: 1 })],
      scores: inOrder('kari', ...range(10, 18), 1, 2),
      expected: [],
    },
    {
      name: '#3174: fra hull 10, hoppet over 12 og 1',
      players: [player('kari', { flight_number: 1 })],
      scores: inOrder('kari', 10, 11, ...range(13, 18), 2, 3),
      expected: [{ userIds: ['kari'], holes: [1, 12], lastHole: 3 }],
    },
    {
      name: '#3174: fra hull 1, kom til på hull 10: hull 1–9 mangler fortsatt',
      players: [player('kari', { flight_number: 1 }), player('gjest', { flight_number: 1 })],
      scores: [...holes('kari', ...range(1, 12)), ...holes('gjest', 10, 11, 12)],
      expected: [{ userIds: ['gjest'], holes: range(1, 9), lastHole: 12 }],
    },
    {
      name: '#3174: fra hull 1, hoppet over hull 9',
      players: [player('kari', { flight_number: 1 })],
      scores: inOrder('kari', ...range(1, 8), ...range(10, 18)),
      expected: [{ userIds: ['kari'], holes: [9], lastHole: 18 }],
    },
    {
      name: '#3174: uten flighter kan flere enn fire være flere grupper: hullrekkefølgen gjelder',
      players: ['a', 'b', 'c', 'd', 'e'].map((id) => player(id)),
      scores: holes('a', 10, 11),
      expected: [{ userIds: ['a'], holes: range(1, 9), lastHole: 11 }],
    },
    {
      name: '#3174: matchplay med en side i hver flight: den som kom til på hull 10, startet ikke der',
      mode: 'singles_matchplay',
      players: [
        player('kari', { team_number: 1, flight_number: 1 }),
        player('ola', { team_number: 2, flight_number: 2 }),
      ],
      scores: [...holes('kari', ...range(1, 12)), ...holes('ola', 10, 11, 12)],
      expected: [{ userIds: ['ola'], holes: range(1, 9), lastHole: 12 }],
    },
    {
      name: '#3174: fem i Wolf er én gruppe',
      mode: 'wolf',
      players: ['a', 'b', 'c', 'd', 'e'].map((id, i) => player(id, { team_number: i + 1, flight_number: i + 1 })),
      scores: [...holes('a', ...range(1, 12)), ...holes('e', 10, 11, 12)],
      expected: [{ userIds: ['e'], holes: range(1, 9), lastHole: 12 }],
    },
    {
      name: '#3174: to flighter er to grupper, også når bare fire spiller igjen',
      players: [
        player('a', { flight_number: 1 }),
        player('b', { flight_number: 1 }),
        player('c', { flight_number: 2 }),
        player('d', { flight_number: 2 }),
      ],
      scores: [...inOrder('c', ...range(10, 14)), ...holes('a', 1, 2, 3)],
      expected: [],
    },
    {
      name: '#3174: best ball med fire, der flighten bare er laget: én gruppe',
      mode: 'best_ball',
      players: ['a', 'b', 'c', 'd'].map((id, i) =>
        player(id, { team_number: i < 2 ? 1 : 2, flight_number: i < 2 ? 1 : 2 }),
      ),
      scores: [...holes('a', ...range(1, 12)), ...holes('c', 10, 11, 12), ...holes('d', 10, 11, 12)],
      expected: [{ userIds: ['c', 'd'], holes: range(1, 9), lastHole: 12 }],
    },
    {
      name: '#3174: best ball med to lag i hver flight: to grupper',
      mode: 'best_ball',
      players: [
        player('a', { team_number: 1, flight_number: 1 }),
        player('b', { team_number: 2, flight_number: 1 }),
        player('c', { team_number: 3, flight_number: 2 }),
        player('d', { team_number: 4, flight_number: 2 }),
      ],
      scores: [...holes('a', 1, 2, 3), ...inOrder('c', 10, 11, 12)],
      expected: [],
    },
    {
      name: '#3174: den som har trukket seg, viser fortsatt hvor gruppa startet',
      players: [player('a', { withdrawn_at: WITHDRAWN }), player('b')],
      scores: [...holes('a', ...range(1, 12)), ...holes('b', 10, 11, 12)],
      expected: [{ userIds: ['b'], holes: range(1, 9), lastHole: 12 }],
    },
    {
      name: '#3174: trukket spiller i samme flight, i et stort spill',
      players: [
        player('a', { flight_number: 1, withdrawn_at: WITHDRAWN }),
        player('b', { flight_number: 1 }),
        ...['c', 'd', 'e', 'f'].map((id) => player(id, { flight_number: 2 })),
      ],
      scores: [...holes('a', ...range(1, 12)), ...holes('b', 10, 11, 12), ...inOrder('c', 10, 11)],
      expected: [{ userIds: ['b'], holes: range(1, 9), lastHole: 12 }],
    },
    {
      name: '#3174: tre lag som startet på hull 10',
      mode: 'texas_scramble',
      players: range(1, 6).map((n) =>
        player(`p${n}`, { team_number: Math.ceil(n / 2), flight_number: Math.ceil(n / 2) }),
      ),
      scores: [...holes('p1', 10, 11), ...holes('p3', 10), ...holes('p5', 1)],
      expected: [],
    },
    {
      name: 'rosterrekkefølge',
      players: [player('z'), player('a')],
      scores: [...holes('z', 1, 3), ...holes('a', 1, 4)],
      expected: [
        { userIds: ['z'], holes: [2], lastHole: 3 },
        { userIds: ['a'], holes: [2, 3], lastHole: 4 },
      ],
    },
  ];

  it.each(cases)('$name', (c) => {
    expect(
      findScoreGaps({
        ...deskGroups(gameOf(c.mode), c.players),
        scores: c.scores,
        mode: c.mode ?? 'stableford',
        holeRange: c.segment ?? FULL_ROUND,
        startType: c.startType ?? 'first_tee',
      }),
    ).toEqual(c.expected);
  });
});

describe('flightProgress', () => {
  type Case = {
    name: string;
    mode?: GameMode;
    segment?: HoleRange;
    startType?: StartType;
    players: Row[];
    scores: { user_id: string; hole_number: number }[];
    expected: Array<Partial<ReturnType<typeof flightProgress>[number]>>;
  };

  const cases: Case[] = [
    {
      name: 'singles matchplay, begge sider i flight 1 → én flight-gruppe',
      mode: 'singles_matchplay',
      segment: FRONT9,
      players: [
        player('a', { team_number: 1, flight_number: 1 }),
        player('b', { team_number: 2, flight_number: 1 }),
      ],
      scores: [...holes('a', ...range(1, 9)), ...holes('b', ...range(1, 9))],
      expected: [
        { label: { kind: 'flight', n: 1 }, maxHole: 9, position: 9, played: 9, holeCount: 9, userIds: ['a', 'b'] },
      ],
    },
    {
      name: 'singles matchplay, flight = side (veiviser-oppsett) → sider',
      mode: 'singles_matchplay',
      players: [
        player('a', { team_number: 1, flight_number: 1 }),
        player('b', { team_number: 2, flight_number: 2 }),
      ],
      scores: [...holes('a', 1, 2, 3), ...holes('b', 1, 2)],
      expected: [
        { label: { kind: 'side', n: 1 }, maxHole: 3, position: 3, holeCount: 18 },
        { label: { kind: 'side', n: 2 }, maxHole: 2, position: 2, holeCount: 18 },
      ],
    },
    {
      name: 'ingen flighter → «Alle spillere»',
      mode: 'solo_strokeplay',
      players: [player('a'), player('b')],
      scores: [...holes('a', 1, 2), ...holes('b', 1)],
      expected: [{ label: { kind: 'all' }, maxHole: 2, position: 2, userIds: ['a', 'b'] }],
    },
    {
      name: 'noen uten flight → «Uten flight» sist',
      players: [
        player('x'),
        player('b', { flight_number: 2 }),
        player('a', { flight_number: 1 }),
      ],
      scores: holes('a', 1),
      expected: [
        { label: { kind: 'flight', n: 1 }, maxHole: 1, position: 1 },
        { label: { kind: 'flight', n: 2 }, maxHole: null, position: 0 },
        { label: { kind: 'none' }, userIds: ['x'] },
      ],
    },
    {
      name: 'back9: hull 12 er posisjon 3 av 9',
      mode: 'singles_matchplay',
      segment: BACK9,
      players: [
        player('a', { team_number: 1, flight_number: 1 }),
        player('b', { team_number: 2, flight_number: 1 }),
      ],
      scores: [...holes('a', 10, 11, 12), ...holes('b', 10, 11)],
      expected: [{ maxHole: 12, position: 3, played: 3, holeCount: 9 }],
    },
    {
      name: 'felles kort: laget når 18',
      mode: 'texas_scramble',
      players: [
        player('kari', { team_number: 1, flight_number: 1 }),
        player('ola', { team_number: 1, flight_number: 1 }),
      ],
      scores: holes('kari', ...range(1, 18)),
      expected: [{ maxHole: 18, position: 18, holeCount: 18 }],
    },
    {
      name: '#3174: fra hull 10: 10–15 er seks hull, og gruppa er på 15',
      players: [player('a', { flight_number: 1 })],
      scores: holes('a', ...range(10, 15)),
      expected: [{ maxHole: 15, played: 6, position: 6, holeCount: 18 }],
    },
    {
      name: '#3174: fra hull 10, på hull 2: elleve hull',
      players: [player('a', { flight_number: 1 })],
      scores: inOrder('a', ...range(10, 18), 1, 2),
      expected: [{ maxHole: 2, played: 11, position: 11 }],
    },
    {
      name: '#3174: matchplay med en side i hver flight: begge er på hull 12 av 18',
      mode: 'singles_matchplay',
      players: [
        player('kari', { team_number: 1, flight_number: 1 }),
        player('ola', { team_number: 2, flight_number: 2 }),
      ],
      scores: [...holes('kari', ...range(1, 12)), ...holes('ola', 10, 11, 12)],
      expected: [
        { maxHole: 12, position: 12 },
        { maxHole: 12, position: 12 },
      ],
    },
    {
      name: 'shotgun: 15–18 og 1 er fem førte hull, ikke 18 av 18',
      startType: 'shotgun',
      players: [player('a', { flight_number: 1 })],
      scores: holes('a', 15, 16, 17, 18, 1),
      expected: [{ maxHole: null, played: 5, position: 5, holeCount: 18, startType: 'shotgun' }],
    },
    {
      name: 'shotgun: 7–12 er seks førte hull',
      startType: 'shotgun',
      players: [player('a', { flight_number: 3 })],
      scores: holes('a', ...range(7, 12)),
      expected: [{ maxHole: null, played: 6, position: 6 }],
    },
    {
      name: 'alle aktive har levert, trukket teller ikke',
      players: [
        player('a', { flight_number: 1, submitted_at: SUBMITTED }),
        player('wd', { flight_number: 1, withdrawn_at: WITHDRAWN }),
      ],
      scores: holes('a', ...range(1, 18)),
      expected: [{ allSubmitted: true, userIds: ['a'] }],
    },
    {
      name: 'én har ikke levert',
      players: [
        player('a', { flight_number: 1, submitted_at: SUBMITTED }),
        player('b', { flight_number: 1 }),
      ],
      scores: holes('a', 1),
      expected: [{ allSubmitted: false, startType: 'first_tee' }],
    },
    {
      name: 'alle trukket → ingen grupper',
      players: [player('wd', { withdrawn_at: WITHDRAWN })],
      scores: [],
      expected: [],
    },
  ];

  it.each(cases)('$name', (c) => {
    const result = flightProgress({
      ...deskGroups(gameOf(c.mode), c.players),
      scores: c.scores,
      mode: c.mode ?? 'stableford',
      holeRange: c.segment ?? FULL_ROUND,
      startType: c.startType ?? 'first_tee',
    });
    expect(result).toHaveLength(c.expected.length);
    c.expected.forEach((expected, i) => {
      expect(result[i]).toMatchObject(expected);
    });
  });
});

describe('gapLocation', () => {
  type Case = {
    name: string;
    mode?: GameMode;
    segment?: HoleRange;
    players: Row[];
    scores: { user_id: string; hole_number: number }[];
    expected: ReturnType<typeof gapLocation>;
  };

  const cases: Case[] = [
    {
      name: 'flight: gruppas hull, ikke spillerens',
      players: [
        player('kari', { flight_number: 1 }),
        player('tore', { flight_number: 2 }),
        player('ola', { flight_number: 2 }),
      ],
      scores: [...holes('kari', 1, 2), ...holes('tore', ...range(1, 9), 11), ...holes('ola', ...range(1, 12))],
      expected: { label: { kind: 'flight', n: 2 }, hole: 12 },
    },
    {
      name: 'side: singles matchplay med flight = lag',
      mode: 'singles_matchplay',
      players: [
        player('a', { team_number: 1, flight_number: 1 }),
        player('b', { team_number: 2, flight_number: 2 }),
      ],
      scores: [...holes('a', 1, 2, 4, 5, 6), ...holes('b', 1, 2, 3)],
      expected: { label: { kind: 'side', n: 1 }, hole: 6 },
    },
    {
      name: 'alle spillere: spillerens eget siste hull',
      mode: 'solo_strokeplay',
      players: [player('sigrid'), player('berit')],
      scores: [...holes('sigrid', 1, 2, 3, 4, 6, 7, 8), ...holes('berit', ...range(1, 10))],
      expected: { label: { kind: 'all' }, hole: 8 },
    },
    {
      name: 'uten flight: spillerens eget siste hull',
      players: [player('a', { flight_number: 1 }), player('x')],
      scores: [...holes('a', ...range(1, 15)), ...holes('x', 1, 3)],
      expected: { label: { kind: 'none' }, hole: 3 },
    },
    {
      name: 'bakre ni: ekte hullnummer 12',
      mode: 'best_ball',
      segment: BACK9,
      players: [
        player('lars', { team_number: 1, flight_number: 1 }),
        player('ola', { team_number: 1, flight_number: 1 }),
      ],
      scores: [...holes('lars', 10, 12), ...holes('ola', 10, 11, 12)],
      expected: { label: { kind: 'flight', n: 1 }, hole: 12 },
    },
  ];

  it.each(cases)('$name', (c) => {
    const input = {
      ...deskGroups(gameOf(c.mode), c.players),
      scores: c.scores,
      mode: c.mode ?? 'stableford',
      holeRange: c.segment ?? FULL_ROUND,
      startType: 'first_tee' as const,
    };
    const [gap] = findScoreGaps(input);
    expect(gapLocation(gap, flightProgress(input))).toEqual(c.expected);
  });
});

describe('missingScoreTargets', () => {
  type Guest = Row & { is_guest?: boolean };
  type Case = {
    name: string;
    mode?: GameMode;
    players: Guest[];
    scores: { user_id: string; hole_number: number }[];
    pressed: string[];
    expected: ReturnType<typeof missingScoreTargets>;
  };

  const cases: Case[] = [
    {
      name: 'én spiller: hans egne hull',
      players: [player('tore', { flight_number: 2 }), player('ola', { flight_number: 2 })],
      scores: [...holes('tore', ...range(1, 9), 11, 12), ...holes('ola', ...range(1, 12))],
      pressed: ['tore'],
      expected: { userIds: ['tore'], holes: [10] },
    },
    {
      name: 'felles kort: begge lagkameratene',
      mode: 'texas_scramble',
      players: [
        player('kari', { team_number: 1, flight_number: 1 }),
        player('per', { team_number: 1, flight_number: 1 }),
      ],
      scores: holes('kari', 1, 2, 4, 5),
      pressed: ['kari', 'per'],
      expected: { userIds: ['kari', 'per'], holes: [3] },
    },
    {
      name: 'gjest i raden purres ikke',
      mode: 'texas_scramble',
      players: [
        player('kari', { team_number: 1, flight_number: 1 }),
        { ...player('gjest', { team_number: 1, flight_number: 1 }), is_guest: true },
      ],
      scores: holes('gjest', 1, 3),
      pressed: ['gjest', 'kari'],
      expected: { userIds: ['kari'], holes: [2] },
    },
    {
      name: 'hullet er ført siden: ingen rad, ingen mål',
      players: [player('tore')],
      scores: holes('tore', ...range(1, 12)),
      pressed: ['tore'],
      expected: null,
    },
    {
      name: 'levert siden: ingen mål',
      players: [player('tore', { submitted_at: SUBMITTED })],
      scores: holes('tore', 1, 3),
      pressed: ['tore'],
      expected: null,
    },
    {
      name: 'en spiller som ikke er i raden, sendes ikke med',
      players: [player('tore'), player('ola')],
      scores: [...holes('tore', 1, 3), ...holes('ola', 1, 4)],
      pressed: ['tore', 'ola'],
      expected: { userIds: ['tore'], holes: [2] },
    },
    {
      // The row is still there, but no one in it can be reminded: the desk
      // shows no button, and the server says why instead of «already entered».
      name: 'bare gjester i raden: raden står, ingen mottakere',
      players: [{ ...player('gjest'), is_guest: true }],
      scores: holes('gjest', 1, 3),
      pressed: ['gjest'],
      expected: { userIds: [], holes: [2] },
    },
  ];

  it.each(cases)('$name', (c) => {
    const input = {
      ...deskGroups(gameOf(c.mode), c.players),
      scores: c.scores,
      mode: c.mode ?? 'stableford',
      holeRange: { from: 1, to: 18 },
      startType: 'first_tee' as const,
    };
    expect(missingScoreTargets(findScoreGaps(input), c.players, c.pressed)).toEqual(c.expected);
  });
});

describe('pultInitialTab', () => {
  it.each([
    [{ status: 'player_withdrawn' }, 'players'],
    [{ status: 'player_reinstated' }, 'players'],
    [{ error: 'withdraw_stale' }, 'players'],
    [{ error: 'reinstate_stale' }, 'players'],
    // The flight actions answer on the Startlista page now (#2289).
    [{ status: 'flight_suggested' }, 'live'],
    [{ status: 'flight_updated' }, 'live'],
    [{ status: 'team_suggested' }, 'setup'],
    [{ status: 'team_updated' }, 'setup'],
    [{ error: 'bad_flight' }, 'live'],
    [{ error: 'flight_full' }, 'live'],
    [{ error: 'bad_team' }, 'setup'],
    [{ error: 'team_full' }, 'setup'],
    [{ error: 'team_has_strokes' }, 'setup'],
    [{ error: 'db_scores' }, 'setup'],
    [{ error: 'db_roster' }, 'setup'],
    [{ error: 'player_missing' }, 'setup'],
    [{ status: 'admin_approved' }, 'live'],
    [{ error: 'db_players' }, 'live'],
    [{ error: 'not_active' }, 'live'],
    [{}, 'live'],
  ] as const)('%o → %s', (sp, expected) => {
    expect(pultInitialTab(sp)).toBe(expected);
  });
});

describe('elapsedParts', () => {
  const now = new Date('2026-09-01T12:00:00.000Z');
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

  it.each([
    ['ikke startet', null, null],
    ['under én time', ago(14 * 60_000 + 59_000), { hours: 0, minutes: 14 }],
    ['over én time', ago((2 * 60 + 14) * 60_000), { hours: 2, minutes: 14 }],
    ['start i framtida gir aldri negativ tid', ago(-5 * 60_000), { hours: 0, minutes: 0 }],
    ['ugyldig tidsstempel', 'ikke-en-dato', null],
  ] as const)('%s', (_label, startedAt, expected) => {
    expect(elapsedParts(startedAt, now)).toEqual(expected);
  });
});
