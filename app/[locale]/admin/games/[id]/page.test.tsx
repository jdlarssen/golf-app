import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MIXED_ROUND_READY_SETUPS } from '@/lib/games/mixedRound';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * Type C (#3199): a cup stores flight 1 for every group, so the organiser's desk
 * says «Alle spillere» about a cup round and names the flights of any other. The
 * rules are Type A in `organizerDesk.test.ts`; this proves the page asks them.
 */
let db: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => db }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db }));
vi.mock('@/lib/admin/auth', () => ({ requireAdmin: async () => ({ userId: 'admin' }) }));
vi.mock('next/server', async (actual) => ({ ...(await actual<typeof import('next/server')>()), after: () => {} }));
vi.mock('@/lib/games/remindUnsubmitted', () => ({ previewReminder: async () => null }));
vi.mock('@/lib/games/scorecardReviewData', () => ({
  fetchScorecardReviewData: async () => ({ holes: [], scoresByHolder: new Map() }),
}));
vi.mock('@/app/[locale]/games/[id]/premieutdeling/ceremonyData', () => ({ ceremonyOpenFor: async () => false }));
vi.mock('./actions', () => ({
  startScheduledGameAction: vi.fn(), adminApproveScorecard: vi.fn(), endGame: vi.fn(),
  reopenScorecard: vi.fn(), reopenGame: vi.fn(), adminUndoWithdraw: vi.fn(),
}));
vi.mock('./status/actions', () => ({ remindUnsubmittedPlayers: vi.fn() }));
vi.mock('./pultActions', () => ({ remindMissingScore: vi.fn() }));
vi.mock('./_pult/EndGameBar', () => ({ EndGameBar: ({ readyNote }: { readyNote?: ReactNode }) => <>{readyNote}</> }));
vi.mock('./LagSeksjon', () => ({ LagSeksjon: () => null }));
vi.mock('@/app/[locale]/games/[id]/(home)/LiveFollowControl', () => ({ LiveFollowControl: () => null }));
// All three tabs at once.
vi.mock('./_pult/PultTabs', () => ({
  PultTabs: ({ live, players, setup }: Record<string, ReactNode>) => <>{live}{players}{setup}</>,
}));

/** Runs the async server components in a tree, so the client renderer can take it. */
async function resolved(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolved));
  if (!isValidElement(node)) return node;
  const { type, props } = node as ReactElement<Record<string, ReactNode>>;
  if (typeof type === 'function') {
    // The case number is a count of every game, beside the point here.
    if (type.name === 'SakNumber') return null;
    if (type.constructor.name === 'AsyncFunction') {
      return resolved(await (type as (p: typeof props) => Promise<ReactNode>)(props));
    }
  }
  const entries = await Promise.all(Object.entries(props).map(async ([k, v]) => [k, await resolved(v)]));
  return cloneElement(node, Object.fromEntries(entries));
}

const player = (user_id: string, name: string, team_number: number, flight_number: number) => ({
  user_id, team_number, flight_number, course_handicap: 10, submitted_at: null, approved_at: null, withdrawn_at: null,
  accepted_at: '2026-06-01T08:00:00Z', paid_at: null, tee_gender: 'mens', tee_box_id: null, tee_box: null,
  users: { name, nickname: null, hcp_index: 10, email: null, is_guest: false },
});
const holes = (user_id: string, to: number, skipped?: number) =>
  Array.from({ length: to }, (_, i) => ({ user_id, hole_number: i + 1 })).filter((s) => s.hole_number !== skipped);

async function desk(
  game: { game_mode: string; tournament_id: string | null; is_round_card: boolean; mode_config?: object },
  given: { roster?: object[]; scores?: object[] } = {},
) {
  const team_size = game.game_mode === 'best_ball' ? 2 : 1;
  // Outside a cup the second pair is a flight of its own.
  const second = game.tournament_id ? 1 : 2;
  const roster = given.roster ?? [
    player('a', 'Tuva Vik', 1, 1), player('b', 'Nils Lund', 1, 1),
    player('c', 'Mona Dal', 2, second),
    // Handed in, so «Leverte scorekort» shows.
    { ...player('d', 'Pål Moe', 2, second), submitted_at: '2026-06-01T13:00:00Z' },
  ];
  db = buildSupabaseMock([], {}, {
    byTable: {
      games: [{
        data: {
          id: 'g1', name: 'Gruppe 2', status: 'active', league_round_id: null, source_game_id: null,
          mode_config: { kind: game.game_mode, team_size, teams_count: 2 }, hcp_allowance_pct: 100,
          require_peer_approval: false, course_id: 'c1', tee_box_id: 't1', hole_from: 1, hole_to: 18,
          start_type: 'first_tee', started_at: '2026-06-01T09:00:00Z', ended_at: null, scheduled_tee_off_at: null,
          timezone: null, created_at: '2026-06-01T07:00:00Z', side_tournament_enabled: false, side_ld_count: 0,
          side_ctp_count: 0, registration_mode: 'invite_only', registration_type: 'solo', short_id: 'abcd2345',
          signups_closed_at: null, signup_deadline: null, entry_fee_kr: null, spectate_token: null, prizes: null,
          created_by: 'admin', courses: { name: 'Bane A' }, tee_boxes: { name: 'Gul' }, ...game,
        },
        error: null,
      }],
      // The page's own read, the one for the sentences and the scored round's.
      game_players: Array.from({ length: 3 }, () => ({ data: roster, error: null })),
      // Tuva skipped hole 5 and is on 8; Nils is on 12.
      course_holes: [{
        data: Array.from({ length: 18 }, (_, i) => ({
          hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1,
        })),
        error: null,
      }],
      scores: Array.from({ length: 3 }, () => ({
        data: given.scores ?? [...holes('a', 8, 5), ...holes('b', 12), ...holes('c', 3), ...holes('d', 3)],
        error: null,
      })),
    },
  });
  const { default: Page } = await import('./page');
  const page = await Page({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
  // The mock answers with the whole row, so the read itself is checked here.
  const select = db.__fromCalls.find((c) => c.table === 'games' && c.method === 'select')!.args[0];
  expect(select).toMatch(/\btournament_id\b.*\bis_round_card\b/);
  return render(<>{await resolved(page)}</>).container.textContent!;
}

describe('the organiser desk', () => {
  it.each([
    ['the round card of a group', 'solo_strokeplay', true],
    ['a best ball match', 'best_ball', false],
  ])('%s in a cup shows no flight', async (_label, game_mode, is_round_card) => {
    const text = await desk({ game_mode, tournament_id: 'cup-1', is_round_card });
    expect(text).toContain('Alle spillere');
    expect(text).toContain('Har ført til hull 8');
    // Neither a group, a column nor a handed-in card; the list's heading stays.
    expect(text.replace('Flightene', '')).not.toContain('Flight');
    if (!is_round_card) expect(text).toContain('Lag 2 · ');
  });

  it('best ball outside a cup names the flights, and the furthest hole of the group', async () => {
    const text = await desk({ game_mode: 'best_ball', tournament_id: null, is_round_card: false });
    expect(text).not.toContain('Alle spillere');
    expect(text).toContain('Flight 1 er på hull 12');
    expect(text).toContain('Flight 2 · Lag 2 · ');
    // The column in the player table, and the card that lists the flights.
    expect(screen.getByRole('columnheader', { name: 'Flight' })).toBeTruthy();
    expect(screen.getByText('Flights')).toBeTruthy();
  });

  // #3209: «Angre» acts without a question here, so the cost is said above the table.
  describe('a round of byttelag', () => {
    const DELIVERED = { submitted_at: '2026-06-01T13:00:00Z' };
    const round = {
      game_mode: 'mixed_round', tournament_id: null, is_round_card: false, mode_config: MIXED_ROUND_READY_SETUPS.three_by_six,
    };
    const four = [
      player('a', 'Tuva Vik', 1, 1), player('b', 'Nils Lund', 2, 1), player('c', 'Mona Dal', 3, 1), player('d', 'Pål Moe', 4, 1),
    ];
    const undo = 'Angrer du, regnes runden som om Pål Moe aldri trakk seg.';

    it('says what «Angre» can cost, above the table', async () => {
      const withdrawn = { ...four[3], withdrawn_at: '2026-06-01T12:00:00Z' };
      const text = await desk(round, { roster: [...four.slice(0, 3), withdrawn] });
      expect(text).toContain(undo);
      expect(text.indexOf(undo)).toBeLessThan(text.indexOf('Banehcp'));
      expect(await desk({ ...round, game_mode: 'stableford' }, { roster: [...four.slice(0, 3), withdrawn] })).not.toContain(undo);
    });

    it('every card is in: names the open hole by the finish button', async () => {
      const scores = ['a', 'b', 'c', 'd'].flatMap((id) => holes(id, 9, id === 'a' ? 5 : undefined)).map((s) => ({ ...s, strokes: 4 }));
      const text = await desk(round, { roster: four.map((p) => ({ ...p, ...DELIVERED })), scores });
      expect(text).toContain('Hull 5 mangler score fra Tuva Vik. Avslutter du nå, gir hullet ingen poeng.');
    });
  });
});
