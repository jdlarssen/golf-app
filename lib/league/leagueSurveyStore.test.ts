// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

// #3044 (Type C): what the admin's page is built from. The player's side is
// tested through the app's route (`app/api/liga/[id]/sporreskjema/route.test.ts`).
vi.mock('server-only', () => ({}));

const LEAGUE = '44444444-4444-4444-8444-444444444444';
const account = (id: string, extra = {}) => ({
  user_id: id,
  users: { is_guest: false, deleted_at: null, is_admin: false, ...extra },
});
const receipt = (id: string, is_admin = false) => ({ user_id: id, users: { is_admin } });

const CLOSES_AT = '2027-04-11T21:59:00+00:00';
const NOW = Date.parse('2027-04-01T10:00:00Z');
const invited = (user_id: string) => ({ user_id, created_at: '2027-03-28T10:00:00+00:00', payload: { reminder: false } });

const ANSWER = { answers: { league_satisfaction: 5 } };
/** The count comes from a `head` request, the contents from a select. */
const answersInBase = (n: number): QueryResponse => ({ count: n, data: Array.from({ length: n }, () => ANSWER) });
const closed = { data: { closes_at: '2027-03-31T21:59:00+00:00', reminder_sent_at: null, sending_since: null } };
/** The columns each request for the answers asked for. */
const answerReads = () => fake.ops.filter((op) => op.table === 'league_survey_answers').map((op) => op.columns);

let tables: Record<string, QueryResponse>;
const fake = createAdminClientMock({ respond: (op: QueryOp) => tables[op.table] ?? { data: null } });

import { loadAdminSurvey } from './leagueSurveyStore';

const load = () => loadAdminSurvey(fake.client as unknown as Parameters<typeof loadAdminSurvey>[0], LEAGUE, NOW);

beforeEach(() => {
  fake.reset();
  tables = {
    leagues: { data: { name: 'Vinterligaen', status: 'finished' } },
    league_surveys: { data: { closes_at: CLOSES_AT, reminder_sent_at: null, sending_since: null } },
    league_players: {
      data: [account('a'), account('b'), account('gjest', { is_guest: true }), account('borte', { deleted_at: '2027-01-01' })],
    },
    league_survey_receipts: { data: [receipt('a')] },
    notifications: { data: [invited('a'), invited('b')] },
    league_survey_answers: answersInBase(1),
  };
});

describe('loadAdminSurvey', () => {
  it('counts the players with an account, and how many of them have answered', async () => {
    await expect(load()).resolves.toEqual({
      leagueName: 'Vinterligaen',
      canSend: true,
      enoughPlayers: false,
      survey: { closesAt: CLOSES_AT, isOpen: true, remindedAt: null, isSending: false, canRemind: true, waiting: { invites: 0, reminders: 0 } },
      recipients: 2,
      answered: 1,
      held: 'open',
      answers: [],
    });
  });

  it('never fetches what was answered while it is open, however many have answered', async () => {
    tables.league_survey_answers = answersInBase(11);
    await expect(load()).resolves.toMatchObject({ answered: 11, held: 'open', answers: [] });
    expect(answerReads()).toEqual(['id']);
  });

  it('closed with 2 answers: held, and never fetched. With 3 they are shown', async () => {
    tables.league_surveys = closed;
    tables.league_survey_answers = answersInBase(2);
    await expect(load()).resolves.toMatchObject({ answered: 2, held: 'few', answers: [] });
    expect(answerReads()).toEqual(['id']);
    tables.league_survey_answers = answersInBase(3);
    await expect(load()).resolves.toMatchObject({ answered: 3, held: null, answers: [ANSWER, ANSWER, ANSWER] });
    // No id comes along with an answer.
    expect(answerReads()).toEqual(['id', 'id', 'answers']);
  });

  it('the admin\'s own answer is not one of the three: with it, four are needed', async () => {
    tables.league_surveys = closed;
    tables.league_survey_receipts = { data: [receipt('admin', true), receipt('a'), receipt('b')] };
    tables.league_survey_answers = answersInBase(3);
    await expect(load()).resolves.toMatchObject({ answered: 3, held: 'few', answers: [] });
    expect(answerReads()).toEqual(['id']);
    tables.league_survey_receipts = { data: [receipt('admin', true), receipt('a'), receipt('b'), receipt('c')] };
    tables.league_survey_answers = answersInBase(4);
    await expect(load()).resolves.toMatchObject({ answered: 4, held: null });
  });

  it('waits a minute after it closed, so an answer on its way in has landed', async () => {
    const closedFor = (ms: number) => ({
      data: { closes_at: new Date(NOW - ms).toISOString(), reminder_sent_at: null, sending_since: null },
    });
    tables.league_surveys = closedFor(59_000);
    // Also with too few: a late answer may still make it enough.
    for (const n of [2, 3]) {
      tables.league_survey_answers = answersInBase(n);
      await expect(load()).resolves.toMatchObject({ survey: { isOpen: false }, held: 'soon', answers: [] });
    }
    expect(answerReads()).toEqual(['id', 'id']);
    tables.league_surveys = closedFor(60_000);
    await expect(load()).resolves.toMatchObject({ held: null });
  });

  it.each([
    ['3 players', [account('a'), account('b'), account('c')], true],
    ['2 players and the admin', [account('a'), account('b'), account('admin', { is_admin: true })], false],
    ['2 players and a guest', [account('a'), account('b'), account('gjest', { is_guest: true })], false],
  ])('can the answers ever be shown: %s', async (_name, data, enoughPlayers) => {
    tables.league_players = { data };
    await expect(load()).resolves.toMatchObject({ enoughPlayers });
  });

  it('an answer from a player who has left counts, so the number never falls below the answers', async () => {
    tables.league_survey_receipts = { data: [receipt('fjernet')] };
    await expect(load()).resolves.toMatchObject({ answered: 1, recipients: 3 });
    // A deleted account has no receipt left either.
    tables.league_survey_receipts = { data: [] };
    await expect(load()).resolves.toMatchObject({ answered: 1, recipients: 3 });
  });

  it('counts those a stopped send has not reached, but not while a send is under way', async () => {
    tables.notifications = { data: [] };
    await expect(load()).resolves.toMatchObject({ survey: { isSending: false, canRemind: false, waiting: { invites: 1, reminders: 0 } } });
    tables.league_surveys = {
      data: { closes_at: CLOSES_AT, reminder_sent_at: null, sending_since: '2027-04-01T09:59:30Z' },
    };
    await expect(load()).resolves.toMatchObject({ survey: { isSending: true, waiting: { invites: 0, reminders: 0 } } });
    // Everyone has been told, so only the send itself holds the reminder back.
    tables.notifications = { data: [invited('a'), invited('b')] };
    await expect(load()).resolves.toMatchObject({ survey: { isSending: true, canRemind: false } });
  });

  it('a reminder nobody got is not «sent», also when everyone has answered since', async () => {
    tables.league_surveys = { data: { closes_at: CLOSES_AT, reminder_sent_at: '2027-04-01T09:00:00Z', sending_since: null } };
    tables.league_survey_receipts = { data: [receipt('a'), receipt('b')] };
    await expect(load()).resolves.toMatchObject({ survey: { remindedAt: null } });
  });

  it('a reminder is «sent» only once everyone it was for has it', async () => {
    const remindedAt = '2027-04-01T09:00:00Z';
    tables.league_surveys = { data: { closes_at: CLOSES_AT, reminder_sent_at: remindedAt, sending_since: null } };
    await expect(load()).resolves.toMatchObject({ survey: { remindedAt: null, waiting: { invites: 0, reminders: 1 } } });
    tables.notifications = { data: [invited('a'), invited('b'), { ...invited('b'), payload: { reminder: true } }] };
    await expect(load()).resolves.toMatchObject({ survey: { remindedAt, waiting: { invites: 0, reminders: 0 } } });
  });

  it.each([
    ['it has been sent', { reminder_sent_at: '2027-03-30T10:00:00Z' }],
    ['it has closed', { closes_at: '2027-03-31T21:59:00+00:00' }],
  ])('the reminder is not offered when %s', async (_name, row) => {
    await expect(load()).resolves.toMatchObject({ survey: { canRemind: true } });
    tables.league_surveys = {
      data: { closes_at: CLOSES_AT, reminder_sent_at: null, sending_since: null, ...row },
    };
    await expect(load()).resolves.toMatchObject({ survey: { canRemind: false } });
  });

  it('the reminder is not offered when everyone has answered', async () => {
    tables.league_survey_receipts = { data: [receipt('a'), receipt('b')] };
    await expect(load()).resolves.toMatchObject({ survey: { canRemind: false } });
  });

  it('a league that is still being played cannot be asked', async () => {
    tables.leagues = { data: { name: 'Vinterligaen', status: 'active' } };
    await expect(load()).resolves.toMatchObject({ canSend: false });
  });

  it('not sent yet: no survey', async () => {
    tables.league_surveys = { data: null };
    await expect(load()).resolves.toMatchObject({ survey: null, recipients: 2 });
  });

  it('no such league is null, and a failed read throws', async () => {
    tables.leagues = { data: null };
    await expect(load()).resolves.toBeNull();
    tables.league_survey_answers = { error: { message: 'connection reset' } };
    await expect(load()).rejects.toThrow();
  });
});
