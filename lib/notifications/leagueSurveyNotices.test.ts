// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#3044): who gets the questionnaire and the reminder, that a second
 * tap sends nothing, that the lock is given back when nothing landed, and that
 * a failed mail costs nobody the varsel. The double keeps one `league_surveys`
 * row, so a second call meets what the first one wrote.
 */

const LEAGUE_ID = 'liga-1';
const NOW = Date.parse('2027-03-28T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

type Survey = { opened_at: string; closes_at: string; question_set: string; reminder_sent_at: string | null };
type Player = { user_id: string; users: { is_guest: boolean; deleted_at: string | null } | null };
let db: {
  status: string;
  players: Player[];
  receipts: string[];
  survey: Survey | null;
  readError: string | null;
  usersReadError: boolean;
};

const player = (user_id: string, over: Partial<NonNullable<Player['users']>> = {}): Player => ({
  user_id,
  users: { is_guest: false, deleted_at: null, ...over },
});

function respond(op: QueryOp): QueryResponse {
  if (db.readError === op.table && op.kind === 'select') return { error: { message: 'connection reset' } };
  switch (op.table) {
    case 'leagues':
      return { data: { name: 'Vinterligaen', status: db.status } };
    case 'league_players':
      return { data: db.players };
    case 'league_survey_receipts':
      return { data: db.receipts.map((user_id) => ({ user_id })) };
    case 'users': {
      if (db.usersReadError) return { error: { message: 'connection reset' } };
      const ids = op.filters.find((f) => f.op === 'in')!.value as string[];
      return { data: ids.map((id) => ({ id, email: `${id}@example.test`, name: `${id} Etternavn`, locale: null })) };
    }
    case 'league_surveys':
      return respondSurvey(op);
    default:
      throw new Error(`uventet spørring: ${op.kind} ${op.table}`);
  }
}

function respondSurvey(op: QueryOp): QueryResponse {
  if (op.kind === 'insert') {
    if (db.survey) {
      const duplicate = { message: 'duplicate key', code: '23505' };
      return { error: duplicate };
    }
    db.survey = { reminder_sent_at: null, ...(op.payload as Omit<Survey, 'reminder_sent_at'>) };
    return { data: { league_id: LEAGUE_ID } };
  }
  if (op.kind === 'delete') {
    db.survey = null;
    return { data: [{ league_id: LEAGUE_ID }] };
  }
  if (op.kind === 'update') {
    const claims = op.filters.some((f) => f.op === 'is' && f.column === 'reminder_sent_at');
    const after = op.filters.find((f) => f.op === 'gt' && f.column === 'closes_at')?.value as string | undefined;
    const free = !claims || db.survey?.reminder_sent_at === null;
    const open = after === undefined || (db.survey !== null && Date.parse(db.survey.closes_at) > Date.parse(after));
    if (!db.survey || !free || !open) return { data: [] };
    Object.assign(db.survey, op.payload);
    return { data: [{ league_id: LEAGUE_ID, closes_at: db.survey.closes_at }] };
  }
  return { data: db.survey };
}

const fake = createAdminClientMock({ respond });
vi.mock('./notify', () => ({ notify: vi.fn() }));
vi.mock('@/lib/mail/leagueSurveyNotification', () => ({ sendLeagueSurveyNotification: vi.fn() }));

import { sendLeagueSurveyNotification } from '@/lib/mail/leagueSurveyNotification';
import { notify } from './notify';
import { openLeagueSurvey, remindLeagueSurvey, surveyClosesAt } from './leagueSurveyNotices';

const notifyMock = vi.mocked(notify);
const mailMock = vi.mocked(sendLeagueSurveyNotification);
const errorLog = vi.spyOn(console, 'error');
const admin = fake.client as unknown as Parameters<typeof openLeagueSurvey>[0];
const open = (now = NOW) => openLeagueSurvey(admin, LEAGUE_ID, now);
const remind = (now = NOW + 7 * DAY) => remindLeagueSurvey(admin, LEAGUE_ID, now);
const told = () => notifyMock.mock.calls.map((c) => c[0].userId);
const mailed = () => mailMock.mock.calls.map((c) => c[0].to);

beforeEach(() => {
  vi.clearAllMocks();
  errorLog.mockImplementation(() => {});
  fake.reset();
  notifyMock.mockResolvedValue({ inserted: true, shouldAlsoSendMail: false });
  mailMock.mockResolvedValue(undefined);
  db = {
    status: 'finished',
    players: [player('kari'), player('per'), player('ola')],
    receipts: [],
    survey: null,
    readError: null,
    usersReadError: false,
  };
});
afterEach(() => {
  errorLog.mockReset();
});

describe('surveyClosesAt', () => {
  it.each([
    ['over the change to summer time', '2027-03-20T10:00:00Z', '2027-04-03T21:59:00.000Z'],
    ['sent late at night in Oslo, already the next day there', '2027-03-28T22:30:00Z', '2027-04-12T21:59:00.000Z'],
    ['in winter', '2026-12-24T10:00:00Z', '2027-01-07T22:59:00.000Z'],
  ])('23:59 in Oslo, 14 days on: %s', (_name, now, expected) => {
    expect(new Date(surveyClosesAt(Date.parse(now))).toISOString()).toBe(expected);
  });
});

describe('openLeagueSurvey', () => {
  it('opens it for 14 days and tells every player once', async () => {
    await expect(open()).resolves.toEqual({ ok: true, sent: 3, mailed: 0 });
    expect(told()).toEqual(['kari', 'per', 'ola']);
    expect(notifyMock.mock.calls[0]![0]).toEqual({
      userId: 'kari',
      kind: 'league_survey',
      payload: {
        league_id: LEAGUE_ID,
        league_name: 'Vinterligaen',
        closes_at: surveyClosesAt(NOW),
        reminder: false,
      },
    });
    expect(db.survey).toMatchObject({ question_set: 'league-v1', closes_at: surveyClosesAt(NOW) });
  });

  it('a second tap sends nothing', async () => {
    await open();
    await expect(open()).resolves.toEqual({ ok: false, error: 'already_sent' });
    expect(told()).toEqual(['kari', 'per', 'ola']);
  });

  it('two taps at once send one varsel each', async () => {
    const results = await Promise.all([open(), open()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(told()).toEqual(['kari', 'per', 'ola']);
  });

  it('a guest and a deleted account get nothing', async () => {
    db.players = [player('kari'), player('gjest', { is_guest: true }), player('slettet', { deleted_at: '2027-01-01' })];
    await expect(open()).resolves.toMatchObject({ sent: 1 });
    expect(told()).toEqual(['kari']);
  });

  it.each([
    ['a draft', () => { db.status = 'draft'; }, 'not_started'],
    ['a league without players', () => { db.players = []; }, 'no_recipients'],
  ])('%s: nothing is opened', async (_name, arrange, error) => {
    arrange();
    await expect(open()).resolves.toEqual({ ok: false, error });
    expect(db.survey).toBeNull();
  });

  it('nothing landed: the lock is given back, and a new tap works', async () => {
    notifyMock.mockResolvedValue({ inserted: false, shouldAlsoSendMail: false });
    await expect(open()).resolves.toEqual({ ok: false, error: 'nothing_landed' });
    expect(db.survey).toBeNull();
    notifyMock.mockResolvedValue({ inserted: true, shouldAlsoSendMail: false });
    await expect(open()).resolves.toMatchObject({ ok: true, sent: 3 });
  });

  it('one failed varsel does not stop the others, and the lock stands', async () => {
    notifyMock.mockRejectedValueOnce(new Error('boom'));
    await expect(open()).resolves.toMatchObject({ ok: true, sent: 2 });
    expect(db.survey).not.toBeNull();
  });

  it('mails everyone who is away without asking about devices', async () => {
    notifyMock.mockImplementation(async ({ userId }) => ({ inserted: true, shouldAlsoSendMail: userId !== 'per' }));
    await expect(open()).resolves.toEqual({ ok: true, sent: 3, mailed: 2 });
    expect(mailed()).toEqual(['kari@example.test', 'ola@example.test']);
    expect(mailMock.mock.calls[0]![0]).toMatchObject({ playerFirstName: 'kari', payload: { reminder: false } });
    expect(fake.ops.map((op) => op.table)).not.toContain('push_subscriptions');
  });

  it.each([
    ['one mail fails', () => mailMock.mockRejectedValueOnce(new Error('resend down')), 2],
    ['the addresses cannot be read', () => { db.usersReadError = true; }, 0],
  ])('%s: the varsler stand', async (_name, arrange, mails) => {
    notifyMock.mockResolvedValue({ inserted: true, shouldAlsoSendMail: true });
    arrange();
    await expect(open()).resolves.toEqual({ ok: true, sent: 3, mailed: mails });
    expect(db.survey).not.toBeNull();
  });

  it('a failed read of the players throws before anything is opened', async () => {
    db.readError = 'league_players';
    await expect(open()).rejects.toThrow('league survey players');
    expect(db.survey).toBeNull();
  });
});

describe('remindLeagueSurvey', () => {
  beforeEach(async () => {
    await open();
    notifyMock.mockClear();
  });

  it('goes only to those who have not answered, with the same deadline', async () => {
    db.receipts = ['per'];
    await expect(remind()).resolves.toEqual({ ok: true, sent: 2, mailed: 0 });
    expect(told()).toEqual(['kari', 'ola']);
    expect(notifyMock.mock.calls[0]![0].payload).toMatchObject({ reminder: true, closes_at: surveyClosesAt(NOW) });
  });

  it('goes once', async () => {
    await remind();
    await expect(remind()).resolves.toEqual({ ok: false, error: 'already_sent' });
    expect(told()).toHaveLength(3);
  });

  it('everyone has answered: nothing is sent, and the reminder is not used up', async () => {
    db.receipts = ['kari', 'per', 'ola'];
    await expect(remind()).resolves.toEqual({ ok: false, error: 'no_recipients' });
    expect(db.survey!.reminder_sent_at).toBeNull();
  });

  it('after the deadline: nothing is sent', async () => {
    await expect(remind(NOW + 20 * DAY)).resolves.toEqual({ ok: false, error: 'not_open' });
    expect(told()).toEqual([]);
  });

  it('never sent: nothing to remind about', async () => {
    db.survey = null;
    await expect(remind()).resolves.toEqual({ ok: false, error: 'not_open' });
  });

  it('nothing landed: the reminder can be sent again', async () => {
    notifyMock.mockResolvedValue({ inserted: false, shouldAlsoSendMail: false });
    await expect(remind()).resolves.toEqual({ ok: false, error: 'nothing_landed' });
    expect(db.survey!.reminder_sent_at).toBeNull();
  });

  it('who has answered cannot be read: nobody is told, and the reminder is not used up', async () => {
    db.readError = 'league_survey_receipts';
    await expect(remind()).rejects.toThrow('league survey receipts');
    expect(told()).toEqual([]);
    expect(db.survey!.reminder_sent_at).toBeNull();
  });
});
