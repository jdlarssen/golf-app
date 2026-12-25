// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

// #3044 (Type C): what the admin's page is built from. The player's side is
// tested through the app's route (`app/api/liga/[id]/sporreskjema/route.test.ts`).
vi.mock('server-only', () => ({}));

const LEAGUE = '44444444-4444-4444-8444-444444444444';
const account = (id: string, extra = {}) => ({ user_id: id, users: { is_guest: false, deleted_at: null, ...extra } });

let tables: Record<string, QueryResponse>;
const fake = createAdminClientMock({ respond: (op: QueryOp) => tables[op.table] ?? { data: null } });

import { loadAdminSurvey } from './leagueSurveyStore';

const load = () => loadAdminSurvey(fake.client as unknown as Parameters<typeof loadAdminSurvey>[0], LEAGUE);

beforeEach(() => {
  fake.reset();
  tables = {
    leagues: { data: { name: 'Vinterligaen', status: 'finished' } },
    league_surveys: { data: { closes_at: '2099-04-11T21:59:00+00:00', reminder_sent_at: null } },
    league_players: {
      data: [account('a'), account('b'), account('gjest', { is_guest: true }), account('borte', { deleted_at: '2027-01-01' })],
    },
    league_survey_receipts: { data: [{ user_id: 'a' }] },
    league_survey_answers: { data: [{ id: 'x', answers: { league_satisfaction: 5 } }] },
  };
});

describe('loadAdminSurvey', () => {
  it('counts the players with an account, and how many of them have answered', async () => {
    await expect(load()).resolves.toEqual({
      leagueName: 'Vinterligaen',
      leagueStatus: 'finished',
      survey: { closesAt: '2099-04-11T21:59:00+00:00', isOpen: true, remindedAt: null },
      recipients: 2,
      answered: 1,
      answers: [{ id: 'x', answers: { league_satisfaction: 5 } }],
    });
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
