// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

// #3044 (Type A): whose questionnaire opens by itself, and that it does so once.
// The order between several leagues is `surveysToOpen`, tested in survey.test.ts.
vi.mock('server-only', () => ({}));

const ME = '11111111-1111-4111-8111-111111111111';
const LEAGUE = '44444444-4444-4444-8444-444444444444';
const OTHER = '55555555-5555-4555-8555-555555555555';
const NOW = Date.parse('2027-04-02T12:00:00Z');
const OPEN = '2027-04-11T21:59:59+00:00';

type Notice = { id: string; created_at: string; payload: Record<string, unknown> };
/** `new_key`: from a newer build. The write must not drop it. */
const notice = (id: string, extra = {}): Notice => ({
  id,
  created_at: '2027-03-28T10:00:00+00:00',
  payload: { league_id: LEAGUE, league_name: 'Vinterligaen', closes_at: OPEN, reminder: false, new_key: 1, ...extra },
});

let notices: Notice[];
let survey: { closes_at: string } | null;
let member: { leagues: { name: string }; users: { is_guest: boolean; deleted_at: string | null } } | null;
let answered: boolean;
let rounds: { game_id: string }[];
let written: { id: string }[];
let failing: string | null;

function respond(op: QueryOp): QueryResponse {
  if (failing === `${op.table} ${op.kind}`) return { data: null, error: { message: 'connection reset' } };
  switch (op.table) {
    case 'notifications':
      return { data: op.kind === 'update' ? written : notices };
    case 'league_players':
      return { data: member };
    case 'league_surveys':
      return { data: survey };
    case 'league_survey_receipts':
      return { data: answered ? { user_id: ME } : null };
    case 'game_players':
      return { data: rounds };
    default:
      throw new Error(`leser ikke ${op.table}`);
  }
}
const fake = createAdminClientMock({ respond });
const admin = fake.client as unknown as Parameters<typeof surveyToOpen>[0];
const opsOn = (table: string, kind = 'select') => fake.ops.filter((op) => op.table === table && op.kind === kind);
const filtersOf = (op: QueryOp | undefined) => op?.filters.map((f) => [f.op, f.column, f.value]);

import { claimSurveyOpening, markSurveyShown, markSurveyVisited, surveyToOpen } from './surveyOpening';

beforeEach(() => {
  fake.reset();
  notices = [notice('n1')];
  survey = { closes_at: OPEN };
  member = { leagues: { name: 'Vinterligaen' }, users: { is_guest: false, deleted_at: null } };
  answered = false;
  rounds = [];
  written = [{ id: 'n1' }];
  failing = null;
});

describe('surveyToOpen', () => {
  it('an open questionnaire the player has not had open', async () => {
    await expect(surveyToOpen(admin, ME, NOW)).resolves.toBe(LEAGUE);
  });

  it('asks for the first notices, whether they are read, tidied away or not', async () => {
    await surveyToOpen(admin, ME, NOW);
    expect(filtersOf(opsOn('notifications')[0])).toEqual([
      ['eq', 'user_id', ME],
      ['eq', 'kind', 'league_survey'],
      ['eq', 'payload->>reminder', 'false'],
    ]);
  });

  it.each<[string, () => void]>([
    ['nothing has been sent', () => (notices = [])],
    ['it has been open', () => (notices = [notice('n1', { shown_at: '2027-03-30T10:00:00Z' })])],
    ['the player has answered', () => (answered = true)],
    ['it closed before the deadline', () => (survey = { closes_at: '2027-04-02T11:00:00Z' })],
    ['the player is not in the league', () => (member = null)],
    ['the player is a guest', () => (member!.users.is_guest = true)],
    ['the account is deleted', () => (member!.users.deleted_at = '2027-04-01T10:00:00Z')],
    ['a round is under way', () => (rounds = [{ game_id: 'g1' }])],
  ])('none when %s', async (_name, change) => {
    change();
    await expect(surveyToOpen(admin, ME, NOW)).resolves.toBeNull();
  });

  it('a round counts when it started within a day, and the player neither delivered nor withdrew', async () => {
    await surveyToOpen(admin, ME, NOW);
    expect(filtersOf(opsOn('game_players')[0])).toEqual([
      ['eq', 'user_id', ME],
      ['is', 'withdrawn_at', null],
      ['is', 'submitted_at', null],
      ['eq', 'games.status', 'active'],
      ['is', 'games.source_game_id', null],
      ['gt', 'games.started_at', '2027-04-01T12:00:00.000Z'],
    ]);
  });

  it('looks for a round only when there is a questionnaire to open', async () => {
    answered = true;
    await surveyToOpen(admin, ME, NOW);
    expect(opsOn('game_players')).toEqual([]);
  });

  it.each(['notifications select', 'league_players select', 'game_players select'])('throws when %s fails', async (what) => {
    failing = what;
    await expect(surveyToOpen(admin, ME, NOW)).rejects.toThrow('connection reset');
  });
});

describe('markSurveyShown and claimSurveyOpening', () => {
  it('writes only where nobody has written, and keeps the rest of the payload', async () => {
    await expect(markSurveyShown(admin, ME, LEAGUE, { now: NOW })).resolves.toBe(true);
    const [write] = opsOn('notifications', 'update');
    expect(write?.payload).toEqual({ payload: { ...notice('n1').payload, shown_at: '2027-04-02T12:00:00.000Z' } });
    expect(filtersOf(write)).toEqual([
      ['eq', 'id', 'n1'],
      ['eq', 'user_id', ME],
      ['is', 'payload->>shown_at', null],
    ]);
  });

  it('reads this league’s first notices only', async () => {
    await markSurveyShown(admin, ME, LEAGUE, { now: NOW });
    expect(filtersOf(opsOn('notifications')[0])).toContainEqual(['eq', 'payload->>league_id', LEAGUE]);
  });

  it('with two first notices, always writes on the oldest, whatever the order they come in', async () => {
    const newer = { ...notice('a-newer'), created_at: '2027-03-29T10:00:00+00:00' };
    for (const rows of [[newer, notice('oldest'), notice('z-same-time')], [notice('z-same-time'), notice('oldest'), newer]]) {
      fake.reset();
      notices = rows;
      await markSurveyShown(admin, ME, LEAGUE, { now: NOW });
      expect(filtersOf(opsOn('notifications', 'update')[0])).toContainEqual(['eq', 'id', 'oldest']);
    }
  });

  it('opening by itself also puts the notice back in the inbox', async () => {
    await expect(claimSurveyOpening(admin, ME, LEAGUE, NOW)).resolves.toBe(true);
    expect(opsOn('notifications', 'update')[0]?.payload).toMatchObject({ archived_at: null });
  });

  it('0 rows: someone else was first', async () => {
    written = [];
    await expect(claimSurveyOpening(admin, ME, LEAGUE, NOW)).resolves.toBe(false);
  });

  it.each<[string, string, () => void]>([
    ['another league than the one to open', OTHER, () => {}],
    ['no notice', LEAGUE, () => (notices = [])],
    ['one that has been open', LEAGUE, () => (notices = [notice('n1', { shown_at: '2027-03-30T10:00:00Z' })])],
    ['a round that started in the meantime', LEAGUE, () => (rounds = [{ game_id: 'g1' }])],
  ])('claims nothing, and writes nothing, for %s', async (_name, league, change) => {
    change();
    await expect(claimSurveyOpening(admin, ME, league, NOW)).resolves.toBe(false);
    expect(opsOn('notifications', 'update')).toEqual([]);
  });

  it('a failed write throws, except after an ordinary visit, where it is logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    failing = 'notifications update';
    await expect(claimSurveyOpening(admin, ME, LEAGUE, NOW)).rejects.toThrow('connection reset');
    await expect(markSurveyVisited(admin, ME, LEAGUE)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledOnce();
  });
});
