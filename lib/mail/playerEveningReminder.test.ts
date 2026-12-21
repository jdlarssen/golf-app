import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SendArgs, SendResult } from './__tests__/_helpers';
import type { PlayerEveningReminderParams } from './playerEveningReminder';

// Approval-style tests (Type B, see lib/mail/AGENTS.md): snapshot subject +
// text + body-line HTML per case. The chrome is locked ONCE, on the default
// case. The structural Resend contract lives in __tests__/resend-contract.test.ts.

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

async function send(params: PlayerEveningReminderParams) {
  const { sendPlayerEveningReminder } = await import('./playerEveningReminder');
  await sendPlayerEveningReminder(params);
  return sendMock.mock.calls[0]![0];
}

// The body-line paragraph has unique styling (margin:0 0 24px).
function bodyLineHtml(html: string): string {
  const m = html.match(
    /<p style="font-size:16px;line-height:1\.5;margin:0 0 24px;">\s*([\s\S]*?)\s*<\/p>/,
  );
  if (!m) throw new Error('Body-line paragraph not found in HTML');
  return m[1].trim();
}

const baseParams = {
  to: 'spiller@example.com',
  recipientFirstName: 'Marte',
  reminder: {
    game_id: '11111111-1111-1111-1111-111111111111',
    game_name: 'Lørdagsrunden',
    // Saturday 3 October 2026, 09:00 Oslo.
    tee_off_at: '2026-10-03T07:00:00.000Z',
    timezone: 'Europe/Oslo',
    course_name: 'Byneset North',
    tee_name: 'Gul',
    flight_number: 1,
    flight_mates: ['Jonas', 'Anders', 'Kari'],
    flight_mates_more: 0,
  },
} satisfies PlayerEveningReminderParams;

describe('sendPlayerEveningReminder', () => {
  it('the round tomorrow with time, course, tee and flight, and a link to the round', async () => {
    const payload = await send(baseParams);
    expect(payload.subject).toMatchInlineSnapshot(`"I morgen: Lørdagsrunden"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "I morgen: Lørdagsrunden

      Hei Marte!

      Lørdagsrunden spilles i morgen. 09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Jonas, Anders og Kari.

      Se runden: https://tornygolf.no/runde/11111111-1111-1111-1111-111111111111

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
    expect(bodyLineHtml(payload.html)).toMatchInlineSnapshot(`"<strong>Lørdagsrunden</strong> spilles i morgen. 09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Jonas, Anders og Kari."`);
  });

  it('a round that goes out as one group, no name', async () => {
    const payload = await send({
      ...baseParams,
      recipientFirstName: null,
      reminder: { ...baseParams.reminder, flight_number: null, flight_mates: [] },
    });
    expect(payload.text).toMatchInlineSnapshot(`
      "I morgen: Lørdagsrunden

      Hei!

      Lørdagsrunden spilles i morgen. 09:00 på Byneset North, Gul tee.

      Se runden: https://tornygolf.no/runde/11111111-1111-1111-1111-111111111111

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
    expect(bodyLineHtml(payload.html)).toMatchInlineSnapshot(`"<strong>Lørdagsrunden</strong> spilles i morgen. 09:00 på Byneset North, Gul tee."`);
  });

  it('English recipient', async () => {
    const payload = await send({ ...baseParams, locale: 'en' });
    expect(payload.subject).toMatchInlineSnapshot(`"Tomorrow: Lørdagsrunden"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "Tomorrow: Lørdagsrunden

      Hi Marte!

      Lørdagsrunden is tomorrow. 09:00 at Byneset North. Gul tees, and you tee off in flight 1 with Jonas, Anders and Kari.

      See the round: https://tornygolf.no/en/runde/11111111-1111-1111-1111-111111111111

      Tørny — fire up your golf tournament in a couple of minutes.
      "
    `);
  });

  it('a game name with markup is escaped in the HTML', async () => {
    const payload = await send({
      ...baseParams,
      reminder: { ...baseParams.reminder, game_name: 'Ola & <Kari>' },
    });
    expect(bodyLineHtml(payload.html)).toMatchInlineSnapshot(`"<strong>Ola &amp; &lt;Kari&gt;</strong> spilles i morgen. 09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Jonas, Anders og Kari."`);
  });

  // HTML chrome, locked ONCE. A change to the template shows up here only.
  it('HTML chrome: full template for the default case', async () => {
    const payload = await send(baseParams);
    expect(payload.html).toMatchInlineSnapshot(`
      "<!DOCTYPE html><html lang="no">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>I morgen: Lørdagsrunden</title>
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
                    Runden er i morgen
                  </h2>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
                    Hei Marte!
                  </p>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 24px;">
                    <strong>Lørdagsrunden</strong> spilles i morgen. 09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Jonas, Anders og Kari.
                  </p>
                  <div style="margin:32px 0;">
                    <a href="https://tornygolf.no/runde/11111111-1111-1111-1111-111111111111" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                      Se runden
                    </a>
                  </div>
                  <p style="font-size:13px;color:#4A3F30;line-height:1.5;margin:32px 0 0;border-top:1px solid #E5E0D3;padding-top:24px;">
                    Du får denne meldingen fordi du er med i spillet. Logg inn på <a href="https://tornygolf.no" style="color:#1B4332;text-decoration:underline;">tornygolf.no</a> for å se runden.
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
