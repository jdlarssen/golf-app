import { beforeEach, expect, it, vi } from 'vitest';
import { findElement } from '@/tests/findElement';
import { buildScorecardGrid } from '@/lib/scorecard/scorecardGrid';

/**
 * #3209: the points column on a league card. The table itself is tested in
 * `ScorecardTable.test.tsx`, the numbers in `scorecardGrid.test.ts`; here it is
 * how this page writes them.
 */
const { load } = vi.hoisted(() => ({ load: vi.fn() }));

vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}), redirect: vi.fn() }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'viewer' }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/league/leagueCardAccess', () => ({ leagueCardAccess: async () => ({ ok: true }), loadLeagueCard: load }));

import { ScorecardTable } from '@/app/[locale]/games/[id]/_components/ScorecardTable';
import LeagueCardPage from './page';

const ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  const rows = [5, null].map((strokes, i) => ({ holeNumber: i + 1, par: 4, strokes, extra: 0 }));
  load.mockResolvedValue({
    holes: [],
    teeGender: 'mens',
    card: {
      leagueId: ID, leagueName: 'Vinterliga', roundLabel: 'Runde 1', gameId: ID, player: { userId: ID, name: 'Mia Lie' },
      format: 'modified_stableford', axis: 'net', playingHandicap: 0, value: -1,
      grid: buildScorecardGrid({ rows, pointsFn: () => -1 }),
    },
  });
});

it('points below zero have the minus sign the table has, and a hole without a score has none', async () => {
  const page = await LeagueCardPage({ params: Promise.resolve({ id: ID, gameId: ID, userId: ID }) });
  const table = findElement(page, (element) => element.type === ScorecardTable)!;
  const { values } = table.props.extraColumn as { values: ReadonlyMap<number, string | null> };
  expect([values.get(1), values.get(2)]).toEqual(['−1', null]);
});
