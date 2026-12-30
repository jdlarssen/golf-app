// @vitest-environment node
// Type C (#3199): who is told which finals have no winner, and that nothing else is sent.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp } from '@/lib/supabase/testing/adminClientMock';

const GAME = '00000000-0000-4000-8000-0000000000ca';
const { db } = vi.hoisted(() => ({ db: { game: null as null | Record<string, unknown>, error: null as null | { message: string } } }));

const admin = createAdminClientMock({
  tokens: { organiser: 'olga', admin: 'aksel', player: 'per', stranger: 'siv' },
  respond: (op: QueryOp) => {
    if (op.table === 'users') return { data: { is_admin: op.filters[0].value === 'aksel' } };
    if (op.table !== 'games') return { data: [] };
    if (op.single) return { data: db.game };
    return db.error ? { data: null, error: db.error } : { data: db.game ? [db.game] : [] };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin.client }));
vi.mock('@/lib/scoring/buildModeResultForGame', () => ({ buildModeResultForGame: vi.fn() }));

import { NextRequest } from 'next/server';
import { miniCupRound } from '@/lib/games/__fixtures__/miniCupRound';
import { buildKnockoutBallConfig, buildMiniCupConfig } from '@/lib/games/miniCup';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
import { GET } from './route';

async function call(token?: string, id = GAME) {
  const res = await GET(
    new NextRequest(`http://localhost/api/games/${id}/open-matches`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: res.status, body: await res.json() };
}
const NOT_FOUND = { status: 404, body: { error: 'not_found' } };

beforeEach(() => {
  admin.reset();
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db.error = null;
  db.game = {
    id: GAME,
    created_by: 'olga',
    league_round_id: null,
    game_mode: 'mini_cup',
    course_id: 'c1',
    mode_config: stampNewGameModeConfig(buildMiniCupConfig()),
  };
  vi.mocked(buildModeResultForGame).mockResolvedValue(miniCupRound({ through: 12 }));
});

describe('GET /api/games/[id]/open-matches', () => {
  it.each(['organiser', 'admin'])('tells the %s which finals have no winner, and nothing else', async (token) => {
    expect(await call(token)).toEqual({ status: 200, body: { open: ['final', 'bronze'] } });
  });

  it('gives an empty list when both have a winner', async () => {
    vi.mocked(buildModeResultForGame).mockResolvedValue(miniCupRound());
    expect(await call('organiser')).toEqual({ status: 200, body: { open: [] } });
  });

  it.each(['player', 'stranger'])('a %s who does not organise the round gets 404, and the round is not read', async (token) => {
    expect(await call(token)).toEqual(NOT_FOUND);
    expect(buildModeResultForGame).not.toHaveBeenCalled();
  });

  it('an unknown id is 404', async () => {
    db.game = null;
    expect(await call('organiser')).toEqual(NOT_FOUND);
    expect(await call('organiser', 'abc')).toEqual(NOT_FOUND);
  });

  it.each([
    ['another format', { game_mode: 'stableford' }],
    ['a ball in a knockout for eight', { mode_config: buildKnockoutBallConfig({ bracket: { size: 8, round: 1, ball: 2 } }) }],
  ])('%s is 404', async (_label, over) => {
    Object.assign(db.game!, over);
    expect(await call('organiser')).toEqual(NOT_FOUND);
    expect(buildModeResultForGame).not.toHaveBeenCalled();
  });

  it('401 without a token, and nothing is read', async () => {
    expect(await call()).toEqual({ status: 401, body: { error: 'unauthorized' } });
    expect(admin.ops).toEqual([]);
  });

  it('500 when the round cannot be read', async () => {
    db.error = { message: 'down' };
    expect(await call('organiser')).toEqual({ status: 500, body: { error: 'load_failed' } });
  });
});
