import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import no from '@/messages/no.json';

// Type A (#3044): `product_updates_unsubscribed_at` stops two mails, the
// monthly digest (`digest.ts`) and the questionnaire (`leagueSurveyNotices.ts`).
// Wherever someone meets the choice, it has the switch's name.
describe.each([
  ['no', no],
  ['en', en],
])('the mail opt-out has one name (%s)', (_locale, messages) => {
  const name = messages.profile.monthlyDigestTitle;

  it.each([
    ['the switch for a screen reader', messages.profile.monthlyDigestAriaLabel],
    ['the monthly digest', messages.mail.productUpdate.footerHtml],
    ['the monthly digest as text', messages.mail.productUpdate.footerText2],
    ['the questionnaire mail', messages.mail.leagueSurvey.footerHtml],
    ['the questionnaire mail as text', messages.mail.leagueSurvey.footerText2],
    ['the admin, before sending the questionnaire', messages.adminLeagueSurvey.sendBody],
    ['the privacy page', messages.legal.privacy.legalBasisDigest],
    ['the page about deleting the account', messages.legal.deleteAccount.keptItem5],
  ])('%s', (_place, text) => {
    expect(text.toLowerCase()).toContain(name.toLowerCase());
  });
});
