// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/** Type A (#3174): when a guest from before is used again. The list is `app/api/games/guests`. */

let found: QueryResponse;
const fake = createAdminClientMock({ respond: () => found });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { canUseGuestAgain, myEarlierGuestsOrNull } from './myGuests';

const SAME = { name: 'Anna', hcp: '24,6', tee: 'D' };

beforeEach(() => {
  fake.reset();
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
