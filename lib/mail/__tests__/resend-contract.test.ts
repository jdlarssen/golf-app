import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SendArgs, SendResult } from './_helpers';

// Strukturelle Resend-kontrakter samlet i ÉN delt fil per Type B-disiplinen
// i docs/test-discipline.md. Hver aktiv sender får én it.each-rad som
// verifiserer:
//   (a) error-propagation — kaster med /Resend send failed/ når Resend feiler
//   (b) from-format — default 'Tørny <noreply@tornygolf.no>' uten env-override
//   (c) call-count — sendMock kalles eksakt 1 gang per invocation
//
// vi.mock-registreringen hoistes til toppen av denne filen av Vitest, så
// selve mock-oppsettet ligger her (ikke i _helpers.ts — se kommentar der).
//
// Dekker alle 18 aktive mail-sendere i lib/mail/. Per-modul-testene beholder
// fortsatt sin egen Resend-mock for å snapshot-e copy/HTML — denne fila
// kompletterer dem ved å samle de strukturelle kontraktene ett sted.

const { sendMock } = vi.hoisted(() => ({
  sendMock: vi.fn<(...args: SendArgs) => Promise<SendResult>>(async () => ({
    data: { id: 'mock-id' },
    error: null,
  })),
}));

vi.mock('resend', () => ({
  Resend: class {
    emails = { send: sendMock };
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_API_KEY = 'test-key';
  delete process.env.RESEND_FROM_EMAIL;
});

// Fixtures kopiert fra eksisterende per-modul-tester (baseParams). Ikke
// finn på nye verdier — sender-modulen er allerede dekket av sine egne
// approval-snapshots; her tester vi kun den strukturelle Resend-kontrakten.
const senders = [
  {
    name: 'sendGameFinishedNotification',
    invoke: async () => {
      const { sendGameFinishedNotification } = await import(
        '../gameFinishedNotification'
      );
      return sendGameFinishedNotification({
        to: 'spiller@example.com',
        playerFirstName: 'Ada',
        gameName: 'Vinter-cup',
        gameId: 'game-1',
      });
    },
  },
  {
    name: 'sendInviteNotification',
    invoke: async () => {
      const { sendInviteNotification } = await import('../inviteNotification');
      return sendInviteNotification({
        to: 'venn@example.com',
        invitedByName: 'Jørgen',
      });
    },
  },
  {
    name: 'sendClubInviteNotification',
    invoke: async () => {
      const { sendClubInviteNotification } = await import(
        '../clubInviteNotification'
      );
      return sendClubInviteNotification({
        to: 'venn@example.com',
        invitedByName: 'Jørgen',
        clubName: 'Stiklestad Golfklubb',
      });
    },
  },
  {
    name: 'sendRegistrationApprovedMail',
    invoke: async () => {
      const { sendRegistrationApprovedMail } = await import(
        '../registrationApproved'
      );
      return sendRegistrationApprovedMail({
        to: 'spiller@example.com',
        gameName: 'Sommercup 2026',
        gameId: '11111111-1111-1111-1111-111111111111',
      });
    },
  },
  {
    name: 'sendRegistrationRejectedMail',
    invoke: async () => {
      const { sendRegistrationRejectedMail } = await import(
        '../registrationRejected'
      );
      return sendRegistrationRejectedMail({
        to: 'spiller@example.com',
        gameName: 'Sommercup 2026',
      });
    },
  },
  {
    name: 'sendRegistrationRequestMail',
    invoke: async () => {
      const { sendRegistrationRequestMail } = await import(
        '../registrationRequest'
      );
      return sendRegistrationRequestMail({
        to: 'admin@example.com',
        gameName: 'Sommercup 2026',
        gameId: 'game-1',
        requesterName: 'Per Spiller',
      });
    },
  },
  {
    name: 'sendProductUpdateDigest',
    invoke: async () => {
      const { sendProductUpdateDigest } = await import('../productUpdateDigest');
      return sendProductUpdateDigest({
        to: 'spiller@example.com',
        recipientFirstName: 'Per',
        periodLabel: 'mai 2026',
        updates: [{ title: 'X', body: 'Y' }],
        unsubToken: 'tok',
      });
    },
  },
  {
    name: 'sendCupStartedNotification',
    invoke: async () => {
      const { sendCupStartedNotification } = await import(
        '../cupStartedNotification'
      );
      return sendCupStartedNotification({
        to: 'spiller@example.com',
        playerFirstName: 'Per',
        tournamentName: 'Høst-cup 2026',
        tournamentId: '22222222-2222-2222-2222-222222222222',
        team1Name: 'Bjørketrærne',
        team2Name: 'Granskogen',
        pointsToWin: 10,
      });
    },
  },
  {
    name: 'sendCupFinishedNotification',
    invoke: async () => {
      const { sendCupFinishedNotification } = await import(
        '../cupFinishedNotification'
      );
      return sendCupFinishedNotification({
        to: 'spiller@example.com',
        playerFirstName: 'Per',
        tournamentName: 'Høst-cup 2026',
        tournamentId: '33333333-3333-3333-3333-333333333333',
      });
    },
  },
  {
    name: 'sendDeliverReminderNotification',
    invoke: async () => {
      const { sendDeliverReminderNotification } = await import(
        '../deliverReminderNotification'
      );
      return sendDeliverReminderNotification({
        to: 'spiller@example.com',
        playerFirstName: 'Per',
        gameName: 'Sommercup 2026',
        gameId: '11111111-1111-1111-1111-111111111111',
      });
    },
  },
  {
    name: 'sendLeagueSurveyNotification',
    invoke: async () => {
      const { sendLeagueSurveyNotification } = await import('../leagueSurveyNotification');
      return sendLeagueSurveyNotification({
        to: 'spiller@example.com',
        playerFirstName: 'Kari',
        payload: {
          league_id: '11111111-1111-1111-1111-111111111111',
          league_name: 'Vinterligaen',
          closes_at: '2027-04-11T21:59:00.000Z',
          reminder: false,
        },
        unsubToken: 'tok',
      });
    },
  },
  {
    name: 'sendGameCancelledNotification',
    invoke: async () => {
      const { sendGameCancelledNotification } = await import('../gameCancelledNotification');
      return sendGameCancelledNotification({
        to: 'spiller@example.com',
        playerFirstName: 'Marte',
        gameName: 'Lørdagsrunden',
        teeOffAt: '2026-10-03T07:00:00.000Z',
        courseName: 'Byneset North',
        organizerName: 'Jørgen',
      });
    },
  },
  {
    name: 'sendOrganizerGameNotice',
    invoke: async () => {
      const { sendOrganizerGameNotice } = await import('../organizerGameNotice');
      return sendOrganizerGameNotice({
        to: 'arrangor@example.com',
        recipientFirstName: 'Kari',
        gameName: 'Sommercup 2026',
        gameId: '11111111-1111-1111-1111-111111111111',
        variant: 'all_delivered',
      });
    },
  },
  {
    // #2483: the evening variant builds its status line from the inbox catalog.
    name: 'sendOrganizerGameNotice (evening)',
    invoke: async () => {
      const { sendOrganizerGameNotice } = await import('../organizerGameNotice');
      return sendOrganizerGameNotice({
        to: 'arrangor@example.com',
        recipientFirstName: 'Kari',
        gameName: 'Lørdagsrunden',
        gameId: '11111111-1111-1111-1111-111111111111',
        variant: 'evening',
        status: {
          game_id: '11111111-1111-1111-1111-111111111111',
          game_name: 'Lørdagsrunden',
          tee_off_at: '2026-11-21T08:00:00.000Z',
          confirmed: 7,
          total: 8,
          unanswered_names: ['Ola'],
          unanswered_more: 0,
        },
      });
    },
  },
  {
    // #2450: the line about the round comes from the inbox catalog.
    name: 'sendPlayerEveningReminder',
    invoke: async () => {
      const { sendPlayerEveningReminder } = await import('../playerEveningReminder');
      return sendPlayerEveningReminder({
        to: 'spiller@example.com',
        recipientFirstName: 'Marte',
        reminder: {
          game_id: '11111111-1111-1111-1111-111111111111',
          game_name: 'Lørdagsrunden',
          tee_off_at: '2026-10-03T07:00:00.000Z',
          timezone: 'Europe/Oslo',
          course_name: 'Byneset North',
          tee_name: 'Gul',
          flight_number: 1,
          flight_mates: ['Jonas', 'Anders', 'Kari'],
          flight_mates_more: 0,
        },
      });
    },
  },
  {
    name: 'sendGameMovedNotification',
    invoke: async () => {
      const { sendGameMovedNotification } = await import('../gameMovedNotification');
      return sendGameMovedNotification({
        to: 'spiller@example.com',
        recipientFirstName: 'Marte',
        gameName: 'Lørdagsrunden',
        gameId: '11111111-1111-1111-1111-111111111111',
        teeOffAt: '2026-10-04T07:00:00.000Z',
        courseChanged: false,
      });
    },
  },
  {
    name: 'sendMissingScoreReminderNotification',
    invoke: async () => {
      const { sendMissingScoreReminderNotification } = await import(
        '../missingScoreReminderNotification'
      );
      return sendMissingScoreReminderNotification({
        to: 'spiller@example.com',
        playerFirstName: 'Tore',
        gameName: 'Sommercup 2026',
        gameId: '11111111-1111-1111-1111-111111111111',
        holes: [10],
      });
    },
  },
  {
    name: 'sendGuestClaimNotification',
    invoke: async () => {
      const { sendGuestClaimNotification } = await import(
        '../guestClaimNotification'
      );
      return sendGuestClaimNotification({
        to: 'kari@example.com',
        guestFirstName: 'Kari',
        invitedByName: 'Jørgen',
        gameName: 'Sommercup 2026',
      });
    },
  },
  {
    name: 'sendPaymentReminderNotification',
    invoke: async () => {
      const { sendPaymentReminderNotification } = await import(
        '../paymentReminderNotification'
      );
      return sendPaymentReminderNotification({
        to: 'spiller@example.com',
        playerFirstName: 'Per',
        gameName: 'Sommercup 2026',
        gameId: '11111111-1111-1111-1111-111111111111',
        entryFeeKr: 200,
        paymentLink: '12345',
      });
    },
  },
  // Fiksturene følger kallstedene (app/[locale]/foreslaa-ide/actions.ts og
  // app/[locale]/admin/ideer/actions.ts). sendIdeaBuiltNotification har også
  // egen modultest (#2568); sendIdeaSubmittedNotification har ingen.
  {
    name: 'sendIdeaSubmittedNotification',
    invoke: async () => {
      const { sendIdeaSubmittedNotification } = await import(
        '../ideaSubmittedNotification'
      );
      return sendIdeaSubmittedNotification({
        to: 'admin@example.com',
        adminFirstName: 'Jørgen',
        submitterName: 'Per Spiller',
        text: 'Vis vind på hvert hull',
        locale: null,
      });
    },
  },
  {
    name: 'sendIdeaBuiltNotification',
    invoke: async () => {
      const { sendIdeaBuiltNotification } = await import(
        '../ideaBuiltNotification'
      );
      return sendIdeaBuiltNotification({
        to: 'spiller@example.com',
        name: 'Per',
        locale: null,
        summary: 'Ryder Cup-oppsettet er klart',
        link: '/spillformater',
      });
    },
  },
  // #3074: lib/contact/receiveContactMessage.ts, when no GitHub issue was made.
  {
    name: 'sendContactReceivedNotification',
    invoke: async () => {
      const { sendContactReceivedNotification } = await import(
        '../contactReceivedNotification'
      );
      return sendContactReceivedNotification({
        to: 'admin@example.com',
        adminFirstName: 'Kari',
        locale: null,
      });
    },
  },
] as const;

describe('Resend-kontrakt — alle aktive mail-sendere', () => {
  it.each(senders)('$name overholder Resend-kontrakten', async ({ invoke }) => {
    // (a) Error-propagation — første invocation skal kaste på Resend-feil.
    sendMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'rate-limited' },
    });
    await expect(invoke()).rejects.toThrow(/Resend send failed/);

    // (b) From-format + (c) call-count — fresh invocation etter clear så
    // error-pathens 1 call fra (a) ikke teller med i toHaveBeenCalledTimes.
    sendMock.mockClear();
    await invoke();
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0]![0].from).toBe('Tørny <noreply@tornygolf.no>');
  });

  // #3074: a reply to «Kontakt oss» goes from that address. The override
  // replaces the default sender and is not sent as an extra field.
  it('a from override in the message reaches Resend as the sender', async () => {
    sendMock.mockClear();
    const { sendMail } = await import('../send');
    await sendMail({ from: 'Tørny <kontakt@example.com>', to: 'a@example.com', subject: 's', html: 'h', text: 't' });
    expect(sendMock.mock.calls[0]![0]).toEqual({
      from: 'Tørny <kontakt@example.com>',
      to: 'a@example.com',
      subject: 's',
      html: 'h',
      text: 't',
    });
  });
});

// Resend tillater 10 kall i sekundet per team og svarer 429 med `retry-after`
// over det (resend.com/docs/api-reference/rate-limit, hentet 2026-09-27).
// Nyhetsbrevet 1. september nådde 10 av 27: alle kallene gikk i samme sekund.
// Mocken under speiler grensen på den falske klokka.
const RATE_LIMITED: SendResult = {
  data: null,
  error: { name: 'rate_limit_exceeded', statusCode: 429, message: 'Too many requests' },
  headers: { 'retry-after': '1' },
};

function resendWithTeamLimit() {
  const starts: number[] = [];
  return async (): Promise<SendResult> => {
    const t = Date.now();
    starts.push(t);
    const startedLastSecond = starts.filter((s) => s > t - 1000).length;
    return startedLastSecond > 10
      ? RATE_LIMITED
      : { data: { id: 'mock-id' }, error: null, headers: {} };
  };
}

const digestFixture = {
  to: 'spiller@example.com',
  recipientFirstName: 'Per',
  periodLabel: 'mai 2026',
  updates: [{ title: 'X', body: 'Y' }],
  unsubToken: 'tok',
};

/** Kjører klokka til alt som venter på en timer er ferdig, og melder utfallet. */
async function settleOnFakeClock(work: Promise<unknown>) {
  const outcome = work.then(
    () => 'levert' as const,
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );
  await vi.runAllTimersAsync();
  return outcome;
}

describe('Resend-kontrakt — tempo og nytt forsøk (#2227)', () => {
  beforeEach(() => {
    // Ny modulinstans per test, så avsenderens tempo-tilstand ikke lekker.
    vi.resetModules();
    vi.useFakeTimers({ now: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    sendMock.mockReset();
  });

  it('27 samtidige nyhetsbrev når alle fram', async () => {
    sendMock.mockImplementation(resendWithTeamLimit());
    const { sendProductUpdateDigest } = await import('../productUpdateDigest');

    const all = Promise.allSettled(
      Array.from({ length: 27 }, () => sendProductUpdateDigest(digestFixture)),
    );
    await vi.runAllTimersAsync();
    const results = await all;

    const levert = results.filter((r) => r.status === 'fulfilled').length;
    expect({ levert, avvist: results.length - levert }).toEqual({
      levert: 27,
      avvist: 0,
    });
  });

  it('prøver på nytt etter rate_limit_exceeded og venter retry-after', async () => {
    const startedAt: number[] = [];
    sendMock.mockImplementation(async () => {
      startedAt.push(Date.now());
      return startedAt.length === 1
        ? RATE_LIMITED
        : { data: { id: 'mock-id' }, error: null, headers: {} };
    });
    const { sendProductUpdateDigest } = await import('../productUpdateDigest');

    const outcome = await settleOnFakeClock(sendProductUpdateDigest(digestFixture));

    expect({ outcome, kall: sendMock.mock.calls.length }).toEqual({
      outcome: 'levert',
      kall: 2,
    });
    expect(startedAt[1]! - startedAt[0]!).toBeGreaterThanOrEqual(1000);
  });

  it('gir opp etter tre rate_limit_exceeded på rad', async () => {
    sendMock.mockResolvedValue(RATE_LIMITED);
    const { sendProductUpdateDigest } = await import('../productUpdateDigest');

    const outcome = await settleOnFakeClock(sendProductUpdateDigest(digestFixture));

    expect(outcome).toMatch(/Resend send failed/);
    expect(sendMock).toHaveBeenCalledTimes(3);
  });

  it('prøver ikke på nytt når dagskvoten er brukt opp', async () => {
    sendMock.mockResolvedValue({
      data: null,
      error: { name: 'daily_quota_exceeded', statusCode: 429, message: 'Daily quota exceeded' },
      headers: {},
    });
    const { sendProductUpdateDigest } = await import('../productUpdateDigest');

    const outcome = await settleOnFakeClock(sendProductUpdateDigest(digestFixture));

    expect(outcome).toMatch(/Resend send failed/);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  // Audit 20.11: a caller that remembers who got a mail (the newsletter) must
  // know whether Resend refused it, or whether it may have gone out.
  it.each([
    ['validation_error', 422, 'not_sent'],
    ['daily_quota_exceeded', 429, 'not_sent'],
    ['application_error', null, 'unknown'],
    ['internal_server_error', 500, 'unknown'],
  ] as const)('%s (%s) → outcome %s', async (name, statusCode, outcome) => {
    sendMock.mockResolvedValue({ data: null, error: { name, statusCode, message: 'x' }, headers: {} });
    const { sendMail, MailSendError } = await import('../send');
    const work = sendMail({ to: 'a@example.com', subject: 's', html: 'h', text: 't' }).catch((e) => e);
    await vi.runAllTimersAsync();
    const err = await work;
    expect(err).toBeInstanceOf(MailSendError);
    expect({ outcome: err.outcome, message: err.message }).toEqual({
      outcome,
      message: expect.stringMatching(/^Resend send failed/),
    });
  });

  it('a throw from the SDK itself (the request may have left) → outcome unknown', async () => {
    sendMock.mockRejectedValue(new Error('socket hang up'));
    const { sendMail, MailSendError } = await import('../send');
    const work = sendMail({ to: 'a@example.com', subject: 's', html: 'h', text: 't' }).catch((e) => e);
    await vi.runAllTimersAsync();
    const err = await work;
    expect(err).toBeInstanceOf(MailSendError);
    expect(err.outcome).toBe('unknown');
  });
});
