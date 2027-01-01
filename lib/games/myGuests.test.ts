// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/** Type A (#3174): when a guest from before is used again. The list is `app/api/games/guests`. */

let found: QueryResponse;
let inGame: Record<string, QueryResponse> = {};
const fake = createAdminClientMock({ respond: (op) => inGame[op.table] ?? found });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { canUseGuestAgain, guestsToBring, myEarlierGuestsOrNull } from './myGuests';

const SAME = { name: 'Anna', hcp: '24,6', tee: 'D' };

beforeEach(() => {
  fake.reset();
  inGame = {};
  found = { data: { name: 'Anna', hcp_index: '24.6', gender: 'ladies', level: 'normal' } };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('canUseGuestAgain', () => {
  it('the organiser’s own guest, still a guest, with nothing changed', async () => {
    expect(await canUseGuestAgain('arrangør', 'anna', SAME)).toBe(true);
    expect(fake.ops[0].filters).toEqual([
      { op: 'eq', column: 'id', value: 'anna' },
      { op: 'eq', column: 'guest_created_by', value: 'arrangør' },
      { op: 'eq', column: 'is_guest', value: true },
      { op: 'is', column: 'deleted_at', value: null },
    ]);
  });

  it.each([
    ['another name', { ...SAME, name: 'Anne' }],
    ['another handicap', { ...SAME, hcp: '24,5' }],
    ['another tee', { ...SAME, tee: 'M' }],
  ])('%s: not the same guest', async (_what, raw) => {
    expect(await canUseGuestAgain('arrangør', 'anna', raw)).toBe(false);
  });

  it.each([
    ['no such guest of theirs', { data: null }],
    ['a failed read', { data: null, error: { message: 'boom' } }],
  ])('%s: a new guest is made', async (_what, answer) => {
    found = answer;
    expect(await canUseGuestAgain('arrangør', 'anna', SAME)).toBe(false);
  });
});

describe('myEarlierGuestsOrNull', () => {
  it('a failed read is not an empty list', async () => {
    found = { data: null, error: { message: 'boom' } };
    expect(await myEarlierGuestsOrNull('arrangør')).toBeNull();
    found = { data: [] };
    expect(await myEarlierGuestsOrNull('arrangør')).toEqual([]);
  });
});

// «Ta med en gjest»: the page sends the browser only those who can be brought.
describe('guestsToBring', () => {
  const guest = (id: string, name: string) => ({
    id,
    name,
    hcp_index: 9,
    gender: 'mens',
    level: 'normal',
    game_players: [{ games: { id: `round-${id}`, created_at: '2026-10-01T10:00:00Z' } }],
    tournament_participants: [],
  });
  const names = (list: { name: string }[] | null) => list?.map(({ name }) => name);

  beforeEach(() => {
    found = { data: [guest('anna', 'Anna'), guest('bo', 'Bo'), guest('cato', 'Cato'), guest('dina', 'Dina')] };
    inGame = { game_players: { data: [] }, game_registration_requests: { data: [] } };
  });

  it('the player’s own guests, all of them when the round has none', async () => {
    expect(names(await guestsToBring('spiller', 'runde'))).toEqual(['Anna', 'Bo', 'Cato', 'Dina']);
    expect(fake.ops.find((op) => op.table === 'users')!.filters).toContainEqual({
      op: 'eq',
      column: 'guest_created_by',
      value: 'spiller',
    });
  });

  it('not one on the roster, nor one the player has brought to this round before', async () => {
    inGame = {
      game_players: { data: [{ user_id: 'anna', users: { name: 'Anna' } }, { user_id: 'x', users: { name: 'Bo' } }] },
      game_registration_requests: { data: [{ user_id: 'cato', users: { name: 'Cato' } }] },
    };
    expect(names(await guestsToBring('spiller', 'runde'))).toEqual(['Dina']);
    // A guest who has withdrawn has a row too, so no status is asked for.
    expect(fake.ops.find((op) => op.table === 'game_players')!.filters).toEqual([
      { op: 'eq', column: 'game_id', value: 'runde' },
    ]);
    expect(fake.ops.find((op) => op.table === 'game_registration_requests')!.filters).toEqual([
      { op: 'eq', column: 'game_id', value: 'runde' },
      { op: 'eq', column: 'brought_by_user_id', value: 'spiller' },
    ]);
  });

  it.each(['users', 'game_players', 'game_registration_requests'])('a failed read of %s is not an empty list', async (table) => {
    inGame[table] = { data: null, error: { message: 'boom' } };
    expect(await guestsToBring('spiller', 'runde')).toBeNull();
  });
});
