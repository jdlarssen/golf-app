// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAdminClientMock, type QueryOp } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A: what a try finds when its round is already there. The round and the
 * roster are as the database gives them back: another time format, and JSON with
 * its keys in another order.
 */

const ID = '22222222-2222-4222-8222-222222222222';
const ME = '11111111-1111-4111-8111-111111111111';

const player = (user_id: string, over: Record<string, unknown> = {}) => ({
  game_id: ID, user_id, team_number: null, flight_number: 1, tee_gender: 'mens', tee_box_id: null,
  course_handicap: null, accepted_at: null, ...over,
});
const OLA = player('ola');
const PER = player('per');
const GUEST = player('guest');

const FIELDS = {
  name: 'Lørdagsrunden',
  status: 'scheduled' as const,
  game_mode: 'stableford',
  mode_config: { team_size: 1, kind: 'x', gone: undefined },
  scheduled_tee_off_at: '2027-05-01T08:00:00.000Z',
  signup_deadline: null,
  started_at: null,
  created_by: ME,
};

let round: Record<string, unknown> | null;
let roster: Record<string, unknown>[];
let fail: string | null;
const fake = createAdminClientMock({
  respond: (op: QueryOp) => {
    if (fail === op.table) return { data: null, error: { message: 'down' } };
    if (op.table === 'games') return { data: round };
    if (op.table === 'game_players') return { data: roster };
    throw new Error(`unexpected ${op.table}`);
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { earlierRound } from './earlierRound';

const look = (over: Partial<Parameters<typeof earlierRound>[0]> = {}) =>
  earlierRound({
    id: ID, userId: ME, fields: FIELDS, regular: [OLA, PER], guests: [GUEST], teeOffNow: false, othersMayJoin: false, ...over,
  } as Parameters<typeof earlierRound>[0]);

beforeEach(() => {
  fake.reset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fail = null;
  round = {
    ...FIELDS, id: ID, short_id: 'abc',
    mode_config: { kind: 'x', team_size: 1 },
    scheduled_tee_off_at: '2027-05-01T08:00:00+00:00',
  };
  roster = [OLA, PER, GUEST].map((p) => ({ ...p, accepted_at: '2027-04-01T00:00:00+00:00' }));
});

describe('earlierRound', () => {
  it('the same round with the same players: nothing is missing', async () => {
    expect(await look()).toEqual({ kind: 'same', regular: [], guests: [] });
  });

  it('the first try got no further than the round: the whole roster is missing', async () => {
    roster = [];
    expect(await look()).toEqual({ kind: 'same', regular: [OLA, PER], guests: [GUEST] });
  });

  it('the first try got no further than the players with an account: the guests are missing', async () => {
    roster = [OLA, PER];
    expect(await look()).toEqual({ kind: 'same', regular: [], guests: [GUEST] });
  });

  it.each([
    ['another name', { name: 'Søndagsrunden' }],
    ['another tee-off', { scheduled_tee_off_at: '2027-05-02T08:00:00.000Z' }],
    ['another rule', { mode_config: { team_size: 2, kind: 'x' } }],
    ['a deadline', { signup_deadline: '2027-04-30T08:00:00.000Z' }],
  ])('%s: the round is another one', async (_label, change) => {
    expect(await look({ fields: { ...FIELDS, ...change } as never })).toEqual({ kind: 'differs' });
  });

  it.each([
    ['a player moved to another flight', [OLA, player('per', { flight_number: 2 })]],
    ['a player swapped', [OLA, player('kari')]],
    ['a player added', [OLA, PER, player('kari')]],
    ['a player taken out', [OLA]],
  ])('%s: the round is another one', async (_label, regular) => {
    expect(await look({ regular: regular as never })).toEqual({ kind: 'differs' });
  });

  it('more players than the form has are fine when others can join on their own', async () => {
    roster.push(player('invited-by-mail'));
    expect(await look()).toEqual({ kind: 'differs' });
    expect(await look({ othersMayJoin: true })).toEqual({ kind: 'same', regular: [], guests: [] });
  });

  it('tee-off «Nå»: the moment of the first try stands', async () => {
    const fields = { ...FIELDS, scheduled_tee_off_at: '2027-05-01T08:00:20.000Z' } as never;
    expect(await look({ fields })).toEqual({ kind: 'differs' });
    expect(await look({ fields, teeOffNow: true })).toMatchObject({ kind: 'same' });
  });

  it.each(['active', 'finished'])('a round that is %s is left as it is, with or without players', async (status) => {
    round = { ...round, status, started_at: '2027-05-01T08:00:00+00:00' };
    expect(await look()).toEqual({ kind: 'started' });
    roster = [];
    expect(await look()).toEqual({ kind: 'started' });
    expect(await look({ fields: { ...FIELDS, name: 'Ny' } as never })).toEqual({ kind: 'differs' });
  });

  it('a draft is not the round you publish, and the other way round', async () => {
    round = { ...round, status: 'draft' };
    expect(await look()).toEqual({ kind: 'differs' });
    round = { ...round, status: 'active' };
    expect(await look({ fields: { ...FIELDS, status: 'draft' } as never })).toEqual({ kind: 'differs' });
  });

  it('a round that is not yours, or a failed read: the id cannot be used', async () => {
    round = null;
    expect(await look()).toEqual({ kind: 'unusable' });
    expect(fake.ops.find((op) => op.table === 'games')?.filters).toContainEqual({ op: 'eq', column: 'created_by', value: ME });
    round = { ...FIELDS, id: ID };
    fail = 'game_players';
    expect(await look()).toEqual({ kind: 'unusable' });
  });

  it('writes nothing', async () => {
    await look();
    expect(fake.ops.every((op) => op.kind === 'select')).toBe(true);
  });
});
