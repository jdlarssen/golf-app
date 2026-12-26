// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createAdminClientMock,
  type QueryOp,
  type QueryResponse,
} from '@/lib/supabase/testing/adminClientMock';

/**
 * Type C (#3174): who gets the matches on a round card, and what they get. The
 * right to see the card is asked as the caller (games-RLS); the matches come
 * from the admin client, since a player may not read a group mate's match.
 */

const CARD = '00000000-0000-4000-8000-0000000000ca';

const { asAdmin, asCaller } = vi.hoisted(() => ({
  asAdmin: { respond: null as null | ((op: unknown) => unknown) },
  asCaller: { card: null as null | { tournament_id: string | null; is_round_card: boolean } },
}));

const admin = createAdminClientMock({
  tokens: { token: 'selma' },
  respond: (op) => asAdmin.respond!(op) as QueryResponse,
});
const caller = createAdminClientMock({ respond: () => ({ data: asCaller.card }) });

vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin.client }));
vi.mock('@/lib/api/appAuth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/appAuth')>()),
  callerScopedClient: () => caller.client,
}));

import { NextRequest } from 'next/server';
import { GET } from './route';

async function call(token?: string, id = CARD) {
  const res = await GET(
    new NextRequest(`http://localhost/api/games/${id}/round-matches`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: res.status, body: await res.json() };
}

const match = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  tournament_match_label: `Singel ${id}`,
  game_mode: 'singles_matchplay',
  mode_config: { kind: 'singles_matchplay' },
  hole_from: 4,
  hole_to: 6,
  status: 'active',
  score_visibility: 'live',
  cup_win_points: null,
  cup_tie_points: null,
  scheduled_tee_off_at: '2026-12-01T10:00:00Z',
  ...over,
});

beforeEach(() => {
  admin.reset();
  caller.reset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  asCaller.card = { tournament_id: 'cup', is_round_card: true };
  asAdmin.respond = (raw) => {
    const op = raw as QueryOp;
    if (op.table === 'tournaments') return { data: { name: 'Vårcupen', team_1_name: 'Furu', team_2_name: 'Gran', win_points: 1, tie_points: 0.5 } };
    if (op.table === 'games') {
      return { data: [match('m1'), match('m2', { cup_win_points: 2, cup_tie_points: 1 })] };
    }
    return {
      data: ['m1', 'm2'].flatMap((game_id) => [
        { game_id, user_id: 'aksel', team_number: 1, course_handicap: 12, raw_course_handicap: '11.6', tee_gender: 'mens', withdrawn_at: null },
        { game_id, user_id: 'even', team_number: 2, course_handicap: null, raw_course_handicap: null, tee_gender: 'mens', withdrawn_at: null },
      ]),
    };
  };
});

describe('GET /api/games/[id]/round-matches', () => {
  it('gives every match on the card, the caller\'s own or not, with the cup\'s points filled in', async () => {
    const { status, body } = await call('token');
    expect(status).toBe(200);
    expect(body.cupName).toBe('Vårcupen');
    expect(body.teamNames).toEqual({ 1: 'Furu', 2: 'Gran' });
    expect(body.matches).toHaveLength(2);
    expect(body.matches[0]).toMatchObject({ id: 'm1', label: 'Singel m1', holes: { from: 4, to: 6 }, winPoints: 1, tiePoints: 0.5 });
    expect(body.matches[1]).toMatchObject({ id: 'm2', winPoints: 2, tiePoints: 1 });
    // A handicap that is not set stays unset: 0 would read as «gets no strokes».
    expect(body.matches[0].players).toMatchObject([
      { userId: 'aksel', team: 1, courseHandicap: 12, rawCourseHandicap: 11.6 },
      { userId: 'even', team: 2, courseHandicap: null, rawCourseHandicap: null },
    ]);
    // The empty holes of a hidden match would tell the players how it stands.
    expect(JSON.stringify(body)).not.toMatch(/undecided/i);
  });

  it('says who withdrew and who gets the points of a match that never starts', async () => {
    const answer = asAdmin.respond!;
    asAdmin.respond = (raw) => {
      const op = raw as QueryOp;
      if (op.table === 'games') {
        return {
          data: [
            match('m1', { status: 'scheduled' }),
            match('m2'),
            match('m3', { status: 'scheduled', game_mode: 'fourball_matchplay' }),
          ],
        };
      }
      const res = answer(raw) as { data: Record<string, unknown>[] };
      if (op.table !== 'game_players') return res;
      // Ten minutes before tee-off: too late, so the other side wins.
      return {
        data: [
          ...res.data,
          ...['aksel', 'even', 'tuva'].map((user_id) => ({ ...res.data[1], game_id: 'm3', user_id, team_number: user_id === 'aksel' ? 1 : 2 })),
        ].map((row) => (row.user_id === 'even' ? { ...row, withdrawn_at: '2026-12-01T09:50:00Z' } : row)),
      };
    };
    const { body } = await call('token');
    expect(body.matches[0].withdrawal).toEqual({ winnerSide: 1, withdrawnUserIds: ['even'], playOnPending: false });
    // Under way when Even withdrew: played on as it stands.
    expect(body.matches[1].withdrawal).toBeNull();
    // Tuva can still play alone if the organiser says so.
    expect(body.matches[2].withdrawal).toEqual({ winnerSide: 1, withdrawnUserIds: ['even'], playOnPending: true });
  });

  it.each([
    ['a game the caller cannot see', null],
    ['a game that is no round card', { tournament_id: 'cup', is_round_card: false }],
  ])('%s is 404, and no match is read', async (_label, card) => {
    asCaller.card = card;
    expect(await call('token')).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(admin.ops).toEqual([]);
  });

  it('401 without a token, and nothing is read', async () => {
    expect(await call()).toEqual({ status: 401, body: { error: 'unauthorized' } });
    expect([...admin.ops, ...caller.ops]).toEqual([]);
  });
});
