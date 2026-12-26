// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type C (#3044): the questionnaire from the app. What an answer may hold has
 * its own suite (`lib/league/survey.test.ts`), and what the database decides
 * another (`supabase/tests/league_surveys_rls_test.sql`). Here: who is let in,
 * that the player comes from the token only, and the status for each answer.
 */

const ME = '11111111-1111-4111-8111-111111111111';
const OUTSIDER = '99999999-9999-4999-8999-999999999999';
const LEAGUE_ID = '44444444-4444-4444-8444-444444444444';

let survey: { closes_at: string } | null;
let answered: boolean;
let account: { is_guest: boolean; deleted_at: string | null };
let failing: string | null;

const valueOf = (op: QueryOp, column: string) => op.filters.find((f) => f.column === column)?.value;

function respond(op: QueryOp): QueryResponse {
  if (failing === op.table) return { error: { message: 'connection reset' } };
  const mine = valueOf(op, 'league_id') === LEAGUE_ID && valueOf(op, 'user_id') === ME;
  if (op.table === 'league_players') return { data: mine ? { leagues: { name: 'Vinterligaen' }, users: account } : null };
  if (op.table === 'league_surveys') return { data: survey };
  if (op.table === 'league_survey_receipts') return { data: mine && answered ? { user_id: ME } : null };
  throw new Error(`ruta leser ikke ${op.table}`);
}

const fake = createAdminClientMock({ tokens: { 'token-meg': ME, 'token-fremmed': OUTSIDER }, respond });
const rpc = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({ ...fake.client, rpc }) }));

const { visited } = vi.hoisted(() => ({ visited: vi.fn() }));
vi.mock('@/lib/league/surveyOpening', () => ({ markSurveyVisited: visited }));
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (task: () => unknown) => void task(),
}));

import { NextRequest } from 'next/server';
import { GET, POST } from './route';

async function call(method: 'GET' | 'POST', token?: string, body?: unknown, id = LEAGUE_ID) {
  const request = new NextRequest(`http://localhost/api/liga/${id}/sporreskjema`, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const res = await (method === 'GET' ? GET : POST)(request, { params: Promise.resolve({ id }) });
  return { status: res.status, body: await res.json() };
}

const NOT_FOUND = { status: 404, body: { error: 'not_found' } };
const UNAUTHORIZED = { status: 401, body: { error: 'unauthorized' } };
const OPEN = '2099-04-11T21:59:00+00:00';

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fake.reset();
  survey = { closes_at: OPEN };
  answered = false;
  account = { is_guest: false, deleted_at: null };
  failing = null;
  rpc.mockResolvedValue({ data: 'saved', error: null });
});

describe('GET /api/liga/[id]/sporreskjema', () => {
  it('open, answered and closed', async () => {
    const states = [await call('GET', 'token-meg')];
    answered = true;
    states.push(await call('GET', 'token-meg'));
    answered = false;
    survey = { closes_at: '2020-01-01T00:00:00Z' };
    states.push(await call('GET', 'token-meg'));
    expect(states).toEqual([
      { status: 200, body: { leagueName: 'Vinterligaen', state: 'open', closesAt: OPEN } },
      { status: 200, body: { leagueName: 'Vinterligaen', state: 'answered', closesAt: OPEN } },
      { status: 200, body: { leagueName: 'Vinterligaen', state: 'closed', closesAt: '2020-01-01T00:00:00Z' } },
    ]);
  });

  it('one that is open has been opened by the player, so it will not open by itself later', async () => {
    await call('GET', 'token-meg');
    expect(visited).toHaveBeenCalledExactlyOnceWith(expect.anything(), ME, LEAGUE_ID);
    visited.mockClear();
    answered = true;
    await call('GET', 'token-meg');
    answered = false;
    survey = { closes_at: '2020-01-01T00:00:00Z' };
    await call('GET', 'token-meg');
    expect(visited).not.toHaveBeenCalled();
  });

  it('someone outside the league gets 404, and the questionnaire is never read', async () => {
    expect(await call('GET', 'token-fremmed')).toEqual(NOT_FOUND);
    expect(fake.ops.map((op) => op.table)).toEqual(['league_players']);
  });

  it.each([
    ['a deleted account', { is_guest: false, deleted_at: '2027-04-02T10:00:00Z' }],
    ['a guest', { is_guest: true, deleted_at: null }],
  ])('%s gets 404, like the answer they would send', async (_name, who) => {
    account = who;
    expect(await call('GET', 'token-meg')).toEqual(NOT_FOUND);
  });

  it('404 before it has been sent, and for an id that is no uuid; 401 without a token', async () => {
    survey = null;
    expect(await call('GET', 'token-meg')).toEqual(NOT_FOUND);
    expect(await call('GET', 'token-meg', undefined, 'liga-1')).toEqual(NOT_FOUND);
    expect(await call('GET')).toEqual(UNAUTHORIZED);
  });

  it.each(['league_players', 'league_surveys', 'league_survey_receipts'])('a failed read of %s is 500', async (table) => {
    failing = table;
    expect(await call('GET', 'token-meg')).toEqual({ status: 500, body: { error: 'load_failed' } });
  });
});

describe('POST /api/liga/[id]/sporreskjema', () => {
  const answers = { league_satisfaction: 4 };

  it('saves for the player in the token, whoever the body names', async () => {
    const res = await call('POST', 'token-meg', { answers, user_id: OUTSIDER, league_id: 'x' });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('submit_league_survey', {
      p_league_id: LEAGUE_ID,
      p_user_id: ME,
      p_answers: answers,
    });
  });

  it.each([
    ['already_answered', 409, 'already_answered'],
    ['closed', 409, 'closed'],
    ['not_participant', 404, 'not_found'],
    ['something_new', 500, 'save_failed'],
  ])('%s from the database is %i %s', async (data, status, error) => {
    rpc.mockResolvedValue({ data, error: null });
    expect(await call('POST', 'token-meg', { answers })).toEqual({ status, body: { error } });
  });

  it.each([
    ['no answer to the first question', { answers: {} }, 'required_missing'],
    ['a value outside the scale', { answers: { league_satisfaction: 6 } }, 'invalid'],
    ['no answers', {}, 'invalid'],
    ['a body that is not JSON', 'hei', 'invalid'],
  ])('%s is 400, and nothing is saved', async (_name, body, error) => {
    expect(await call('POST', 'token-meg', body)).toEqual({ status: 400, body: { error } });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('401 without a token, 404 for an id that is no uuid, and nothing is saved', async () => {
    expect(await call('POST', undefined, { answers })).toEqual(UNAUTHORIZED);
    expect(await call('POST', 'token-meg', { answers }, 'liga-1')).toEqual(NOT_FOUND);
    expect(rpc).not.toHaveBeenCalled();
  });
});
