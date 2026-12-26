import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthRetryableFetchError } from '@supabase/supabase-js';

const getSession = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getBrowserClient: () => ({ auth: { getSession } }) }));

import { currentDeviceUserId, signedInUserId } from './currentUser';

const answer = (session: object | null, error: unknown = null) => ({ data: { session }, error });

describe('who is signed in on this phone', () => {
  beforeEach(() => {
    getSession.mockReset();
  });

  it.each([
    ['a session', async () => answer({ user: { id: 'me' } }), 'me', 'me'],
    ['no session', async () => answer(null), null, null],
    // The access token ran out where there is no network. The session is still stored.
    ['a token that could not be refreshed without network', async () => answer(null, new AuthRetryableFetchError('Failed to fetch', 0)), undefined, null],
    ['no answer', async () => { throw new Error('lock'); }, undefined, null],
  ])('%s', async (_label, session, forNotices, forDrain) => {
    getSession.mockImplementation(session);
    expect(await signedInUserId()).toBe(forNotices);
    expect(await currentDeviceUserId()).toBe(forDrain);
  });
});
