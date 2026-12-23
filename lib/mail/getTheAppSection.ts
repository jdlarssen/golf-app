import { appChannels, appLaunchFlag, type AppChannel } from '@/lib/app/appLaunch';
import { STORE_URLS } from '@/lib/app/storeLinks';
import { readTestLinks } from '@/lib/app/testLinks';
import { escapeHtml } from './escapeHtml';
import type { getMailTranslator } from './i18n';

/**
 * «Hent appen» in the invitation mails (#3164). A mail does not know the phone,
 * so it shows both platforms. With no channel both parts are empty and the mail
 * is exactly as without this section.
 *
 * The app links are outlined: «Åpne Tørny» stays the one green button.
 */
export function getTheAppSection(
  t: Awaited<ReturnType<typeof getMailTranslator>>,
  { reopenHint }: { reopenHint: boolean },
): { html: string; text: string } {
  const channels = appChannels(appLaunchFlag(), 'unknown', readTestLinks());
  if (channels.length === 0) return { html: '', text: '' };

  const inTest = channels.filter((c) => c.kind !== 'store').length;
  const intro = t(
    inTest === 0
      ? 'getTheApp.introStore'
      : inTest === channels.length
        ? 'getTheApp.introTest'
        : 'getTheApp.introMixed',
  );
  const blocks = channels.map((c) => block(t, c, inTest < channels.length));
  const reopen = reopenHint ? t('getTheApp.reopen') : '';

  const html = `<div class="get-the-app" style="margin:32px 0 0;border-top:1px solid #E5E0D3;padding-top:24px;">
              <h3 style="font-family:Georgia,'Times New Roman',serif;font-size:19px;line-height:1.2;margin:0 0 8px;color:#1A2E1F;font-weight:500;">${t('getTheApp.title')}</h3>
              <p style="font-size:15px;line-height:1.5;margin:0;color:#4A3F30;">${intro}</p>
              ${blocks.map((b) => b.html).join('\n              ')}${
                reopen
                  ? `\n              <p style="font-size:15px;line-height:1.5;margin:20px 0 0;color:#4A3F30;">${reopen}</p>`
                  : ''
              }
            </div>
            `;

  const text =
    `${t('getTheApp.title')}\n${intro}\n\n` +
    blocks.map((b) => `${b.text}\n\n`).join('') +
    (reopen ? `${reopen}\n\n` : '');

  return { html, text };
}

const PLATFORM_NAMES = { ios: 'iPhone', android: 'Android' } as const;

function paragraph(content: string): string {
  return `<p style="font-size:15px;line-height:1.5;margin:8px 0 0;color:#1A2E1F;">${content}</p>`;
}

function button(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;margin:8px 0 0;border:1px solid #1B4332;border-radius:9999px;padding:12px 20px;font-size:15px;line-height:20px;font-weight:600;color:#1B4332;text-decoration:none;">${label}</a>`;
}

function block(
  t: Awaited<ReturnType<typeof getMailTranslator>>,
  channel: AppChannel,
  mixed: boolean,
): { html: string; text: string } {
  const name = PLATFORM_NAMES[channel.platform];
  const heading = `<p style="font-size:15px;line-height:1.5;margin:20px 0 0;color:#1A2E1F;"><strong>${name}</strong></p>`;

  if (channel.kind === 'androidTest') {
    // With one platform in a store, the intro no longer says «i test».
    const lead = mixed ? t('getTheApp.androidInTest') : '';
    const join = t('getTheApp.androidJoin');
    const open = t('getTheApp.androidOpen');
    const hint = t('getTheApp.androidHint');
    return {
      html: [
        heading,
        ...(lead ? [paragraph(lead)] : []),
        `<ol style="margin:0;padding:0 0 0 20px;font-size:15px;color:#1A2E1F;">`,
        `  <li>${button(channel.groupUrl, join)}</li>`,
        `  <li>${button(channel.testingUrl, open)}</li>`,
        `</ol>`,
        paragraph(hint),
      ].join('\n              '),
      text: [
        name,
        ...(lead ? [lead] : []),
        `1. ${join}: ${channel.groupUrl}`,
        `2. ${open}: ${channel.testingUrl}`,
        hint,
      ].join('\n'),
    };
  }

  const link =
    channel.kind === 'testflight'
      ? { url: channel.url, label: t('getTheApp.testflightLink'), lead: t('getTheApp.testflightHint') }
      : channel.store === 'appStore'
        ? { url: STORE_URLS.appStore, label: t('getTheApp.appStoreLink'), lead: '' }
        : { url: STORE_URLS.googlePlay, label: t('getTheApp.googlePlayLink'), lead: '' };
  return {
    html: [heading, ...(link.lead ? [paragraph(link.lead)] : []), button(link.url, link.label)].join(
      '\n              ',
    ),
    text: [name, ...(link.lead ? [link.lead] : []), `${link.label}: ${link.url}`].join('\n'),
  };
}
