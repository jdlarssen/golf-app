import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeLocaleRedirectMock, RedirectError } from '@/tests/serverActionMocks';

// #3044 (Type C): who may send, the audit row, and the way back. Sending twice
// and who is told are tested in lib/notifications/leagueSurveyNotices.test.ts.
const { requireAdmin, open, remind, finish, audit } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  open: vi.fn(),
  remind: vi.fn(),
  finish: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('@/lib/admin/auth', () => ({ requireAdmin }));
vi.mock('@/lib/admin/auditLog', () => ({ logAdminEvent: audit }));
vi.mock('@/lib/notifications/leagueSurveyNotices', () => ({
  openLeagueSurvey: open,
  remindLeagueSurvey: remind,
  finishLeagueSurveySend: finish,
}));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));
const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string }) => redirectMock(arg),
}));

import { SENDING_LEASE_MS } from '@/lib/league/leagueSurveyStore';
import { finishLeagueSurveySendAction, remindLeagueSurveyAction, sendLeagueSurveyAction } from './actions';
import { maxDuration } from './page';

const LEAGUE = '44444444-4444-4444-8444-444444444444';
const PAGE = `/admin/liga/${LEAGUE}/sporreskjema`;

/** Where the action sends the admin. */
async function run(action: (fd: FormData) => Promise<void>, leagueId = LEAGUE): Promise<string> {
  const fd = new FormData();
  fd.set('league_id', leagueId);
  const err = await action(fd).then(
    () => new Error('the action did not redirect'),
    (e: unknown) => e,
  );
  if (err instanceof RedirectError) return err.url;
  throw err;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  requireAdmin.mockResolvedValue({ userId: 'admin-1', name: 'Sara', isAdmin: true });
  open.mockResolvedValue({ ok: true, sent: 11, mailed: 6 });
  remind.mockResolvedValue({ ok: true, sent: 4, mailed: 2 });
  finish.mockResolvedValue({ ok: true, sent: 3, mailed: 0 });
});

describe('the questionnaire, sent and reminded by the admin', () => {
  it('goes back with how many got it, and logs who sent it', async () => {
    await expect(run(sendLeagueSurveyAction)).resolves.toBe(`${PAGE}?notice=sent&count=11&mails=6`);
    await expect(run(remindLeagueSurveyAction)).resolves.toBe(`${PAGE}?notice=reminded&count=4&mails=2`);
    await expect(run(finishLeagueSurveySendAction)).resolves.toBe(`${PAGE}?notice=finished&count=3&mails=0`);
    expect(audit.mock.calls.map(([e]) => [e.eventType, e.actorId, e.targetId, e.payload])).toEqual([
      ['league.survey_sent', 'admin-1', LEAGUE, { sent: 11, mailed: 6 }],
      ['league.survey_reminded', 'admin-1', LEAGUE, { sent: 4, mailed: 2 }],
      ['league.survey_sent', 'admin-1', LEAGUE, { sent: 3, mailed: 0 }],
    ]);
  });

  it('a refusal and a crash go back with the reason, and nothing is logged', async () => {
    open.mockResolvedValueOnce({ ok: false, error: 'already_sent' });
    await expect(run(sendLeagueSurveyAction)).resolves.toBe(`${PAGE}?error=already_sent`);
    open.mockRejectedValueOnce(new Error('connection reset'));
    await expect(run(sendLeagueSurveyAction)).resolves.toBe(`${PAGE}?error=failed`);
    expect(audit).not.toHaveBeenCalled();
  });

  it('sends nothing for someone who is not a global admin', async () => {
    requireAdmin.mockRejectedValue(new RedirectError('/'));
    await expect(run(sendLeagueSurveyAction)).resolves.toBe('/');
    await expect(run(remindLeagueSurveyAction)).resolves.toBe('/');
    await expect(run(finishLeagueSurveySendAction)).resolves.toBe('/');
    expect([open, remind, finish].map((send) => send.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('sends nothing for a broken league id', async () => {
    await expect(run(sendLeagueSurveyAction, 'nei')).resolves.toBe('/admin/liga');
    expect(open).not.toHaveBeenCalled();
  });
});

describe('the lock on a send', () => {
  it('outlives the longest the server may run, so a send still going is never taken up by another', () => {
    expect(SENDING_LEASE_MS).toBeGreaterThan(maxDuration * 1000);
  });
});
