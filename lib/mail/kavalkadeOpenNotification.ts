// «Golfåret 2026 ditt er klart» (#3043 Del 4): the mail that goes with the
// varsel «Kavalkaden er klar» the morning Kavalkaden opens. The button opens
// /kavalkade/{year}.
//
// Sent only to a player who is away and has no device to push to (the league
// rule, #2974), from `runKavalkadeOpenNotices`. Best-effort: a mail failure is
// logged there and never stops the sweep. The varsel already lives in the DB.
//
// Locale-aware: user-visible text comes from the `mail` catalog for the
// recipient's locale. The year goes in as text, so ICU never groups it
// («2 026»).

import { getMailTranslator, resolveMailLocale, mailUrl } from './i18n';
import { sendMail } from './send';
import { mailWordmarkHtml } from './wordmark';
import { escapeHtml } from './escapeHtml';

export type KavalkadeOpenNotificationParams = {
  /** Recipient e-mail address. */
  to: string;
  /** First name of the recipient, for salutation. Null if unknown. */
  name: string | null;
  /** Recipient's locale. Defaults to Norwegian. */
  locale?: string | null;
  /** The year the Kavalkade tells about. */
  year: number;
};

export async function sendKavalkadeOpenNotification(params: KavalkadeOpenNotificationParams): Promise<void> {
  const { to, name, locale } = params;
  const year = String(params.year);
  const loc = resolveMailLocale(locale);
  const t = await getMailTranslator(locale);

  const subject = t('kavalkadeOpen.subject', { year });
  const openUrl = mailUrl(locale, `/kavalkade/${year}`);
  const salutation = name
    ? t('kavalkadeOpen.salutationNamed', { name })
    : t('kavalkadeOpen.salutationGeneric');
  const body = t('kavalkadeOpen.body', { year });

  // The way out of the mail is the push switch, and it lives on the profile.
  const profileUrl = mailUrl(locale, '/profile');
  const footerHtml = t.markup('kavalkadeOpen.footer', {
    year,
    link: (c) => `<a href="${profileUrl}" style="color:#1B4332;text-decoration:underline;">${c}</a>`,
  });
  const footerText = t('kavalkadeOpen.footerText', { year, url: profileUrl });

  const html = `<!DOCTYPE html><html lang="${loc}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#F8F6F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1A2E1F;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:#F8F6F0;">
    <tr>
      <td align="center" style="padding:48px 16px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width:480px;background:#ffffff;border-radius:16px;padding:32px;">
          <tr><td>
            <h1 style="font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:1.1;margin:0 0 8px;color:#1B4332;letter-spacing:-0.01em;">
              ${mailWordmarkHtml()}
            </h1>
            <p style="font-size:13px;color:#4A3F30;margin:0 0 32px;">
              ${t('common.tagline')}
            </p>
            <h2 style="font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.2;margin:0 0 16px;color:#1A2E1F;font-weight:500;">
              ${t('kavalkadeOpen.heading')}
            </h2>
            <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
              ${escapeHtml(salutation)}
            </p>
            <p style="font-size:16px;line-height:1.5;margin:0 0 24px;">
              ${escapeHtml(body)}
            </p>
            <div style="margin:32px 0;">
              <a href="${escapeHtml(openUrl)}" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                ${t('kavalkadeOpen.openButton')}
              </a>
            </div>
            <p style="font-size:13px;color:#4A3F30;line-height:1.5;margin:32px 0 0;border-top:1px solid #E5E0D3;padding-top:24px;">
              ${footerHtml}
            </p>
          </td></tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text =
    `${subject}\n\n` +
    `${salutation}\n\n` +
    `${body}\n\n` +
    `${t('kavalkadeOpen.openButtonText', { url: openUrl })}\n\n` +
    `${footerText}\n\n` +
    `${t('common.footerTagline')}\n`;

  await sendMail({ to, subject, html, text });
}
