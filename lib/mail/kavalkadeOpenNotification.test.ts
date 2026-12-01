import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SendArgs, SendResult } from './__tests__/_helpers';
import type { KavalkadeOpenNotificationParams } from './kavalkadeOpenNotification';

// Approval-style tests (Type B, see lib/mail/AGENTS.md): snapshot subject +
// text + the body region per case, the chrome locked ONCE. The structural
// Resend contract lives in __tests__/resend-contract.test.ts.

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

async function send(params: KavalkadeOpenNotificationParams) {
  const { sendKavalkadeOpenNotification } = await import('./kavalkadeOpenNotification');
  await sendKavalkadeOpenNotification(params);
  return sendMock.mock.calls[0]![0];
}

/** Heading through the footer: the part that changes per case. */
function mainBodyHtml(html: string): string {
  const start = html.indexOf('<h2 ');
  const end = html.indexOf('</p>', html.indexOf('border-top:1px solid'));
  return html.slice(start, end + '</p>'.length);
}

const baseParams = {
  to: 'spiller@example.com',
  name: 'Kari',
  locale: 'no',
  year: 2026,
} satisfies KavalkadeOpenNotificationParams;

describe('sendKavalkadeOpenNotification (#3043)', () => {
  it('norsk, med navn: året står uten mellomrom, og knappen åpner Kavalkaden', async () => {
    const payload = await send(baseParams);
    expect(payload.subject).toMatchInlineSnapshot(`"Golfåret 2026 ditt er klart"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "Golfåret 2026 ditt er klart

      Hei Kari!

      Kavalkaden er åpen. Der står golfåret 2026 ditt som en kortstokk. Bla gjennom kortene og del dem du liker.

      Åpne Kavalkaden: https://tornygolf.no/kavalkade/2026

      Du får denne e-posten fordi du spilte en runde i Tørny i 2026 og ikke har slått på varsler. Slå dem på i profilen din (https://tornygolf.no/profile), så får du beskjeden som varsel i stedet.

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
    expect(mainBodyHtml(payload.html)).toMatchInlineSnapshot(`
      "<h2 style="font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.2;margin:0 0 16px;color:#1A2E1F;font-weight:500;">
                    Kavalkaden er klar
                  </h2>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
                    Hei Kari!
                  </p>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 24px;">
                    Kavalkaden er åpen. Der står golfåret 2026 ditt som en kortstokk. Bla gjennom kortene og del dem du liker.
                  </p>
                  <div style="margin:32px 0;">
                    <a href="https://tornygolf.no/kavalkade/2026" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                      Åpne Kavalkaden
                    </a>
                  </div>
                  <p style="font-size:13px;color:#4A3F30;line-height:1.5;margin:32px 0 0;border-top:1px solid #E5E0D3;padding-top:24px;">
                    Du får denne e-posten fordi du spilte en runde i Tørny i 2026 og ikke har slått på varsler. Slå dem på i <a href="https://tornygolf.no/profile" style="color:#1B4332;text-decoration:underline;">profilen din</a>, så får du beskjeden som varsel i stedet.
                  </p>"
    `);
  });

  it('uten navn: den generelle hilsenen', async () => {
    const payload = await send({ ...baseParams, name: null });
    expect(payload.text).toMatchInlineSnapshot(`
      "Golfåret 2026 ditt er klart

      Hei!

      Kavalkaden er åpen. Der står golfåret 2026 ditt som en kortstokk. Bla gjennom kortene og del dem du liker.

      Åpne Kavalkaden: https://tornygolf.no/kavalkade/2026

      Du får denne e-posten fordi du spilte en runde i Tørny i 2026 og ikke har slått på varsler. Slå dem på i profilen din (https://tornygolf.no/profile), så får du beskjeden som varsel i stedet.

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
  });

  it('english', async () => {
    const payload = await send({ ...baseParams, locale: 'en' });
    expect(payload.subject).toMatchInlineSnapshot(`"Your 2026 golf year is ready"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "Your 2026 golf year is ready

      Hi Kari!

      The cavalcade is open. Your 2026 golf year is there as a deck of cards. Flip through the cards and share the ones you like.

      Open the cavalcade: https://tornygolf.no/en/kavalkade/2026

      You get this email because you played a round in Tørny in 2026 and have not turned on notifications. Turn them on in your profile (https://tornygolf.no/en/profile) to get the message as a notification instead.

      Tørny — fire up your golf tournament in a couple of minutes.
      "
    `);
  });

  // HTML chrome, locked ONCE. A change to the template shows up here only.
  it('HTML chrome: full template for the default case', async () => {
    const payload = await send(baseParams);
    expect(payload.html).toMatchInlineSnapshot(`
      "<!DOCTYPE html><html lang="no">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Golfåret 2026 ditt er klart</title>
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
                    Kavalkaden er klar
                  </h2>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
                    Hei Kari!
                  </p>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 24px;">
                    Kavalkaden er åpen. Der står golfåret 2026 ditt som en kortstokk. Bla gjennom kortene og del dem du liker.
                  </p>
                  <div style="margin:32px 0;">
                    <a href="https://tornygolf.no/kavalkade/2026" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                      Åpne Kavalkaden
                    </a>
                  </div>
                  <p style="font-size:13px;color:#4A3F30;line-height:1.5;margin:32px 0 0;border-top:1px solid #E5E0D3;padding-top:24px;">
                    Du får denne e-posten fordi du spilte en runde i Tørny i 2026 og ikke har slått på varsler. Slå dem på i <a href="https://tornygolf.no/profile" style="color:#1B4332;text-decoration:underline;">profilen din</a>, så får du beskjeden som varsel i stedet.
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
