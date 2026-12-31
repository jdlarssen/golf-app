// @vitest-environment node
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// #3044 (Type A): whether the home page asks for a questionnaire to open. What
// happens then is SurveyOpener.test.tsx, and the rule is surveyOpening.test.ts.
// #3199: the same body, with a knockout the reader is in.
const { toOpen, finished, rows, knockouts } = vi.hoisted(() => ({
  toOpen: vi.fn(), finished: vi.fn(), rows: vi.fn(), knockouts: vi.fn(),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
  getTranslations: async () => Object.assign((key: string) => key, { rich: (key: string) => key, has: () => true }),
}));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'me' }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => 'admin' }));
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {
        single: async () => ({ data: { name: 'Kari', profile_completed_at: '2026-01-01', hcp_index: 12 }, error: null }),
        then: (resolve: (value: unknown) => void) => resolve({ data: rows(table), error: null }),
      };
      for (const step of ['select', 'eq', 'in', 'is']) query[step] = () => query;
      return query;
    },
  }),
}));
vi.mock('@/lib/knockout/readMyKnockouts', () => ({ readMyKnockouts: knockouts }));
vi.mock('@/lib/league/surveyOpening', () => ({ surveyToOpen: toOpen }));
vi.mock('./SurveyOpener', () => ({ SurveyOpener: () => null }));
vi.mock('@/lib/games/getFinishedGamesForUser', () => ({ getFinishedGamesForUser: finished }));
vi.mock('@/lib/games/getDiscoverableGames', () => ({
  getDiscoverableGames: async () => ({ clubGames: [], openGames: [], friendGames: [], pendingRequests: [] }),
}));
vi.mock('@/lib/games/getGameSocialProof', () => ({ getGamesSocialProof: async () => new Map() }));
vi.mock('@/lib/games/getRegistrationSeats', () => ({ getRegistrationSeats: async () => new Map() }));
vi.mock('@/lib/stats/getUserStreak', () => ({ getUserStreak: async () => null }));
vi.mock('@/lib/games/getActiveGameCardData', () => ({ getActiveGameCardData: async () => new Map() }));

import Home from './page';
import { KnockoutHomeRow } from './KnockoutHomeRow';
import { SurveyAutoOpen } from './SurveyAutoOpen';

type Props = Record<string, unknown> & { children?: ReactNode };
function find(node: ReactNode, wanted: (el: ReactElement<Props>) => boolean): ReactElement<Props> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, wanted);
      if (hit) return hit;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  const el = node as ReactElement<Props>;
  return wanted(el) ? el : find(el.props.children, wanted);
}

/** The home page's body, with the props the page gives it. */
async function body(params: Record<string, string>): Promise<ReactNode> {
  const page = await Home({ searchParams: Promise.resolve(params) });
  const el = find(page, ({ props }) => 'hasReceipt' in props)!;
  return (el.type as (props: Props) => Promise<ReactNode>)(el.props);
}
const asks = async (params: Record<string, string>) =>
  find(await body(params), ({ type }) => type === SurveyAutoOpen) !== undefined;

const ROUND = {
  game_id: 'g1', team_number: 1, flight_number: 1, submitted_at: null, withdrawn_at: null, approved_at: null,
  games: {
    id: 'g1', name: 'Onsdagsrunden', status: 'scheduled', ended_at: null, scheduled_tee_off_at: null, timezone: null,
    created_at: '2026-12-01T10:00:00Z', tournament_id: null, require_peer_approval: false, game_mode: 'stableford',
    hole_from: 1, hole_to: 18, start_type: 'tee', courses: { name: 'Banen' }, tournament: null,
  },
};

beforeEach(() => {
  toOpen.mockReset().mockResolvedValue('l1');
  finished.mockResolvedValue([]);
  rows.mockReturnValue([]);
  knockouts.mockResolvedValue([]);
});

describe('the home page and the questionnaire', () => {
  it.each([
    ['no rounds', []],
    ['a round', [ROUND]],
  ])('with %s: asks, and waits when a receipt stands at the top', async (_name, games) => {
    rows.mockReturnValue(games);
    expect(await asks({})).toBe(true);
    expect(await asks({ profile: 'updated' })).toBe(false);
    expect(await asks({ deleted: 'Onsdagsrunden' })).toBe(false);
    expect(await asks({ cancelled: 'Onsdagsrunden', told: '3' })).toBe(false);
    expect(await asks({ invite_notice: 'cup_round' })).toBe(false);
    expect(await asks({ invite_notice: 'not a notice' })).toBe(true);
  });

  it('opens what the rule says, and a failed read opens nothing and stops nothing', async () => {
    expect(await SurveyAutoOpen({ userId: 'me' })).toMatchObject({ props: { leagueId: 'l1' } });
    expect(toOpen).toHaveBeenCalledExactlyOnceWith('admin', 'me');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    toOpen.mockRejectedValue(new Error('connection reset'));
    expect(await SurveyAutoOpen({ userId: 'me' })).toBeNull();
  });
});

describe('the home page and a knockout', () => {
  const emptyHome = (node: ReactNode) => find(node, ({ props }) => props.children === 'emptyKicker') !== undefined;
  const row = (node: ReactNode) => find(node, ({ type }) => type === KnockoutHomeRow)?.props.knockout;

  it('shows it to somebody with no round of their own, such as the one who made it', async () => {
    knockouts.mockResolvedValue([{ id: 'k1' }]);
    const home = await body({});
    expect(knockouts).toHaveBeenCalledWith('me');
    expect(row(home)).toEqual({ id: 'k1' });
    expect(emptyHome(home)).toBe(false);
  });

  it('is as before without one, and when it cannot be read', async () => {
    expect(emptyHome(await body({}))).toBe(true);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    log.mockClear();
    knockouts.mockRejectedValue(new Error('connection reset'));
    rows.mockReturnValue([ROUND]);
    const home = await body({});
    expect(row(home)).toBeUndefined();
    expect(emptyHome(home)).toBe(false);
    expect(log).toHaveBeenCalledOnce();
  });
});
