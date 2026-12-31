// Type A: the privacy page shows every s1 item and every s3 paragraph that the
// message files define, in both languages. A string that exists in no.json but is
// not rendered (or only in one language) is a promise the page does not keep.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import no from '../../../../messages/no.json';
import en from '../../../../messages/en.json';

const source = readFileSync(join(__dirname, 'page.tsx'), 'utf8');
const keysOf = (messages: typeof no, prefix: RegExp) =>
  Object.keys(messages.legal.privacy).filter((k) => prefix.test(k)).sort();

describe.each([
  ['s1 items', /^s1Item\d+$/],
  ['s3 paragraphs', /^s3Para\d+$/],
])('legal.privacy %s', (_name, prefix) => {
  it('exist in Norwegian and English', () => {
    expect(keysOf(en as typeof no, prefix)).toEqual(keysOf(no, prefix));
  });

  it('are all rendered by the page', () => {
    for (const key of keysOf(no, prefix)) {
      expect(source, key).toContain(`t('${key}')`);
    }
  });
});

describe('legal.privacy legal basis', () => {
  // The intro promises a basis «for hvert formål».
  it('shows every line in both languages', () => {
    const prefix = /^legalBasis/;
    expect(keysOf(en as typeof no, prefix)).toEqual(keysOf(no, prefix));
    for (const key of keysOf(no, prefix)) expect(source, key).toMatch(new RegExp(`t(\\.rich)?\\('${key}'`));
  });

  it('covers reports, blocks, accepted terms and IP addresses', () => {
    expect(no.legal.privacy).toHaveProperty('legalBasisSafety', expect.stringMatching(/Rapporter, blokkeringer, godtatte vilkår og IP-adresser.*bokstav f/));
    expect(en.legal.privacy).toHaveProperty('legalBasisSafety', expect.stringMatching(/Reports, blocks, accepted terms and IP addresses.*6\(1\)\(f\)/));
  });
});

describe('legal.deleteAccount blocked deletion', () => {
  it('names the button a scheduled game has', () => {
    for (const m of [no, en]) expect(m.legal.deleteAccount.blockedItem1).toContain(m.game.home.cancelRoundLink);
  });
});

describe('legal.privacy who-sees-it paragraphs', () => {
  it('name the audiences the code lets in', () => {
    const text = Object.entries(no.legal.privacy)
      .filter(([k]) => /^s3Para\d+$/.test(k))
      .map(([, v]) => v)
      .join(' ');
    for (const audience of ['live-lenken', 'Venner', 'klubbmedlemmer', 'Reaksjonene', 'Ideene', 'Æreslista']) {
      expect(text, audience).toContain(audience);
    }
  });

  it('says the entry fee is paid outside Tørny, with the agreement as legal basis, and who sees it', () => {
    for (const [lang, m] of [['no', no], ['en', en]] as const) {
      const p = m.legal.privacy as Record<string, string>;
      expect(p.legalBasisPayment, lang).toMatch(/6/);
      expect(p.s3Para8, lang).toMatch(/Vipps/);
    }
    expect(source).toContain("'legalBasisPayment'");
    expect(no.legal.privacy.s3Para8).toContain('uten å logge inn');
  });

  it('says that ideas are published openly on GitHub without the name', () => {
    expect(no.legal.privacy.s3Para5).toMatch(/GitHub.*uten navnet ditt/);
    expect(en.legal.privacy.s3Para5).toMatch(/GitHub.*without your name/);
    expect(no.legal.privacy.s1Item13).toContain('GitHub');
    expect(en.legal.privacy.s1Item13).toContain('GitHub');
  });

  it('lists GitHub as a processor outside the EEA, with a legal basis for publishing ideas', () => {
    for (const [lang, m] of [['no', no], ['en', en]] as const) {
      const p = m.legal.privacy as Record<string, string>;
      expect(p.processorGithub, lang).toContain('GitHub');
      expect(p.processorsOutsideEea, lang).toContain('GitHub');
      expect(p.legalBasisIdeas, lang).toContain('GitHub');
      expect(p.legalBasisIdeas, lang).toMatch(/6/);
    }
    for (const key of ['processorGithub', 'legalBasisIdeas']) {
      expect(source, key).toContain(`'${key}'`);
    }
  });

  // #3044: anonymize_user (0290) deletes the number; an email that is sent stays sent.
  it('says on the deletion page that the Vipps number is deleted, and that sent emails keep it', () => {
    const slett = readFileSync(join(__dirname, '../slett-konto/page.tsx'), 'utf8');
    expect(slett).toContain("'deletedItem7'");
    for (const [m, mail] of [[no, 'E-poster'], [en, 'emails']] as const) {
      expect(m.legal.deleteAccount.deletedItem7).toContain('Vipps');
      expect(m.legal.deleteAccount.keptItem3).toContain(mail);
    }
  });

  it('says on the deletion page that the GitHub copy stays, and no longer says it in the deleted list', () => {
    const slett = readFileSync(join(__dirname, '../slett-konto/page.tsx'), 'utf8');
    expect(slett).toContain("'keptItem6'");
    for (const m of [no, en]) {
      expect(m.legal.deleteAccount.keptItem6).toContain('GitHub');
      expect(m.legal.deleteAccount.deletedItem3).not.toContain('GitHub');
    }
  });
});

// #3074: e-mail to «Kontakt oss» is stored privately with the reply, read by
// admins and an AI tool for draft replies, received through Resend (which
// keeps it up to 30 days), and deleted after 6 months. The places the policy
// says so, in both languages, as the owner approved them on 04.12.2026.
describe('legal.privacy Kontakt oss', () => {
  it('says what is stored and for how long, who sees it, who receives it and the legal basis', () => {
    for (const [lang, m] of [['no', no], ['en', en]] as const) {
      const p = m.legal.privacy as Record<string, string>;
      expect(p.s1Item17, lang).toMatch(/6/);
      expect(p.s3Para9, lang).toMatch(lang === 'no' ? /administrator/ : /administrators/);
      expect(p.processorResend, lang).toMatch(lang === 'no' ? /tar imot/ : /receives/);
      expect(p.legalBasisContact, lang).toMatch(/6\(1\)\(f\)|bokstav f/);
      expect(p.legalBasisContact, lang).toMatch(/6\(1\)\(c\)|bokstav c/);
      expect(p.processorAnthropic, lang).toMatch(lang === 'no' ? /Kontakt oss/ : /Contact us/);
    }
    expect(source).toContain("'legalBasisContact'");
  });

  it('says the reply is stored too, that a copy may sit in the admin inbox, and how long Resend keeps it', () => {
    expect(no.legal.privacy.s1Item17).toMatch(/Svaret vi sender deg, lagres sammen med e-posten\. Begge slettes 6 måneder/);
    expect(no.legal.privacy.s1Item17).toMatch(/innboksen til administrator/);
    expect(en.legal.privacy.s1Item17).toMatch(/The reply we send you is stored with the email\. Both are deleted 6 months/);
    expect(en.legal.privacy.s1Item17).toMatch(/administrator's inbox/);
    expect(no.legal.privacy.legalBasisContact).toMatch(/Hos Resend ligger e-posten i opptil 30 dager/);
    expect(en.legal.privacy.legalBasisContact).toMatch(/Resend keeps the email for up to 30 days/);
  });

  it('says the address only reaches Anthropic when it is in the text itself', () => {
    expect(no.legal.privacy.processorAnthropic).toMatch(/med mindre du har skrevet den i selve teksten\.$/);
    expect(no.legal.privacy.processorAnthropic).not.toMatch(/men ikke e-postadressen din/);
    expect(en.legal.privacy.processorAnthropic).toMatch(/unless you have written it in the text itself\.$/);
  });

  it('says under «Hvor lenge» that the e-mail is not tied to the account, and keeps the link', () => {
    for (const [lang, m] of [['no', no], ['en', en]] as const) {
      const body = m.legal.privacy.s4Body;
      expect(body, lang).toMatch(lang === 'no' ? /«Kontakt oss», hører ikke til kontoen\. Den slettes 6 måneder/ : /"Contact us" does not belong to your account\. It is deleted 6 months/);
      expect(body, lang).toMatch(/<link>[^<]+<\/link>/);
    }
  });
});

// #3106: a guest player has no account and cannot answer, so guests are named
// in the round reports and the Kavalkade, on legitimate interest. The places
// the policy says so, in both languages, as the owner approved them on
// 18.12.2026.
describe('legal.privacy guests in the AI texts', () => {
  it('names guest players without an account in the texts', () => {
    expect(no.legal.privacy.processorAnthropic).toContain(
      'Spillere som har sagt ja, og gjestespillere uten konto, står med navn i tekstene.',
    );
    expect(no.legal.privacy.processorAnthropic).toContain(
      'Spillnavnet sendes ikke når det nevner en spiller i runden som har konto og ikke har sagt ja.',
    );
    expect(en.legal.privacy.processorAnthropic).toContain(
      'Players who have said yes, and guest players without an account, are named in the texts.',
    );
    expect(en.legal.privacy.processorAnthropic).toContain(
      'The game name is left out when it mentions a player in the round who has an account and has not said yes.',
    );
  });

  it('gives legitimate interest as the basis for a guest, how to object, and what a new account changes', () => {
    expect(no.legal.privacy.legalBasisAi).toMatch(
      /gjestespiller har ingen konto og kan ikke svare\..*berettiget interesse \(artikkel 6 nr\. 1 bokstav f\) i at historien om runden kan nevne alle som spilte\. Gjesten eller arrangøren kan protestere.*Får gjesten en vanlig konto, gjelder svaret gjesten selv gir\./,
    );
    expect(en.legal.privacy.legalBasisAi).toMatch(
      /guest player has no account and cannot answer\..*legitimate interest \(Article 6\(1\)\(f\)\) in the story of the round being able to mention everyone who played\. The guest or the organiser can object.*If the guest gets a regular account, the guest's own answer applies\./,
    );
  });

  it('points from the guest players to the round reports and the cavalcade', () => {
    expect(no.legal.privacy.legalBasisGuests).toMatch(
      /Navnet og resultatene kan også stå i rundereferatet og Kavalkaden, se «Rundereferater og Kavalkaden» over\.$/,
    );
    expect(en.legal.privacy.legalBasisGuests).toMatch(
      /The name and results can also appear in the round report and the cavalcade, see "Round reports and the cavalcade" above\.$/,
    );
  });
});
