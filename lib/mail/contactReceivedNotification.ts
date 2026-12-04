// #3074: tells an admin that an e-mail has come in to «Kontakt oss», when no
// GitHub issue could be made (no token, or GitHub failed).
//
// The mail carries NOTHING from the e-mail: no sender, no name, no subject and
// no text. Its params have no field for any of them, so a caller cannot pass
// them. The admin reads the message in /admin/henvendelser.
//
// Best-effort like ideaSubmittedNotification: the caller wraps the sends in
// Promise.allSettled, and the row is stored before this runs.

import { getMailTranslator, resolveMailLocale, mailUrl } from './i18n';
import { sendMail } from './send';
import { mailWordmarkHtml } from './wordmark';
import { escapeHtml } from './escapeHtml';

export type ContactReceivedNotificationParams = {
  /** Admin recipient e-mail address. */
  to: string;
  /** First name of the admin, for salutation. Null if unknown. */
  adminFirstName: string | null;
  /** Recipient's locale. Defaults to Norwegian. */
  locale?: string | null;
};

export async function sendContactReceivedNotification(
  params: ContactReceivedNotificationParams,
): Promise<void> {
  const { to, adminFirstName, locale } = params;
  const loc = resolveMailLocale(locale);
  const t = await getMailTranslator(locale);

  const subject = t('contactReceived.subject');
  const adminUrl = mailUrl(locale, '/admin/henvendelser');
  const homeUrl = mailUrl(locale, '');

  const salutation = adminFirstName
    ? t('contactReceived.salutationNamed', { name: adminFirstName })
    : t('contactReceived.salutationGeneric');

  const footerHtml = t.markup('contactReceived.footer', {
    link: (c) =>
      `<a href="${homeUrl}" style="color:#1B4332;text-decoration:underline;">${c}</a>`,
  });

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
              ${escapeHtml(t('contactReceived.heading'))}
            </h2>
            <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
              ${escapeHtml(salutation)}
            </p>
            <p style="font-size:16px;line-height:1.5;margin:0 0 24px;">
              ${escapeHtml(t('contactReceived.body'))}
            </p>
            <div style="margin:32px 0;">
              <a href="${adminUrl}" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                ${escapeHtml(t('contactReceived.openAdmin'))}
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

  const textBody =
    `${subject}\n\n` +
    `${salutation}\n\n` +
    `${t('contactReceived.body')}\n\n` +
    `${t('contactReceived.openAdminText', { url: adminUrl })}\n\n` +
    `${t('common.footerTagline')}\n`;

  await sendMail({ to, subject, html, text: textBody });
}
