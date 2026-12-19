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
} from './testing/guestResultDb';

/**
 * Type A (#3138): who may send a guest's result. The rule's one home is
 * `guestClaimAccess.ts`; the real `gameOrganiserAccess` and `readBroughtGuests`
 * run against the recorded double. Only the simulator-league lookup is stubbed.
 */

let db: GuestResultDb;
let simulator = false;
const fake = createAdminClientMock({ respond: (op) => respondFrom(db, op) });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
vi.mock('@/lib/league/leagueFlight', () => ({
  readSimulatorLeagueFlight: async () => (simulator ? { isSimulator: true } : null),
}));

import { canSendGuestResult, guestClaimScope } from './guestClaimAccess';

async function may(actor: string, guest: string) {
  return canSendGuestResult(await guestClaimScope(actor, GAME_ID), guest);
}

beforeEach(() => {
  db = freshDb();
  simulator = false;
  fake.reset();
});

describe('canSendGuestResult', () => {
  it('admin may send for every guest', async () => {
    expect(await may(ADMIN, GUEST_HOST)).toBe(true);
    expect(await may(ADMIN, GUEST_ORGANISER)).toBe(true);
  });

  it('the organiser may send for every guest', async () => {
    expect(await may(ORGANISER, GUEST_HOST)).toBe(true);
    expect(await may(ORGANISER, GUEST_TEAM)).toBe(true);
    expect(await may(ORGANISER, GUEST_ORGANISER)).toBe(true);
  });

  it('the host may send for the guest they brought', async () => {
    expect(await may(HOST, GUEST_HOST)).toBe(true);
  });

  it('a captain may send for a guest on the team', async () => {
    expect(await may(CAPTAIN, GUEST_TEAM)).toBe(true);
  });

  it('a host may not send for another guest in the same round', async () => {
    expect(await may(HOST, GUEST_TEAM)).toBe(false);
    expect(await may(HOST, GUEST_ORGANISER)).toBe(false);
    expect(await may(CAPTAIN, GUEST_HOST)).toBe(false);
  });

  it('a player without a guest may not send', async () => {
    expect(await guestClaimScope(PLAYER, GAME_ID)).toEqual({ kind: 'none' });
    expect(await may(PLAYER, GUEST_HOST)).toBe(false);
  });

  it('the creator of a simulator-league flight is not the organiser (#2688)', async () => {
    db.game = { ...db.game!, created_by: PLAYER, league_round_id: 'round-1' };
    simulator = true;
    expect(await may(PLAYER, GUEST_HOST)).toBe(false);
    // An ordinary league flight keeps its creator as organiser.
    simulator = false;
    expect(await may(PLAYER, GUEST_HOST)).toBe(true);
  });

  it('a sign-up row that is not approved does not count', async () => {
    db.requests = db.requests.map((r) => (r.user_id === GUEST_HOST ? { ...r, status: 'pending' } : r));
    expect(await may(HOST, GUEST_HOST)).toBe(false);
  });

  it('an unknown round is unknown for everyone, also admin', async () => {
    db.game = null;
    expect(await guestClaimScope(ADMIN, GAME_ID)).toEqual({ kind: 'game_not_found' });
    expect(await guestClaimScope(HOST, GAME_ID)).toEqual({ kind: 'game_not_found' });
  });

  it('a failed host read is never read as «no guests» (#1445)', async () => {
    db.failRequests = true;
    expect(await guestClaimScope(HOST, GAME_ID)).toEqual({ kind: 'read_failed' });
    expect(await may(HOST, GUEST_HOST)).toBe(false);
  });
});
