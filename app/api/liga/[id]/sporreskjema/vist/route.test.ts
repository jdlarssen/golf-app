// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

// #3044 (Type A): the app asks to open the questionnaire by itself. Whether it
// may is `claimSurveyOpening`, tested in lib/league/surveyOpening.test.ts.
const ME = '11111111-1111-4111-8111-111111111111';
const LEAGUE = '44444444-4444-4444-8444-444444444444';

const fake = createAdminClientMock({
  tokens: { 'token-meg': ME },
  respond: () => {
    throw new Error('ruta leser ikke selv');
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
const claim = vi.hoisted(() => vi.fn());
vi.mock('@/lib/league/surveyOpening', () => ({ claimSurveyOpening: claim }));

import { NextRequest } from 'next/server';
import { POST } from './route';

async function call(token?: string, id = LEAGUE) {
  const request = new NextRequest(`http://localhost/api/liga/${id}/sporreskjema/vist`, {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  const res = await POST(request, { params: Promise.resolve({ id }) });
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  claim.mockReset().mockResolvedValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/liga/[id]/sporreskjema/vist', () => {
  it.each([true, false])('answers open: %s, for the player in the token', async (open) => {
    claim.mockResolvedValue(open);
    expect(await call('token-meg')).toEqual({ status: 200, body: { open } });
    expect(claim).toHaveBeenCalledExactlyOnceWith(fake.client, ME, LEAGUE);
  });

  it('401 without a token, 404 for an id that is no uuid, and nothing is claimed', async () => {
    expect(await call()).toEqual({ status: 401, body: { error: 'unauthorized' } });
    expect(await call('token-meg', 'liga-1')).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(claim).not.toHaveBeenCalled();
  });

  it('500 when it could not be saved', async () => {
    claim.mockRejectedValue(new Error('boom'));
    expect(await call('token-meg')).toEqual({ status: 500, body: { error: 'save_failed' } });
  });
});
