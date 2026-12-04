import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SendArgs, SendResult } from './__tests__/_helpers';
import type { ContactReceivedNotificationParams } from './contactReceivedNotification';

// Approval-style tests (Type B, see lib/mail/AGENTS.md): subject + text + the
// body region per case. The mail is the same for every e-mail that comes in:
// its params have no field for the sender, name, subject or text (#3074).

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

async function send(params: ContactReceivedNotificationParams) {
  const { sendContactReceivedNotification } = await import('./contactReceivedNotification');
  await sendContactReceivedNotification(params);
  return sendMock.mock.calls[0]![0];
}

/** Heading through the button: the part that changes per case. */
function mainBodyHtml(html: string): string {
  const start = html.indexOf('<h2 ');
  const end = html.indexOf('</div>', start);
  return html.slice(start, end + '</div>'.length);
}

describe('sendContactReceivedNotification', () => {
  it('norsk: sier bare at det har kommet en henvendelse, og lenker til admin', async () => {
    const payload = await send({ to: 'admin@example.com', adminFirstName: 'Kari', locale: 'no' });
    expect(payload.to).toBe('admin@example.com');
    expect(payload.subject).toMatchInlineSnapshot(`"Ny henvendelse til Kontakt oss"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "Ny henvendelse til Kontakt oss

      Hei Kari!

      Det har kommet en e-post til «Kontakt oss». Du leser og svarer på den i admin.

      Se henvendelsen i admin: https://tornygolf.no/admin/henvendelser

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
    expect(mainBodyHtml(payload.html)).toMatchInlineSnapshot(`
      "<h2 style="font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.2;margin:0 0 16px;color:#1A2E1F;font-weight:500;">
                    Ny henvendelse til Kontakt oss
                  </h2>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
                    Hei Kari!
                  </p>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 24px;">
                    Det har kommet en e-post til «Kontakt oss». Du leser og svarer på den i admin.
                  </p>
                  <div style="margin:32px 0;">
                    <a href="https://tornygolf.no/admin/henvendelser" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                      Se henvendelsen i admin
                    </a>
                  </div>"
    `);
  });

  it('engelsk, uten navn: generisk hilsen', async () => {
    const payload = await send({ to: 'admin@example.com', adminFirstName: null, locale: 'en' });
    expect(payload.subject).toMatchInlineSnapshot(`"New message to Contact us"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "New message to Contact us

      Hi!

      An e-mail has come in to “Contact us”. You read and answer it in admin.

      View the message in admin: https://tornygolf.no/en/admin/henvendelser

      Tørny — fire up your golf tournament in a couple of minutes.
      "
    `);
  });
});
