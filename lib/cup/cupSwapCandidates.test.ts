// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#3174): who can be swapped into a match. The screens and the swap ask
 * the same function, so the rule is tested here. Who is a friend or a member has
 * its own suite (`getCupCandidatePlayers.test.ts`).
 */

type Person = { is_guest: boolean; guest_created_by?: string | null; deleted_at: string | null; profile_completed_at: string | null };
let signedUp: { user_id: string; team_number: number | null; users: Person & { name: string; nickname: null } }[];
let participantsError: { message: string } | null;
let blocks: { blocker_id: string; blocked_id: string }[];

const admin = createAdminClientMock({
  respond: (op) => {
    if (op.table === 'tournament_participants') return { data: signedUp, error: participantsError };
    if (op.table === 'user_blocks') return { data: blocks };
    throw new Error(`does not read ${op.table}`);
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin.client }));

const people = vi.fn();
vi.mock('./getCupCandidatePlayers', () => ({ getCupCandidatePlayers: (...args: unknown[]) => people(...args) }));

import { getCupSwapCandidates } from './cupSwapCandidates';

const row = (user_id: string, name: string, over: Partial<Person> = {}) => ({
  user_id,
  team_number: null as number | null,
  users: { name, nickname: null, is_guest: false, deleted_at: null, profile_completed_at: '2026-12-01', ...over },
});
const names = async (groupId: string | null = null) => (await list(groupId)).map((person) => person.displayName);
const list = (groupId: string | null = null) =>
    getCupSwapCandidates('caller' as never, admin.client as never, {
      tournamentId: 'cup',
      groupId,
      userId: 'kari',
      isAdmin: false,
      unknownLabel: 'Ukjent spiller',
    });

beforeEach(() => {
  admin.reset();
  signedUp = [row('selma', 'Selma'), row('jon', 'Jon', { is_guest: true })];
  participantsError = null;
  blocks = [];
  people.mockResolvedValue([{ id: 'per', displayName: 'Per', hcpIndex: 10, gender: 'mens' }]);
});

describe('getCupSwapCandidates', () => {
  it('a personal cup: friends, and everyone on the cup’s list, friend or not', async () => {
    expect(await names()).toEqual(['Per', 'Selma', 'Jon']);
    expect(people).toHaveBeenCalledWith('caller', {
      groupId: null,
      userId: 'kari',
      isAdmin: false,
      unknownLabel: 'Ukjent spiller',
    });
  });

  it('a club cup: the members and the guests, never someone on the list who has left the club', async () => {
    expect(await names('club')).toEqual(['Per', 'Jon']);
  });

  it('a club cup: a guest who took over the account after they came on the list', async () => {
    signedUp = [row('jon', 'Jon', { guest_created_by: 'kari' })];
    expect(await names('club')).toEqual(['Per', 'Jon']);
  });

  it('someone who is both a friend and on the list stands there once', async () => {
    signedUp = [row('per', 'Per')];
    expect(await names()).toEqual(['Per']);
  });

  it('the team someone has on the list comes along, friend or not', async () => {
    signedUp = [{ ...row('per', 'Per'), team_number: 1 }, { ...row('even', 'Even'), team_number: 2 }, row('selma', 'Selma')];
    expect((await list()).map((person) => [person.displayName, person.team])).toEqual([['Per', 1], ['Even', 2], ['Selma', undefined]]);
  });

  it.each([
    ['has not finished the profile', { profile_completed_at: null }],
    ['has deleted the account', { deleted_at: '2026-12-02' }],
  ])('leaves out a signed-up player who %s', async (_what, over) => {
    signedUp = [row('selma', 'Selma', over)];
    expect(await names()).toEqual(['Per']);
  });

  it.each([
    ['the organiser has blocked', { blocker_id: 'kari', blocked_id: 'selma' }],
    ['who has blocked the organiser', { blocker_id: 'selma', blocked_id: 'kari' }],
  ])('leaves out a signed-up player %s', async (_what, block) => {
    blocks = [block];
    expect(await names()).toEqual(['Per', 'Jon']);
  });

  it('a read that fails is an error, not a shorter list', async () => {
    participantsError = { message: 'boom' };
    await expect(names()).rejects.toThrow('boom');
  });
});
