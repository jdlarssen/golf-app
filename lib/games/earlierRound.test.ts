// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
let invited: string[];
let fail: string | null;
const fake = createAdminClientMock({
  respond: (op: QueryOp) => {
    if (fail === op.table) return { data: null, error: { message: 'down' } };
    if (op.table === 'games') return { data: round };
    // Every account has the address «<id>@example.test», with a capital as some do.
    if (op.table === 'game_players') {
      const address = (id: string) => `${id[0].toUpperCase()}${id.slice(1)}@example.test`;
      return { data: roster.map((p) => ({ ...p, account: { email: address(p.user_id as string) } })) };
    }
    if (op.table === 'invitations') return { data: invited.map((email) => ({ email })) };
    throw new Error(`unexpected ${op.table}`);
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { earlierRound } from './earlierRound';

const look = (over: Partial<Parameters<typeof earlierRound>[0]> = {}) =>
  earlierRound({
    id: ID, userId: ME, fields: FIELDS, regular: [OLA, PER], guests: [GUEST], teeOffNow: false, emails: [], ...over,
  } as Parameters<typeof earlierRound>[0]);

/** Half a minute after the first try. */
const NOW = '2027-04-01T00:00:30Z';
afterEach(() => vi.useRealTimers());
beforeEach(() => {
  fake.reset();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fail = null;
  invited = [];
  round = {
    ...FIELDS, id: ID, short_id: 'abc',
    mode_config: { kind: 'x', team_size: 1 },
    scheduled_tee_off_at: '2027-05-01T08:00:00+00:00',
    created_at: '2027-04-01T00:00:00.123456+00:00',
  };
  roster = [OLA, PER, GUEST].map((p) => ({ ...p, accepted_at: '2027-04-01T00:00:00+00:00' }));
});

describe('earlierRound', () => {
  it('the same round with the same players: nothing is missing', async () => {
    expect(await look()).toEqual({ kind: 'same', regular: [], guests: [] });
  });

  describe('after ten minutes it is another try', () => {
    beforeEach(() => void vi.setSystemTime(new Date('2027-04-01T00:10:01Z')));

    it.each([
      ['with everyone', () => {}],
      ['with nobody', () => void (roster = [])],
      ['without the guest', () => void (roster = [OLA, PER])],
      ['that is finished', () => void (round = { ...round, status: 'finished' })],
    ])('a round %s is another one', async (_label, change) => {
      change();
      expect(await look()).toEqual({ kind: 'differs' });
    });

    it('a new round with tee-off «Nå» is not the one from before', async () => {
      round = { ...round, status: 'finished', scheduled_tee_off_at: '2027-04-01T00:00:00+00:00' };
      const fields = { ...FIELDS, scheduled_tee_off_at: '2027-04-01T00:10:01.000Z' } as never;
      expect(await look({ fields, teeOffNow: true })).toEqual({ kind: 'differs' });
    });

    it('a draft is still a draft when the form publishes', async () => {
      round = { ...round, status: 'draft' };
      expect(await look()).toEqual({ kind: 'draft' });
      expect(await look({ fields: { ...FIELDS, status: 'draft' } as never })).toEqual({ kind: 'differs' });
    });
  });

  it('an invitation to an address the form does not have: the round is another one', async () => {
    invited = ['Mona@example.test'];
    expect(await look({ emails: ['mona@example.test', 'kari@example.test'] })).toMatchObject({ kind: 'same' });
    expect(await look({ emails: ['kari@example.test'] })).toEqual({ kind: 'differs' });
    expect(await look()).toEqual({ kind: 'differs' });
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

  it('a player the form does not have is fine only when the address is in the form', async () => {
    roster.push(player('kari', { accepted_at: '2027-04-02T00:00:00+00:00' }));
    expect(await look()).toEqual({ kind: 'differs' });
    expect(await look({ emails: ['mona@example.test'] })).toEqual({ kind: 'differs' });
    expect(await look({ emails: ['mona@example.test', 'kari@example.test'] })).toEqual({ kind: 'same', regular: [], guests: [] });
  });

  it('a player taken out of the form is not taken for one who was invited by e-mail', async () => {
    expect(await look({ regular: [OLA] as never, emails: ['mona@example.test'] })).toEqual({ kind: 'differs' });
    expect(await look({ guests: [], emails: ['mona@example.test'] })).toEqual({ kind: 'differs' });
  });

  it('tee-off «Nå»: the moment of the first try stands, when the first try said «Nå» too', async () => {
    const fields = { ...FIELDS, scheduled_tee_off_at: '2027-05-01T08:03:20.000Z' } as never;
    expect(await look({ fields, teeOffNow: true })).toEqual({ kind: 'differs' });
    round = { ...round, created_at: '2027-05-01T08:00:01.123456+00:00' };
    vi.setSystemTime(new Date('2027-05-01T08:03:20Z'));
    expect(await look({ fields, teeOffNow: true })).toMatchObject({ kind: 'same' });
    expect(await look({ fields })).toEqual({ kind: 'differs' });
  });

  describe.each(['active', 'finished'])('a round that is %s', (status) => {
    beforeEach(() => {
      // The start gives the players teams and flights of their own.
      round = { ...round, status, started_at: '2027-05-01T08:00:00+00:00' };
      roster = roster.map((p) => ({ ...p, flight_number: 7, team_number: 2 }));
    });

    it('with the players of the form is left as it is', async () => {
      expect(await look()).toEqual({ kind: 'started' });
      expect(await look({ fields: { ...FIELDS, name: 'Ny' } as never })).toEqual({ kind: 'differs' });
    });

    it('without a player of the form, or with one more, is another one', async () => {
      expect(await look({ regular: [OLA, PER, player('kari')] as never })).toEqual({ kind: 'differs' });
      expect(await look({ regular: [OLA] as never })).toEqual({ kind: 'differs' });
      roster = [];
      expect(await look()).toEqual({ kind: 'differs' });
    });

    it('with an address that has neither a place nor an invitation is another one', async () => {
      const emails = ['mona@example.test', 'kari@example.test'];
      roster.push(player('kari'));
      expect(await look({ emails })).toEqual({ kind: 'differs' });
      invited = ['mona@example.test'];
      expect(await look({ emails })).toEqual({ kind: 'started' });
    });
  });

  it('a draft is there and the form publishes: said as it is, whatever else has changed', async () => {
    round = { ...round, status: 'draft' };
    expect(await look()).toEqual({ kind: 'draft' });
    expect(await look({ fields: { ...FIELDS, name: 'Ny' } as never })).toEqual({ kind: 'draft' });
  });

  it.each(['scheduled', 'active'])('a round that is %s is not the draft you save', async (status) => {
    round = { ...round, status };
    expect(await look({ fields: { ...FIELDS, status: 'draft' } as never })).toEqual({ kind: 'differs' });
  });

  it('a round that is not yours, or a failed read: the id cannot be used', async () => {
    const mine = round;
    round = null;
    expect(await look()).toEqual({ kind: 'unusable' });
    expect(fake.ops.find((op) => op.table === 'games')?.filters).toContainEqual({ op: 'eq', column: 'created_by', value: ME });
    for (const table of ['game_players', 'invitations']) {
      fail = table;
      round = { ...mine, status: 'active' };
      expect(await look({ emails: ['mona@example.test'] })).toEqual({ kind: 'unusable' });
    }
  });

  it('writes nothing', async () => {
    await look();
    expect(fake.ops.every((op) => op.kind === 'select')).toBe(true);
  });
});
