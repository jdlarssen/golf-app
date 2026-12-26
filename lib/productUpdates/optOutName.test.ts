import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import no from '@/messages/no.json';

// Type A (#3044): `product_updates_unsubscribed_at` stops two mails, the
// monthly digest (`digest.ts`) and the questionnaire (`leagueSurveyNotices.ts`).
// Wherever someone meets the choice, it has the switch's name. The page behind
// the unsubscribe link has its own test (`app/api/unsubscribe/product-update`).
describe.each([
  ['no', no, [/månedsbrev/i, /spørreskjema/i, /på e-post/i]],
  ['en', en, [/monthly digest/i, /questionnaire/i, /by email/i]],
])('the mail opt-out has one name (%s)', (_locale, messages, parts) => {
  const name = messages.profile.monthlyDigestTitle;

  it('the name says both mails, and that it is only the mail', () => {
    for (const part of parts) expect(name).toMatch(part);
  });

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

  // The owner, 25.12.2026: nobody can turn the questionnaire itself off.
  it.each([
    ['the monthly digest', messages.mail.productUpdate.footerHtml],
    ['the monthly digest as text', messages.mail.productUpdate.footerText4],
    ['the questionnaire mail', messages.mail.leagueSurvey.footerHtml],
    ['the questionnaire mail as text', messages.mail.leagueSurvey.footerText4],
  ])('%s says, like the switch, that the questionnaire still comes in Tørny', (_place, text) => {
    expect(text).toContain(messages.profile.monthlyDigestSubtitle);
  });
});
