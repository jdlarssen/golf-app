import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * Wiring-tests for PrimaryCtaSection's completion counting (#1624 — third
 * surface of the #1577/#1538 pattern). The section is called as a plain async
 * function and the returned element's props are inspected — no render, so
 * this stays a logic test (the inner component's markup is untouched).
 *
 * The supabase mock EMULATES the query filters (eq/in on user_id, not on
 * strokes): the old code filtered `eq('user_id', viewer)` server-side, so a
 * mock that ignored filters would have handed the team's rows to the old
 * code too and the regression could never go RED.
 */

type Row = { hole_number: number; user_id: string; strokes: number | null };

function makeSupabase(rows: Row[]) {
  const captured: { inIds: string[] | null; eqUserId: string | null } = {
    inIds: null,
    eqUserId: null,
  };
  function builder() {
    let filtered = [...rows];
    const b = {
      select: () => b,
      eq: (col: string, val: string) => {
        if (col === 'user_id') {
          captured.eqUserId = val;
          filtered = filtered.filter((r) => r.user_id === val);
        }
        return b;
      },
      in: (col: string, vals: string[]) => {
        if (col === 'user_id') {
          captured.inIds = vals;
          filtered = filtered.filter((r) => vals.includes(r.user_id));
        }
        return b;
      },
      not: (col: string, op: string, val: unknown) => {
        if (col === 'strokes' && op === 'is' && val === null) {
          filtered = filtered.filter((r) => r.strokes != null);
        }
        return b;
      },
      then: (resolve: (v: { data: Row[]; error: null }) => unknown) =>
        Promise.resolve({ data: filtered, error: null }).then(resolve),
    };
    return b;
  }
  const client = {
    from: () => builder(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  return { client, captured };
}

let supabaseHolder: { client: unknown };
vi.mock('./gameContext', () => ({
  getGameContext: async () => ({
    supabase: supabaseHolder.client,
    userId: 'viewer',
  }),
}));
const siblingMock = vi.fn(async (..._args: unknown[]) => null as unknown);
vi.mock('@/lib/games/segmentSibling', () => ({
  findSegmentSibling: (...args: unknown[]) => siblingMock(...args),
}));
const frontMock = vi.fn(async (..._args: unknown[]) => new Map<string, unknown>());
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));
vi.mock('@/lib/games/segmentCards', () => ({
  segmentCards: (...args: unknown[]) => frontMock(...args),
}));
// #2200: the flight rule and its read have their own tests; here the loader
// is the boundary.
const loadCardsMock = vi.fn(async (..._args: unknown[]) => [] as { userId: string }[]);
vi.mock('@/lib/games/loadFlightDelivery', () => ({
  loadFlightDeliveryCards: (...args: unknown[]) => loadCardsMock(...args),
}));

const VIEWER = 'b-viewer';
const CAPTAIN = 'a-captain'; // lex-min → owns the team rows

function rowsFor(userId: string, holes: number[]): Row[] {
  return holes.map((h) => ({ hole_number: h, user_id: userId, strokes: 4 }));
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

async function callSection(opts: {
  rows: Row[];
  gameMode: string;
  teamScoreOwnerId: string | null;
  formerTeamRowOwnerIds?: string[];
  submittedAt?: string | null;
  requirePeerApproval?: boolean;
  leagueFlight?: boolean;
  noPeerApproves?: boolean;
  startType?: 'first_tee' | 'shotgun';
  back9OfCup?: boolean;
  front9OfCup?: boolean;
  myTeam?: { submitted_at: string | null; withdrawn_at: string | null }[];
}) {
  const { PrimaryCtaSection } = await import('./PrimaryCta');
  const { client, captured } = makeSupabase(opts.rows);
  supabaseHolder = { client };
  const el = await PrimaryCtaSection({
    gameId: 'game-1',
    currentUserId: VIEWER,
    submittedAt: opts.submittedAt ?? null,
    approvedAt: null,
    requirePeerApproval: opts.requirePeerApproval ?? false,
    leagueFlight: opts.leagueFlight ?? false,
    noPeerApproves: opts.noPeerApproves ?? false,
    holeRange: { from: opts.back9OfCup ? 10 : 1, to: opts.front9OfCup ? 9 : 18 },
    startType: opts.startType ?? 'first_tee',
    tournamentId: opts.back9OfCup || opts.front9OfCup ? 'cup' : null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    gameMode: opts.gameMode as any,
    teamScoreOwnerId: opts.teamScoreOwnerId,
    formerTeamRowOwnerIds: opts.formerTeamRowOwnerIds ?? [],
    myTeam: opts.myTeam ?? [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { el, props: (el as any).props, captured };
}

describe('PrimaryCtaSection completion counting (#1624)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('greensome non-captain with a complete team card reaches ready_to_submit', async () => {
    const { props, captured } = await callSection({
      rows: rowsFor(CAPTAIN, range(1, 18)),
      gameMode: 'greensome_matchplay',
      teamScoreOwnerId: CAPTAIN,
    });
    expect(captured.inIds).toEqual(expect.arrayContaining([VIEWER, CAPTAIN]));
    expect(props.state).toBe('ready_to_submit');
    expect(props.strokesCount).toBe(18);
  });

  it("patsome non-captain: captain's rows on the 4BBB half (1–6) do not mask a missing own hole", async () => {
    // Viewer tapped 1–5 (hole 6 missing); captain owns 1–18 (own 4BBB rows +
    // the shared foursomes rows). Hole 6 must count as MISSING and be the
    // next-hole target — a flat id-set would have counted the captain's row 6.
    const { props } = await callSection({
      rows: [...rowsFor(VIEWER, range(1, 5)), ...rowsFor(CAPTAIN, range(1, 18))],
      gameMode: 'patsome',
      teamScoreOwnerId: CAPTAIN,
    });
    expect(props.state).toBe('in_progress');
    expect(props.strokesCount).toBe(17); // own 1–5 + captain's 7–18
    expect(props.nextHole).toBe(6);
  });

  it('patsome non-captain with own 1–6 and captain 7–18 is complete', async () => {
    const { props } = await callSection({
      rows: [...rowsFor(VIEWER, range(1, 6)), ...rowsFor(CAPTAIN, range(7, 18))],
      gameMode: 'patsome',
      teamScoreOwnerId: CAPTAIN,
    });
    expect(props.state).toBe('ready_to_submit');
    expect(props.strokesCount).toBe(18);
  });

  it.each([
    ['hole 5 is open: there', [5, 14], 'in_progress', 5],
    ['only locked holes are left: the delivery', [14], 'ready_to_submit', undefined],
  ])('#3174 patsome, the teammate has delivered and hole 14 is empty, %s', async (_what, empty, state, hole) => {
    const open = (h: number) => !empty.includes(h);
    const { props } = await callSection({
      rows: [...rowsFor(VIEWER, range(1, 6).filter(open)), ...rowsFor(CAPTAIN, range(7, 18).filter(open))],
      gameMode: 'patsome',
      teamScoreOwnerId: CAPTAIN,
      myTeam: [{ submitted_at: '2026-12-25T10:00:00Z', withdrawn_at: null }, { submitted_at: null, withdrawn_at: null }],
    });
    expect(props).toMatchObject({ state, strokesCount: 18 - empty.length, ...(hole ? { nextHole: hole } : {}) });
  });

  it('solo mode (no team owner) counts own rows exactly as before', async () => {
    const { props, captured } = await callSection({
      rows: [...rowsFor(VIEWER, range(1, 17)), ...rowsFor(CAPTAIN, range(1, 18))],
      gameMode: 'solo_strokeplay',
      teamScoreOwnerId: null,
    });
    expect(props.state).toBe('in_progress');
    expect(props.strokesCount).toBe(17);
    expect(props.nextHole).toBe(18);
    // Solo asks only for the viewer's rows, whichever filter form is used.
    expect(captured.inIds ?? [captured.eqUserId]).toEqual(['b-viewer']);
  });
});

describe('PrimaryCtaSection and the hole a group started on', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('continues on the group\'s next hole in play order, not on hole 1', async () => {
    // Started on 10 and played 10–14: the next hole is 15.
    const { props } = await callSection({
      rows: rowsFor(VIEWER, range(10, 14)),
      gameMode: 'solo_strokeplay',
      teamScoreOwnerId: null,
      startType: 'shotgun',
    });
    expect(props.state).toBe('in_progress');
    expect(props.nextHole).toBe(15);
  });

  it.each([
    ['a group that went out on hole 10 goes on from there (#3174)', range(10, 14), 15],
    ['a group from hole 1 goes to the lowest empty hole', [1, 2, 4], 3],
  ])('without the shotgun mark, %s', async (_label, holes, next) => {
    const { props } = await callSection({
      rows: rowsFor(VIEWER, holes),
      gameMode: 'solo_strokeplay',
      teamScoreOwnerId: null,
    });
    expect(props.nextHole).toBe(next);
  });
});

// #2067: the captain deleted their account after hole 9 (withdrawn, 0174), so
// the viewer now owns the team's rows. The first nine holes still sit on the
// former captain; the section must fetch and count them.
describe('PrimaryCtaSection with a withdrawn captain (#2067)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('counts the former captain\'s holes and reaches ready_to_submit', async () => {
    const { props, captured } = await callSection({
      rows: [...rowsFor(CAPTAIN, range(1, 9)), ...rowsFor(VIEWER, range(10, 18))],
      gameMode: 'texas_scramble',
      teamScoreOwnerId: VIEWER,
      formerTeamRowOwnerIds: [CAPTAIN],
    });
    expect(captured.inIds).toEqual(expect.arrayContaining([VIEWER, CAPTAIN]));
    expect(props.state).toBe('ready_to_submit');
    expect(props.strokesCount).toBe(18);
  });

  it('points the next hole past the former captain\'s holes', async () => {
    const { props } = await callSection({
      rows: rowsFor(CAPTAIN, range(1, 9)),
      gameMode: 'foursomes_matchplay',
      teamScoreOwnerId: VIEWER,
      formerTeamRowOwnerIds: [CAPTAIN],
    });
    expect(props.state).toBe('in_progress');
    expect(props.nextHole).toBe(10);
  });
});

// #2200: own card delivered, and I kept score for flightmates whose cards are
// still open → game home offers «Lever kortene du har ført».
describe('PrimaryCtaSection flight cards (#2200)', () => {
  beforeEach(() => {
    vi.resetModules();
    loadCardsMock.mockReset();
    loadCardsMock.mockResolvedValue([]);
  });

  it('own card delivered: counts the flightmates\' cards I can deliver', async () => {
    loadCardsMock.mockResolvedValue([{ userId: 'ola' }, { userId: 'gjest' }]);
    const { props } = await callSection({
      rows: rowsFor(VIEWER, range(1, 18)),
      gameMode: 'stableford',
      teamScoreOwnerId: null,
      submittedAt: '2026-09-27T10:00:00Z',
    });
    expect(props.state).toBe('submitted_approved');
    expect(props.flightCardCount).toBe(2);
    expect(loadCardsMock).toHaveBeenCalledWith('game-1', VIEWER, {
      game_mode: 'stableford',
      hole_from: 1,
      hole_to: 18,
      tournament_id: null,
      source_game_id: null,
    });
  });

  it('own card not delivered yet: no read, the lever-side offers them', async () => {
    const { props } = await callSection({
      rows: rowsFor(VIEWER, range(1, 18)),
      gameMode: 'stableford',
      teamScoreOwnerId: null,
    });
    expect(props.state).toBe('ready_to_submit');
    expect(props.flightCardCount).toBe(0);
    expect(loadCardsMock).not.toHaveBeenCalled();
  });

  it('a failed read shows no button instead of breaking game home', async () => {
    loadCardsMock.mockRejectedValue(new Error('nede'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { props } = await callSection({
      rows: rowsFor(VIEWER, range(1, 18)),
      gameMode: 'stableford',
      teamScoreOwnerId: null,
      submittedAt: '2026-09-27T10:00:00Z',
    });
    expect(props.flightCardCount).toBe(0);
    errorSpy.mockRestore();
  });
});

// #2712: in a league the card waits for the marker (the app's ticket says the
// same), not for «en medspiller»: in a simulator league the marker is usually
// outside the flight.
describe('PrimaryCtaSection pending line in a league flight (#2712)', () => {
  beforeEach(() => {
    vi.resetModules();
    loadCardsMock.mockReset();
    loadCardsMock.mockResolvedValue([]);
  });

  it.each([
    { leagueFlight: true, noPeerApproves: false, message: 'ctaSubmittedPendingMarker' },
    { leagueFlight: true, noPeerApproves: true, message: 'ctaSubmittedPendingMarker' },
    { leagueFlight: false, noPeerApproves: false, message: 'ctaSubmittedPendingApproval' },
    // #3174: the others are guests, and a guest never approves.
    { leagueFlight: false, noPeerApproves: true, message: 'ctaSubmittedPendingNoPeer' },
  ])('leagueFlight $leagueFlight, noPeerApproves $noPeerApproves → $message', async ({ leagueFlight, noPeerApproves, message }) => {
    const { props } = await callSection({
      rows: rowsFor(VIEWER, range(1, 18)),
      gameMode: 'stableford',
      teamScoreOwnerId: null,
      submittedAt: '2026-10-31T11:22:31Z',
      requirePeerApproval: true,
      leagueFlight,
      noPeerApproves,
    });
    expect(props.state).toBe('submitted_pending_approval');
    expect(props.pendingMessage).toBe(message);
  });
});

// #3174: holes 1–9 are a game of their own on a split cup day. A group that started on hole 10 goes there next.
describe('PrimaryCtaSection on holes 10–18 of a split cup day', () => {
  const on = async (filled: number[], mySubmittedAt: string | null = null, status = 'active') => {
    siblingMock.mockResolvedValueOnce({ gameId: 'front', gameMode: 'greensome_matchplay', holeSegment: 'front9', mySubmittedAt, myTeamNumber: 1, status });
    frontMock.mockResolvedValue(new Map([[VIEWER, { filled: new Map(filled.map((hole) => [hole, 0])), newestAt: 0 }]]));
    const { el } = await callSection({ rows: rowsFor(VIEWER, range(10, 18)), gameMode: 'best_ball', teamScoreOwnerId: null, back9OfCup: true });
    return [...renderToStaticMarkup(el).matchAll(/<a[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(([, href, text]) => [text, href]);
  };
  const deliver = ['Gjennomgå og lever', '/games/game-1/submit'];

  it('1–9 are not begun: hole 1 in the other game, with the delivery under it', async () => {
    expect(await on([])).toEqual([['Videre til hull 1 · Greensome', '/games/front/holes/1'], deliver]);
  });

  it.each([
    ['1–9 are begun', [1, 2, 3, 4], null],
    ['1–9 are played', range(1, 9), null],
    ['1–9 are delivered', [], '2026-12-25T10:00:00Z'],
  ])('delivers when %s', async (_label, filled, mySubmittedAt) => {
    expect(await on(filled, mySubmittedAt)).toEqual([deliver]);
  });

  it('delivers when the organiser has finished the game with 1–9', async () => {
    expect(await on([], null, 'finished')).toEqual([deliver]);
  });

  it('delivers when the other game cannot be read', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    siblingMock.mockResolvedValueOnce({ gameId: 'front', gameMode: 'greensome_matchplay', holeSegment: 'front9', mySubmittedAt: null, myTeamNumber: 1 });
    frontMock.mockRejectedValueOnce(new Error('connection reset'));
    const { props } = await callSection({ rows: rowsFor(VIEWER, range(10, 18)), gameMode: 'best_ball', teamScoreOwnerId: null, back9OfCup: true });
    expect(props.sibling).toBeNull();
    quiet.mockRestore();
  });
});

// #3174: the same day, from the game with holes 1–9. The delivery is in the other one.
describe('PrimaryCtaSection on holes 1–9 of a split cup day', () => {
  const on = async (filled: number[], own: { submittedAt?: string; backSubmittedAt?: string } = {}) => {
    siblingMock.mockResolvedValueOnce({ gameId: 'back', gameMode: 'best_ball', holeSegment: 'back9', mySubmittedAt: own.backSubmittedAt ?? null, myTeamNumber: 1 });
    frontMock.mockResolvedValue(new Map([[VIEWER, { filled: new Map(filled.map((hole) => [hole, 0])), newestAt: 0 }]]));
    const { props } = await callSection({
      rows: rowsFor(VIEWER, range(1, 9)),
      gameMode: 'greensome_matchplay',
      teamScoreOwnerId: null,
      front9OfCup: true,
      submittedAt: own.submittedAt,
    });
    return props.sibling;
  };

  it('delivers in the other game when 10–18 are played', async () => {
    expect(await on(range(10, 18))).toMatchObject({ gameId: 'back', deliver: true });
  });

  it('goes to the first open hole of 10–18', async () => {
    const sibling = await on([10, 11]);
    expect(sibling).toMatchObject({ gameId: 'back', holeNumber: 12 });
    expect(sibling).not.toHaveProperty('deliver');
  });

  it('follows the same rule when 1–9 are delivered alone', async () => {
    expect(await on(range(10, 18), { submittedAt: '2027-01-01T10:00:00Z' })).toMatchObject({ gameId: 'back', deliver: true });
  });

  it('only links to hole 10 when both are delivered', async () => {
    const at = '2027-01-01T10:00:00Z';
    const sibling = await on(range(10, 18), { submittedAt: at, backSubmittedAt: at });
    expect(sibling).toMatchObject({ gameId: 'back', holeNumber: 10 });
    expect(sibling).not.toHaveProperty('deliver');
  });
});
