// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import {
  ADMIN,
  CAPTAIN,
  freshDb,
  GAME_ID,
  GUEST_HOST,
  GUEST_ORGANISER,
  GUEST_TEAM,
  HOST,
  ORGANISER,
  PLAYER,
  respondFrom,
  type GuestResultDb,
} from '@/lib/games/testing/guestResultDb';

/**
 * Type A (#3138): the app's «Send resultatet til gjesten». The route, the core
 * (`lib/games/sendGuestResult.ts`) and the rule (`guestClaimAccess.ts`) are the
 * real ones. Stubbed: the flip (`claimGuestEmail` needs GoTrue's admin API,
 * and has its own suite), the mail, the rate-limit RPC and the cache.
 */

let db: GuestResultDb;
const tokens = {
  'token-organiser': ORGANISER,
  'token-admin': ADMIN,
  'token-host': HOST,
  'token-captain': CAPTAIN,
  'token-player': PLAYER,
};
const fake = createAdminClientMock({ tokens, respond: (op) => respondFrom(db, op) });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
vi.mock('@/lib/league/leagueFlight', () => ({ readSimulatorLeagueFlight: async () => null }));

const rate = { allowed: true };
vi.mock('@/lib/admin/rateLimit', () => ({
  consumeAdminInviteRateLimit: async () => rate.allowed,
  getClientIp: async () => '203.0.113.7',
}));

const claimGuestEmailMock = vi.fn();
vi.mock('@/lib/games/claimGuestResult', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/games/claimGuestResult')>()),
  claimGuestEmail: (...args: unknown[]) => claimGuestEmailMock(...args),
}));

const mailMock = vi.fn();
vi.mock('@/lib/mail/guestClaimNotification', () => ({
  sendGuestClaimNotification: (...args: unknown[]) => mailMock(...args),
}));
const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag: (...args: unknown[]) => revalidateTagMock(...args) }));

import { NextRequest } from 'next/server';
import { GET, POST } from './route';

const ctx = { params: Promise.resolve({ id: GAME_ID }) };
const URL = `http://localhost/api/games/${GAME_ID}/guest-result`;

function post(token: string | null, body: unknown = { guest_user_id: GUEST_HOST, email: 'gina@example.com' }) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return POST(new NextRequest(URL, { method: 'POST', headers, body: JSON.stringify(body) }), ctx);
}

function get(token: string | null) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  return GET(new NextRequest(URL, { headers }), ctx);
}

async function guestIds(token: string): Promise<string[]> {
  const res = await get(token);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { guests: { user_id: string }[] };
  return body.guests.map((g) => g.user_id).sort();
}

beforeEach(() => {
  db = freshDb();
  rate.allowed = true;
  fake.reset();
  claimGuestEmailMock.mockReset().mockResolvedValue({ ok: true, guestName: 'Gina Gjest', alreadyClaimed: false });
  mailMock.mockReset().mockResolvedValue(undefined);
  revalidateTagMock.mockReset();
});

describe('POST /api/games/[id]/guest-result', () => {
  it('401 without a token, and nothing is read', async () => {
    const res = await post(null);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
    expect(fake.ops).toEqual([]);
  });

  it('the host sends for their guest: the flip, an invitation by the host, the mail', async () => {
    const res = await post('token-host');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent_to: 'gina@example.com', mail: 'sent' });
    expect(claimGuestEmailMock).toHaveBeenCalledWith({
      gameId: GAME_ID,
      guestUserId: GUEST_HOST,
      email: 'gina@example.com',
    });
    expect(db.invitations).toEqual([
      expect.objectContaining({ email: 'gina@example.com', invited_by: HOST, game_id: GAME_ID }),
    ]);
    expect(mailMock).toHaveBeenCalledWith({
      to: 'gina@example.com',
      guestFirstName: 'Gina',
      invitedByName: 'Vera Vert',
      gameName: 'Julecupen',
    });
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it('a captain sends for a guest on the team', async () => {
    const res = await post('token-captain', { guest_user_id: GUEST_TEAM, email: 'tor@example.org' });
    expect(res.status).toBe(200);
  });

  it('403 forbidden for a player who is no host, and nothing is written', async () => {
    const res = await post('token-player');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden' });
    expect(claimGuestEmailMock).not.toHaveBeenCalled();
    expect(db.invitations).toEqual([]);
  });

  it('403 forbidden for a host sending for someone else’s guest', async () => {
    const res = await post('token-host', { guest_user_id: GUEST_ORGANISER, email: 'ole@example.com' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden' });
    expect(claimGuestEmailMock).not.toHaveBeenCalled();
  });

  describe('the one who added the guest sends the result', () => {
    const ELSEWHERE = { id: 'another-round', created_by: PLAYER, source_game_id: null, tournament_id: null };
    const gina = { guest_user_id: GUEST_HOST, email: 'gina@example.com' };

    it('403 guest_claim_not_maker for an organiser when the guest is also in another organiser’s round', async () => {
      db.otherRounds = { [GUEST_HOST]: [ELSEWHERE] };
      const res = await post('token-organiser', gina);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'guest_claim_not_maker' });
      expect(claimGuestEmailMock).not.toHaveBeenCalled();
      expect(mailMock).not.toHaveBeenCalled();
    });

    it.each([
      ['the one who added the guest', 'token-host', [ELSEWHERE]],
      ['an admin', 'token-admin', [ELSEWHERE]],
      ['an organiser, for a guest in this round only', 'token-organiser', []],
      ['an organiser, for a guest in their own rounds', 'token-organiser', [{ ...ELSEWHERE, created_by: ORGANISER }]],
      ['an organiser, for the matches of this round', 'token-organiser', [{ ...ELSEWHERE, source_game_id: GAME_ID }]],
    ])('%s sends', async (_who, token, rounds) => {
      db.otherRounds = { [GUEST_HOST]: rounds };
      expect((await post(token, gina)).status).toBe(200);
    });

    // Three organisers: the host added the guest, and the rounds have one each.
    it.each([
      ['in the same cup: the organiser of this round sends', 'cup', 200],
      ['in another cup: the one who added the guest sends', 'another-cup', 403],
    ])('the other round is %s', async (_what, tournament_id, status) => {
      db.game = { ...db.game!, tournament_id: 'cup' };
      db.otherRounds = { [GUEST_HOST]: [{ ...ELSEWHERE, tournament_id }] };
      expect((await post('token-organiser', gina)).status).toBe(status);
    });

    it('500 when the rounds cannot be read', async () => {
      db.failRounds = true;
      const res = await post('token-organiser', gina);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'guest_claim_failed' });
      expect(claimGuestEmailMock).not.toHaveBeenCalled();
    });
  });

  // #3174: the matches of a cup round read the group's scorecard, with the same
  // players. One mail per guest, from the scorecard.
  it('a match that reads another round’s scorecard offers no guests and sends nothing', async () => {
    db.game = { ...db.game!, source_game_id: 'rundekortet' };
    expect(await guestIds('token-organiser')).toEqual([]);
    const res = await post('token-organiser');
    expect(res.status).toBe(404);
    expect(claimGuestEmailMock).not.toHaveBeenCalled();
    expect(mailMock).not.toHaveBeenCalled();
  });

  it('409 guest_claim_not_finished on an active round', async () => {
    db.game = { ...db.game!, status: 'active' };
    const res = await post('token-organiser');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'guest_claim_not_finished' });
    expect(claimGuestEmailMock).not.toHaveBeenCalled();
  });

  it('409 guest_email_taken for an address with an account', async () => {
    claimGuestEmailMock.mockResolvedValue({ ok: false, error: 'guest_email_taken' });
    const res = await post('token-host');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'guest_email_taken' });
    expect(mailMock).not.toHaveBeenCalled();
    expect(db.invitations).toEqual([]);
  });

  it('400 disposable_email for a disposable domain sent by a host; admin is exempt', async () => {
    const body = { guest_user_id: GUEST_HOST, email: 'x@mailinator.com' };
    const res = await post('token-host', body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'disposable_email' });
    expect(claimGuestEmailMock).not.toHaveBeenCalled();

    expect((await post('token-admin', body)).status).toBe(200);
  });

  it('400 guest_claim_invalid_email for an address without @ or the placeholder domain', async () => {
    for (const email of ['gina.example.com', 'gjest+9@guest.tornygolf.no']) {
      const res = await post('token-host', { guest_user_id: GUEST_HOST, email });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'guest_claim_invalid_email' });
    }
  });

  it('400 invalid_body when the body is not the wire', async () => {
    for (const body of [null, {}, { guest_user_id: GUEST_HOST }, { guest_user_id: 7, email: 'gina@example.com' }]) {
      const res = await post('token-host', body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_body' });
    }
  });

  it('429 over the cap, before the flip', async () => {
    rate.allowed = false;
    const res = await post('token-host');
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'rate_limited' });
    expect(claimGuestEmailMock).not.toHaveBeenCalled();
  });

  it('404 for an unknown round', async () => {
    db.game = null;
    const res = await post('token-admin');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  it('a failed mail keeps the flip and says so', async () => {
    mailMock.mockRejectedValue(new Error('resend down'));
    const res = await post('token-host');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent_to: 'gina@example.com', mail: 'failed' });
    expect(revalidateTagMock).toHaveBeenCalled();
  });

  it('a failed host read is a 500, not a «forbidden»', async () => {
    db.failRequests = true;
    const res = await post('token-host');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'guest_claim_failed' });
  });
});

describe('GET /api/games/[id]/guest-result', () => {
  it('401 without a token', async () => {
    expect((await get(null)).status).toBe(401);
  });

  it('the host gets only their own guest, with the placeholder as null', async () => {
    const res = await get('token-host');
    expect(await res.json()).toEqual({
      guests: [{ user_id: GUEST_HOST, name: 'Gina Gjest', sent_to: null }],
    });
  });

  it('the captain gets the team guest, with the address the result went to', async () => {
    const res = await get('token-captain');
    expect(await res.json()).toEqual({
      guests: [{ user_id: GUEST_TEAM, name: 'Tor Lagsgjest', sent_to: 'tor@example.com' }],
    });
  });

  it('the organiser and admin get every guest', async () => {
    const all = [GUEST_HOST, GUEST_TEAM, GUEST_ORGANISER].sort();
    expect(await guestIds('token-organiser')).toEqual(all);
    expect(await guestIds('token-admin')).toEqual(all);
  });

  it('the address is not shown to one who does not send for the guest', async () => {
    db.otherRounds = { [GUEST_TEAM]: [{ id: 'another-round', created_by: PLAYER, source_game_id: null, tournament_id: null }] };
    const sentTo = async (token: string) =>
      ((await (await get(token)).json()) as { guests: { user_id: string; sent_to: string | null }[] }).guests.find(
        (g) => g.user_id === GUEST_TEAM,
      )?.sent_to;
    expect(await sentTo('token-organiser')).toBeNull();
    expect(await sentTo('token-captain')).toBe('tor@example.com');
  });

  it('deleted guests are left out (#1012)', async () => {
    db.guests[GUEST_ORGANISER] = { ...db.guests[GUEST_ORGANISER], deleted_at: '2026-12-01T00:00:00Z' };
    expect(await guestIds('token-organiser')).toEqual([GUEST_HOST, GUEST_TEAM].sort());
  });

  it('[] for a player without a guest', async () => {
    expect(await guestIds('token-player')).toEqual([]);
  });

  it('[] on a round that is not finished, also for the organiser', async () => {
    db.game = { ...db.game!, status: 'active' };
    expect(await guestIds('token-organiser')).toEqual([]);
    expect(await guestIds('token-host')).toEqual([]);
  });

  it('404 for an unknown round', async () => {
    db.game = null;
    expect((await get('token-host')).status).toBe(404);
  });
});
