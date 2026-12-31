import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SendArgs, SendResult } from './__tests__/_helpers';
import type { LeagueSurveyNotificationParams } from './leagueSurveyNotification';

// Approval-style tests (Type B, see lib/mail/AGENTS.md): snapshot subject +
// text per case, the HTML locked ONCE. The structural Resend contract lives in
// __tests__/resend-contract.test.ts.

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
});

async function send(params: LeagueSurveyNotificationParams) {
  const { sendLeagueSurveyNotification } = await import('./leagueSurveyNotification');
  await sendLeagueSurveyNotification(params);
  return sendMock.mock.calls[0]![0];
}

const payload = {
  league_id: '11111111-1111-1111-1111-111111111111',
  league_name: 'Vinterligaen',
  closes_at: '2027-04-11T21:59:00.000Z',
  reminder: false,
};
const baseParams = {
  to: 'spiller@example.com',
  playerFirstName: 'Kari',
  payload,
  unsubToken: 'token+with/chars=',
  locale: 'no',
} satisfies LeagueSurveyNotificationParams;

describe('sendLeagueSurveyNotification (#3044)', () => {
  it('norsk, med navn', async () => {
    const mail = await send(baseParams);
    expect(mail.subject).toMatchInlineSnapshot(`"Hva syntes du om Vinterligaen?"`);
    expect(mail.text).toMatchInlineSnapshot(`
      "Hva syntes du om Vinterligaen?

      Hei Kari!

      Vi har 12 spørsmål om ligaen og Tørny. Det tar omtrent 3 minutter å svare. Du kan svare til 11. april.

      Svarene lagres uten navnet ditt. Vi leser dem når skjemaet er stengt, og bare hvis minst 3 har svart.

      Svar på skjemaet: https://tornygolf.no/liga/11111111-1111-1111-1111-111111111111/sporreskjema

      Du får denne e-posten fordi du er med i ligaen.
      Meld deg av månedsbrev og spørreskjema på e-post: https://tornygolf.no/api/unsubscribe/product-update?token=token%2Bwith%2Fchars%3D
      Eller styr det fra profilen din: https://tornygolf.no/profile
      Spørreskjemaer om ligaer får du alltid i Tørny.

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
  });

  it('påminnelsen, uten navn', async () => {
    const mail = await send({ ...baseParams, playerFirstName: null, payload: { ...payload, reminder: true } });
    expect(mail.subject).toMatchInlineSnapshot(`"Skjemaet om Vinterligaen stenger 11. april"`);
    expect(mail.text).toMatchInlineSnapshot(`
      "Skjemaet om Vinterligaen stenger 11. april

      Hei!

      Du har ikke svart ennå. Det tar omtrent 3 minutter. Du kan svare til 11. april.

      Svarene lagres uten navnet ditt. Vi leser dem når skjemaet er stengt, og bare hvis minst 3 har svart.

      Svar på skjemaet: https://tornygolf.no/liga/11111111-1111-1111-1111-111111111111/sporreskjema

      Du får denne e-posten fordi du er med i ligaen.
      Meld deg av månedsbrev og spørreskjema på e-post: https://tornygolf.no/api/unsubscribe/product-update?token=token%2Bwith%2Fchars%3D
      Eller styr det fra profilen din: https://tornygolf.no/profile
      Spørreskjemaer om ligaer får du alltid i Tørny.

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
  });

  it('english', async () => {
    const mail = await send({ ...baseParams, locale: 'en' });
    expect(mail.subject).toMatchInlineSnapshot(`"What did you think of Vinterligaen?"`);
    expect(mail.text).toMatchInlineSnapshot(`
      "What did you think of Vinterligaen?

      Hi Kari!

      We have 12 questions about the league and Tørny. It takes about 3 minutes to answer. You can answer until April 11.

      Your answers are stored without your name. We read them when the questionnaire has closed, and only if at least 3 have answered.

      Answer the questions: https://tornygolf.no/en/liga/11111111-1111-1111-1111-111111111111/sporreskjema

      You're receiving this email because you're in the league.
      Unsubscribe from the monthly digest and questionnaires by email: https://tornygolf.no/api/unsubscribe/product-update?token=token%2Bwith%2Fchars%3D&locale=en
      Or manage it from your profile: https://tornygolf.no/en/profile
      You always get questionnaires about leagues in Tørny.

      Tørny — fire up your golf tournament in a couple of minutes.
      "
    `);
  });

  it('the way out: one-click headers, and the same link in the HTML and the text', async () => {
    const mail = await send(baseParams);
    const url = 'https://tornygolf.no/api/unsubscribe/product-update?token=token%2Bwith%2Fchars%3D';
    expect(mail.headers).toEqual({
      'List-Unsubscribe': `<${url}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    expect(mail.html).toContain(`<a href="${url}"`);
    expect(mail.text).toContain(url);
  });

  it('a league name with markup is escaped in the HTML', async () => {
    const mail = await send({ ...baseParams, payload: { ...payload, league_name: '<b>Liga</b>' } });
    expect(mail.html).not.toContain('<b>Liga');
    expect(mail.html).toContain('&lt;b&gt;Liga');
  });

  // HTML chrome, locked ONCE. A change to the template shows up here only.
  it('HTML chrome: full template for the default case', async () => {
    const mail = await send(baseParams);
    expect(mail.html).toMatchInlineSnapshot(`
      "<!DOCTYPE html><html lang="no">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Hva syntes du om Vinterligaen?</title>
      </head>
      <body style="margin:0;padding:0;background:#F8F6F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1A2E1F;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:#F8F6F0;">
          <tr>
            <td align="center" style="padding:48px 16px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width:480px;background:#ffffff;border-radius:16px;padding:32px;">
                <tr><td>
                  <h1 style="font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:1.1;margin:0 0 8px;color:#1B4332;letter-spacing:-0.01em;">
                    <img src="https://tornygolf.no/brand/wordmark-mail@2x.png" width="88" height="40" alt="Tørny" style="display:block;width:88px;height:40px;border:0;outline:none;text-decoration:none;font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:40px;color:#1B4332;">
                  </h1>
                  <p style="font-size:13px;color:#4A3F30;margin:0 0 32px;">
                    Fyr opp golfturneringen på et par minutter.
                  </p>
                  <h2 style="font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.2;margin:0 0 16px;color:#1A2E1F;font-weight:500;">
                    Hva syntes du om Vinterligaen?
                  </h2>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
                    Hei Kari!
                  </p>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
                    Vi har 12 spørsmål om ligaen og Tørny. Det tar omtrent 3 minutter å svare. Du kan svare til 11. april.
                  </p>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 24px;">
                    Svarene lagres uten navnet ditt. Vi leser dem når skjemaet er stengt, og bare hvis minst 3 har svart.
                  </p>
                  <div style="margin:32px 0;">
                    <a href="https://tornygolf.no/liga/11111111-1111-1111-1111-111111111111/sporreskjema" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                      Svar på skjemaet
                    </a>
                  </div>
                  <p style="font-size:13px;color:#4A3F30;line-height:1.5;margin:32px 0 0;border-top:1px solid #E5E0D3;padding-top:24px;">
                    Du får denne e-posten fordi du er med i ligaen. <a href="https://tornygolf.no/api/unsubscribe/product-update?token=token%2Bwith%2Fchars%3D" style="color:#1B4332;text-decoration:underline;">Meld deg av månedsbrev og spørreskjema på e-post</a>, eller styr det fra <a href="https://tornygolf.no/profile" style="color:#1B4332;text-decoration:underline;">profilen din</a>. Spørreskjemaer om ligaer får du alltid i Tørny.
                  </p>
                </td></tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>"
    `);
  });
});
