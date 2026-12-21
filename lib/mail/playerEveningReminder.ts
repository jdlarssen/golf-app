// Reminds a player of a scheduled round the evening before (#2450): «I morgen:
// Lørdagsrunden», with the time, course, tee and flight.
//
// Sent from lib/notifications/playerEveningReminder.ts, and ONLY when the player
// is off-app (notify() returns shouldAlsoSendMail); a player in the app gets
// the in-app varsel and push alone (the owner's answer 2026-12-21: «Ja, e-post
// også», as the other varsler). Best-effort: the caller catches and logs, and a
// mail error never reaches the sweep that set it off.
//
// Locale-aware (#594): the text comes from the `mail` catalog for the
// recipient's locale. The line about the round is the inbox card's detail,
// from the same catalog, so the two cannot say different things.

import { createTranslator } from 'next-intl';
import { buildNotificationText, type NotificationTranslator } from '@/lib/notifications/cardContent';
import type { NotificationPayload } from '@/lib/notifications/types';
import { gameMailUrl, getMailMessages, getMailTranslator, resolveMailLocale, mailUrl } from './i18n';
import { sendMail } from './send';
import { mailWordmarkHtml } from './wordmark';
import { escapeHtml } from './escapeHtml';

export type PlayerEveningReminderParams = {
  to: string;
  /** First name of the player, for "Hei <name>!" salutation. Null if unknown. */
  recipientFirstName: string | null;
  /** The varsel's payload: the mail says what the inbox card says. */
  reminder: NotificationPayload<'player_evening_reminder'>;
  /** The recipient's locale (#594). Usually undefined → Norwegian. */
  locale?: string | null;
};

export async function sendPlayerEveningReminder(params: PlayerEveningReminderParams): Promise<void> {
  const { to, recipientFirstName, reminder, locale } = params;
  const loc = resolveMailLocale(locale);
  const t = await getMailTranslator(locale);
  const gameName = reminder.game_name;

  // «09:00 på Byneset North. Gul tee, og du går ut i flight 1 med Marte, Jonas
  // og Anders.», on the round's clock.
  const detail = buildNotificationText(
    'player_evening_reminder',
    reminder,
    createTranslator({
      locale: loc,
      messages: await getMailMessages(loc),
      namespace: 'inbox',
      timeZone: 'Europe/Oslo',
    }) as unknown as NotificationTranslator,
    loc,
  ).detail;

  const subject = t('playerEveningReminder.subject', { gameName });
  const gameUrl = gameMailUrl(locale, reminder.game_id);
  const homeUrl = mailUrl(locale, '');

  const salutation = recipientFirstName
    ? t('playerEveningReminder.salutationNamed', { name: recipientFirstName })
    : t('playerEveningReminder.salutationGeneric');

  const bodyHtml = t.markup('playerEveningReminder.body', {
    gameName: escapeHtml(gameName),
    detail: escapeHtml(detail),
    strong: (c) => `<strong>${c}</strong>`,
  });
  const bodyText = t('playerEveningReminder.bodyText', { gameName, detail });

  const footerHtml = t.markup('playerEveningReminder.footer', {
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
              ${t('playerEveningReminder.heading')}
            </h2>
            <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
              ${escapeHtml(salutation)}
            </p>
            <p style="font-size:16px;line-height:1.5;margin:0 0 24px;">
              ${bodyHtml}
            </p>
            <div style="margin:32px 0;">
              <a href="${gameUrl}" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                ${t('playerEveningReminder.button')}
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
    `${bodyText}\n\n` +
    `${t('playerEveningReminder.buttonText', { url: gameUrl })}\n\n` +
    `${t('common.footerTagline')}\n`;

  await sendMail({
    to,
    subject,
    html,
    text,
  });
}
