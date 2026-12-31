// The questionnaire to a league's players as mail (#3044): «Hva syntes du om
// Vinterligaen?», and the one reminder.
//
// It goes to the players who are away from Tørny, with a push device or not
// (`lib/notifications/leagueSurveyNotices.ts`): an older app has no screen for
// the questionnaire, and the button opens the web page. It does not go to those
// who have turned off «Månedsbrev og spørreskjema på e-post», and the footer and the
// headers show the way out. Best-effort there: a failed mail is logged and
// never undoes the varsel.
//
// Locale-aware (#594): the text comes from the `mail` catalog for the
// recipient's locale, the deadline in Oslo time.

import { LEAGUE_SURVEY, SURVEY_MINUTES } from '@/lib/league/survey';
import { notificationDestination } from '@/lib/notifications/deeplink';
import type { NotificationPayload } from '@/lib/notifications/types';
import { getMailTranslator, mailUrl, resolveMailLocale } from './i18n';
import { sendMail } from './send';
import { mailWordmarkHtml } from './wordmark';
import { escapeHtml } from './escapeHtml';
import { unsubscribeLink } from './unsubscribe';

export type LeagueSurveyNotificationParams = {
  to: string;
  /** First name of the player, for the salutation. Null if unknown. */
  playerFirstName: string | null;
  /** The varsel's own payload, so the mail and the inbox card never drift apart. */
  payload: NotificationPayload<'league_survey'>;
  /** Signed for the recipient, for the link in the footer and the one-click headers. */
  unsubToken: string;
  /** The recipient's locale. Defaults to Norwegian. */
  locale?: string | null;
};

export async function sendLeagueSurveyNotification(params: LeagueSurveyNotificationParams): Promise<void> {
  const { to, playerFirstName, payload, unsubToken, locale } = params;
  const loc = resolveMailLocale(locale);
  const t = await getMailTranslator(locale);

  const closesAt = Date.parse(payload.closes_at);
  const leagueName = payload.league_name;
  const subject = payload.reminder
    ? t('leagueSurvey.subjectReminder', { leagueName, closesAt })
    : t('leagueSurvey.subject', { leagueName });
  const body = payload.reminder
    ? t('leagueSurvey.bodyReminder', { closesAt, minutes: SURVEY_MINUTES })
    : t('leagueSurvey.body', { closesAt, minutes: SURVEY_MINUTES, count: LEAGUE_SURVEY.questions.length });
  const salutation = playerFirstName
    ? t('leagueSurvey.salutationNamed', { name: playerFirstName })
    : t('leagueSurvey.salutationGeneric');
  // The same page the varsel opens.
  const path = notificationDestination({ kind: 'league_survey', payload }) ?? `/liga/${payload.league_id}`;
  const buttonUrl = mailUrl(locale, path);
  const { url: unsubUrl, headers } = unsubscribeLink(unsubToken, locale);
  const profileUrl = mailUrl(locale, '/profile');
  const footerHtml = t.markup('leagueSurvey.footerHtml', {
    link: (c) => `<a href="${unsubUrl}" style="color:#1B4332;text-decoration:underline;">${c}</a>`,
    profile: (c) => `<a href="${profileUrl}" style="color:#1B4332;text-decoration:underline;">${c}</a>`,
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
              ${escapeHtml(subject)}
            </h2>
            <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
              ${escapeHtml(salutation)}
            </p>
            <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
              ${escapeHtml(body)}
            </p>
            <p style="font-size:16px;line-height:1.5;margin:0 0 24px;">
              ${t('leagueSurvey.privacy')}
            </p>
            <div style="margin:32px 0;">
              <a href="${escapeHtml(buttonUrl)}" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                ${t('leagueSurvey.button')}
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
    `${t('leagueSurvey.privacy')}\n\n` +
    `${t('leagueSurvey.buttonText', { url: buttonUrl })}\n\n` +
    `${t('leagueSurvey.footerText1')}\n` +
    `${t('leagueSurvey.footerText2', { url: unsubUrl })}\n` +
    `${t('leagueSurvey.footerText3', { profileUrl })}\n` +
    `${t('leagueSurvey.footerText4')}\n\n` +
    `${t('common.footerTagline')}\n`;

  await sendMail({ to, subject, html, text, headers });
}
