// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#3044): who gets the questionnaire and the reminder, that a second
 * tap sends nothing, that a send which stopped halfway is finished without
 * telling anyone twice, and that a failed mail costs nobody the varsel. The
 * double keeps the `league_surveys` row and the inbox rows, so a second call
 * meets what the first one wrote.
 */

const LEAGUE_ID = 'liga-1';
const NOW = Date.parse('2027-03-28T10:00:00.000Z');
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

type Survey = { opened_at: string; closes_at: string; question_set: string; reminder_sent_at: string | null; sending_since: string | null };
type Player = { user_id: string; users: { is_guest: boolean; deleted_at: string | null; is_admin: boolean } | null };
let db: {
  status: string;
  players: Player[];
  receipts: string[];
  survey: Survey | null;
  inbox: { user_id: string; created_at: string; payload: { reminder: boolean } }[];
  readError: string | null;
  usersReadError: boolean;
  unsubscribed: string[];
};

const player = (user_id: string, over: Partial<NonNullable<Player['users']>> = {}): Player => ({
  user_id,
  users: { is_guest: false, deleted_at: null, is_admin: false, ...over },
});

function respond(op: QueryOp): QueryResponse {
  if (db.readError === op.table && op.kind === 'select') return { error: { message: 'connection reset' } };
  switch (op.table) {
    case 'leagues':
      return { data: { name: 'Vinterligaen', status: db.status } };
    case 'league_players':
      return { data: db.players };
    case 'league_survey_receipts':
      return { data: db.receipts.map((user_id) => ({ user_id, users: { is_admin: false } })) };
    case 'notifications':
      return { data: db.inbox };
    case 'users': {
      if (db.usersReadError) return { error: { message: 'connection reset' } };
      const ids = op.filters.find((f) => f.op === 'in')!.value as string[];
      return {
        data: ids.map((id) => ({
          id,
          email: `${id}@example.test`,
          name: `${id} Etternavn`,
          locale: null,
          product_updates_unsubscribed_at: db.unsubscribed.includes(id) ? '2027-01-01T00:00:00+00:00' : null,
        })),
      };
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
    return { data: { ...db.survey } };
  }
  if (op.kind === 'update') {
    const claimsReminder = op.filters.some((f) => f.op === 'is' && f.column === 'reminder_sent_at');
    const after = op.filters.find((f) => f.op === 'gt' && f.column === 'closes_at')?.value as string | undefined;
    const lease = op.filters.find((f) => f.op === 'or')?.value as string | undefined;
    const stale = lease && Date.parse(lease.slice(lease.lastIndexOf('lte.') + 4));
    const matches =
      db.survey !== null &&
      (!claimsReminder || db.survey.reminder_sent_at === null) &&
      (after === undefined || Date.parse(db.survey.closes_at) > Date.parse(after)) &&
      (!stale || db.survey.sending_since === null || Date.parse(db.survey.sending_since) <= stale);
    if (!matches) return { data: [] };
    Object.assign(db.survey!, op.payload);
    return { data: [{ league_id: LEAGUE_ID, ...db.survey }] };
  }
  if (op.kind === 'delete') throw new Error('skjemaraden skal aldri slettes: noen kan ha svart');
  return { data: db.survey && { ...db.survey } };
}

const fake = createAdminClientMock({ respond });
vi.mock('./notify', () => ({ notify: vi.fn() }));
vi.mock('@/lib/productUpdates/unsubscribeToken', () => ({ signUnsubToken: vi.fn((userId: string) => `token-${userId}`) }));
vi.mock('@/lib/mail/leagueSurveyNotification', () => ({ sendLeagueSurveyNotification: vi.fn() }));

import { sendLeagueSurveyNotification } from '@/lib/mail/leagueSurveyNotification';
import { signUnsubToken } from '@/lib/productUpdates/unsubscribeToken';
import { notify } from './notify';
import { finishLeagueSurveySend, openLeagueSurvey, remindLeagueSurvey, surveyClosesAt } from './leagueSurveyNotices';

const notifyMock = vi.mocked(notify);
const signMock = vi.mocked(signUnsubToken);
const mailMock = vi.mocked(sendLeagueSurveyNotification);
const errorLog = vi.spyOn(console, 'error');
const admin = fake.client as unknown as Parameters<typeof openLeagueSurvey>[0];
const open = (now = NOW) => openLeagueSurvey(admin, LEAGUE_ID, now);
const remind = (now = NOW + 7 * DAY) => remindLeagueSurvey(admin, LEAGUE_ID, now);
const finish = (now = NOW + MINUTE * 5) => finishLeagueSurveySend(admin, LEAGUE_ID, now);
const told = () => notifyMock.mock.calls.map((c) => c[0].userId);
/** The inbox row `notify` writes. */
const lands: typeof notify = async ({ userId, payload }) => {
  const { reminder } = payload as { reminder: boolean };
  db.inbox.push({ user_id: userId, created_at: new Date(reminder ? NOW + 7 * DAY : NOW).toISOString(), payload: { reminder } });
  return { inserted: true, shouldAlsoSendMail: false };
};
const mailed = () => mailMock.mock.calls.map((c) => c[0].to);

beforeEach(() => {
  vi.clearAllMocks();
  errorLog.mockImplementation(() => {});
  fake.reset();
  notifyMock.mockReset().mockImplementation(lands);
  mailMock.mockResolvedValue(undefined);
  db = {
    status: 'finished',
    players: [player('kari'), player('per'), player('ola')],
    receipts: [],
    survey: null,
    inbox: [],
    readError: null,
    usersReadError: false,
    unsubscribed: [],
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
    expect(db.survey).toMatchObject({
      question_set: 'league-v1',
      closes_at: surveyClosesAt(NOW),
      sending_since: null,
    });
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
    db.players.push(player('gjest', { is_guest: true }), player('slettet', { deleted_at: '2027-01-01' }));
    await expect(open()).resolves.toMatchObject({ sent: 3 });
    expect(told()).toEqual(['kari', 'per', 'ola']);
  });

  it.each([
    ['a draft', () => { db.status = 'draft'; }, 'not_finished'],
    ['a league that is still being played', () => { db.status = 'active'; }, 'not_finished'],
    ['a league without players', () => { db.players = []; }, 'too_few'],
    ['two players and the admin', () => { db.players[2] = player('admin', { is_admin: true }); }, 'too_few'],
  ])('%s: nothing is opened', async (_name, arrange, error) => {
    arrange();
    await expect(open()).resolves.toEqual({ ok: false, error });
    expect(db.survey).toBeNull();
  });

  it('nothing landed: an answer that came in meanwhile stands, and the rest can be told', async () => {
    notifyMock.mockImplementation(async () => {
      db.receipts = ['per'];
      return { inserted: false, shouldAlsoSendMail: false };
    });
    await expect(open()).resolves.toEqual({ ok: false, error: 'nothing_landed' });
    expect(db.survey).toMatchObject({ closes_at: surveyClosesAt(NOW), sending_since: null });
    notifyMock.mockClear().mockImplementation(lands);
    await expect(finish()).resolves.toMatchObject({ ok: true, sent: 2 });
    expect(told()).toEqual(['kari', 'ola']);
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
    expect(mailMock.mock.calls[0]![0]).toMatchObject({
      playerFirstName: 'kari',
      payload: { reminder: false },
      unsubToken: 'token-kari',
    });
    expect(fake.ops.map((op) => op.table)).not.toContain('push_subscriptions');
  });

  it('no mail to a player who has turned such mail off, but the varsel comes', async () => {
    notifyMock.mockResolvedValue({ inserted: true, shouldAlsoSendMail: true });
    db.unsubscribed = ['per'];
    await expect(open()).resolves.toEqual({ ok: true, sent: 3, mailed: 2 });
    expect(mailed()).toEqual(['kari@example.test', 'ola@example.test']);
  });

  it.each([
    ['one mail fails', () => mailMock.mockRejectedValueOnce(new Error('resend down')), 2],
    ['one token cannot be signed', () => signMock.mockImplementationOnce(() => { throw new Error('no secret'); }), 2],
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

describe('finishLeagueSurveySend', () => {
  /** The server stopped: the row stands, the lease was never given back. */
  const stopped = (inbox: string[], over: Partial<Survey> = {}) => {
    db.survey = {
      question_set: 'league-v1',
      opened_at: new Date(NOW).toISOString(),
      closes_at: surveyClosesAt(NOW),
      reminder_sent_at: null,
      sending_since: new Date(NOW).toISOString(),
      ...over,
    };
    db.inbox = inbox.map((user_id) => ({
      user_id,
      created_at: new Date(NOW).toISOString(),
      payload: { reminder: false },
    }));
  };

  it('tells only those the stopped send did not reach', async () => {
    stopped(['kari']);
    await expect(finish()).resolves.toEqual({ ok: true, sent: 2, mailed: 0 });
    expect(told()).toEqual(['per', 'ola']);
    await expect(finish()).resolves.toEqual({ ok: false, error: 'no_recipients' });
    expect(told()).toHaveLength(2);
  });

  it('waits while a send may still be running, and two taps send one varsel each', async () => {
    stopped(['kari']);
    await expect(finish(NOW + MINUTE)).resolves.toEqual({ ok: false, error: 'sending' });
    expect(told()).toEqual([]);
    const results = await Promise.all([finish(), finish()]);
    expect(results).toContainEqual({ ok: false, error: 'sending' });
    expect(told()).toEqual(['per', 'ola']);
  });

  it('finishes a reminder that stopped, and gives a new player the first notice', async () => {
    const reminded = NOW + 7 * DAY;
    const at = new Date(reminded).toISOString();
    stopped(['kari', 'per', 'ola'], { reminder_sent_at: at, sending_since: at });
    db.inbox.push({ user_id: 'kari', created_at: at, payload: { reminder: true } });
    db.players.push(player('ny'));
    await expect(finish(reminded + 5 * MINUTE)).resolves.toMatchObject({ ok: true, sent: 3 });
    expect(notifyMock.mock.calls.map(([c]) => [c.userId, (c.payload as { reminder: boolean }).reminder])).toEqual([
      ['ny', false],
      ['per', true],
      ['ola', true],
    ]);
  });

  it('after the deadline, or never sent: nothing goes', async () => {
    await expect(finish()).resolves.toEqual({ ok: false, error: 'not_open' });
    stopped([]);
    await expect(finish(NOW + 20 * DAY)).resolves.toEqual({ ok: false, error: 'not_open' });
    expect(told()).toEqual([]);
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

  it('someone has not got the first notice: nothing is sent, and the reminder is not used up', async () => {
    db.inbox = db.inbox.filter((row) => row.user_id !== 'ola');
    await expect(remind()).resolves.toEqual({ ok: false, error: 'first_unsent' });
    expect(told()).toEqual([]);
    expect(db.survey!.reminder_sent_at).toBeNull();
    // Whoever has answered needs no notice.
    db.receipts = ['ola'];
    await expect(remind()).resolves.toMatchObject({ ok: true, sent: 2 });
  });

  it('after the deadline: nothing is sent', async () => {
    await expect(remind(NOW + 20 * DAY)).resolves.toEqual({ ok: false, error: 'not_open' });
    expect(told()).toEqual([]);
  });

  it('never sent: nothing to remind about', async () => {
    db.survey = null;
    await expect(remind()).resolves.toEqual({ ok: false, error: 'not_open' });
  });

  it('nothing landed: the rest can be reminded', async () => {
    notifyMock.mockResolvedValue({ inserted: false, shouldAlsoSendMail: false });
    await expect(remind()).resolves.toEqual({ ok: false, error: 'nothing_landed' });
    notifyMock.mockClear().mockImplementation(lands);
    await expect(finish(NOW + 7 * DAY + MINUTE)).resolves.toMatchObject({ ok: true, sent: 3 });
    expect(notifyMock.mock.calls[0]![0].payload).toMatchObject({ reminder: true });
  });

  it('who has answered cannot be read: nobody is told, and the reminder is not used up', async () => {
    db.readError = 'league_survey_receipts';
    await expect(remind()).rejects.toThrow('league survey receipts');
    expect(told()).toEqual([]);
    expect(db.survey!.reminder_sent_at).toBeNull();
  });
});
