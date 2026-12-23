import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { InviteNotificationParams } from './inviteNotification';

// Approval-style tester: snapshot subject + text + body-line HTML per case.
// Når copy endres: kjør `vitest -u` og review diff-en.
//
// Strategi:
//   - `subject` + `text` snapshot-es per case.
//   - HTML body-line-en (det personlige intro-avsnittet) ekstraheres og
//     snapshot-es per case for å verifisere personalisering + HTML-escape.
//   - HTML-chrome (header, button, footer) snapshot-es ÉN gang.

type SendArgs = [
  { from: string; to: string; subject: string; html: string; text: string },
];
type SendResult = {
  data: { id: string } | null;
  error: { message: string } | null;
};
const sendMock = vi.fn<(...args: SendArgs) => Promise<SendResult>>(
  async () => ({ data: { id: 'mock-id' }, error: null }),
);
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: (...args: SendArgs) => sendMock(...args) };
  },
}));

vi.mock('server-only', () => ({}));

beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_API_KEY = 'test-key';
  // The cases below are the mail without «Hent appen», whatever the shell has.
  vi.stubEnv('NEXT_PUBLIC_APP_LAUNCH', undefined);
  vi.stubEnv('APP_TEST_IOS_URL', undefined);
  vi.stubEnv('APP_TEST_ANDROID_GROUP_URL', undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function send(params: InviteNotificationParams) {
  const { sendInviteNotification } = await import('./inviteNotification');
  await sendInviteNotification(params);
  return sendMock.mock.calls[0]![0];
}

// Intro-line-paragrafen har styling `margin:0 0 16px;` — det er TO paragrafer
// med 16px font-size i denne malen, intro (16px-margin) og login-instruks
// (32px-margin). Vi matcher første (intro) ved å låse på 16px-margin.
function bodyLineHtml(html: string): string {
  const m = html.match(
    /<p style="font-size:16px;line-height:1\.5;margin:0 0 16px;">\s*([\s\S]*?)\s*<\/p>/,
  );
  if (!m) throw new Error('Body-line paragraph not found in HTML');
  return m[1].trim();
}

// Modus-hint-callouten (#309) har distinkt 14px-styling, så den kolliderer ikke
// med intro-linjens 16px-regex over.
function modeHintHtml(html: string): string {
  const m = html.match(
    /<p style="font-size:14px;line-height:1\.5;margin:0 0 24px;[^"]*">\s*([\s\S]*?)\s*<\/p>/,
  );
  if (!m) throw new Error('Mode-hint paragraph not found in HTML');
  return m[1].trim();
}

// Frist-linjen (#1179) har unik 15px `<p>`-styling — ingen kollisjon med intro
// (16px) eller modus-hint (14px). Returnerer null når linjen ikke er rendret.
function expiresLineHtml(html: string): string | null {
  const m = html.match(
    /<p style="font-size:15px;line-height:1\.5;margin:24px 0 0;color:#4A3F30;">\s*([\s\S]*?)\s*<\/p>/,
  );
  return m ? m[1].trim() : null;
}

// Fast fjern-fremtidig dato → deterministisk snapshot uavhengig av testens
// kjøretidspunkt. 2099-07-24 10:00Z → Oslo (sommer, +02) → 24. juli 2099.
const FUTURE_EXPIRY = '2099-07-24T10:00:00.000Z';

const baseParams = {
  to: 'venn@example.com',
  invitedByName: 'Jørgen',
} satisfies InviteNotificationParams;

describe('sendInviteNotification', () => {
  it('uten gameName: generisk «Du er invitert til Tørny»-copy', async () => {
    const payload = await send(baseParams);
    expect(payload.subject).toMatchInlineSnapshot(`"Du er invitert til Tørny"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "Du er invitert til Tørny

      Jørgen har invitert deg til en golfturnering i Tørny.

      Gå til https://tornygolf.no/login?email=venn%40example.com, skriv inn denne e-posten, og logg inn med koden du får tilsendt.

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
    expect(bodyLineHtml(payload.html)).toMatchInlineSnapshot(`"<strong>Jørgen</strong> har invitert deg til en golfturnering i Tørny."`);
  });

  it('med gameName: subject + body har spill-konteksten', async () => {
    // #1169: game-scoped invitasjoner sender alltid med invitations.token —
    // login-lenken skal få &invite=<token> så /login viser kontekstkortet.
    const payload = await send({
      ...baseParams,
      gameName: 'Stiklestad 25. mai',
      inviteToken: '11111111-2222-3333-4444-555555555555',
    });
    expect(payload.subject).toMatchInlineSnapshot(`"Du er invitert til Stiklestad 25. mai på Tørny"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "Du er invitert til Stiklestad 25. mai på Tørny

      Jørgen har invitert deg til spillet Stiklestad 25. mai på Tørny.

      Gå til https://tornygolf.no/invitasjon/11111111-2222-3333-4444-555555555555?email=venn%40example.com, skriv inn denne e-posten, og logg inn med koden du får tilsendt.

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
    expect(bodyLineHtml(payload.html)).toMatchInlineSnapshot(`"<strong>Jørgen</strong> har invitert deg til spillet <span style="font-weight:600;">Stiklestad 25. mai</span> på Tørny."`);
  });

  it('med gameName + gameMode: viser modus-hint (navn + sammendrag + lenke) (#309)', async () => {
    const payload = await send({
      ...baseParams,
      gameName: 'Stiklestad 25. mai',
      gameMode: 'best_ball',
    });
    expect(payload.text).toMatchInlineSnapshot(`
      "Du er invitert til Stiklestad 25. mai på Tørny

      Jørgen har invitert deg til spillet Stiklestad 25. mai på Tørny.

      Spillform: Best ball — Dere er to på lag, og på hvert hull teller bare den beste nettoscoren av dere to.
      Les mer om spillformene: https://tornygolf.no/spillformater

      Gå til https://tornygolf.no/login?email=venn%40example.com, skriv inn denne e-posten, og logg inn med koden du får tilsendt.

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
    expect(modeHintHtml(payload.html)).toMatchInlineSnapshot(`
      "<strong>Spillform: Best ball</strong><br>
                    Dere er to på lag, og på hvert hull teller bare den beste nettoscoren av dere to.<br>
                    <a href="https://tornygolf.no/spillformater" style="color:#1B4332;font-weight:600;text-decoration:underline;">Les mer om spillformene</a>"
    `);
  });

  it('ukjent gameMode: ingen modus-hint, mail uendret', async () => {
    const payload = await send({
      ...baseParams,
      gameName: 'Stiklestad 25. mai',
      gameMode: 'not_a_real_mode',
    });
    expect(payload.html).not.toContain('Spillform:');
    expect(payload.text).not.toContain('Spillform:');
  });

  it('gameMode uten gameName (åpen invitasjon): ingen modus-hint', async () => {
    const payload = await send({ ...baseParams, gameMode: 'best_ball' });
    expect(payload.html).not.toContain('Spillform:');
    expect(payload.text).not.toContain('Spillform:');
  });

  it('escaper HTML i gameName + invitedByName i body-line', async () => {
    const payload = await send({
      ...baseParams,
      gameName: '<script>alert("x")</script>',
    });
    expect(payload.subject).toMatchInlineSnapshot(`"Du er invitert til <script>alert("x")</script> på Tørny"`);
    expect(bodyLineHtml(payload.html)).toMatchInlineSnapshot(`"<strong>Jørgen</strong> har invitert deg til spillet <span style="font-weight:600;">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</span> på Tørny."`);
    // Plain-text-grenen bevarer rå-strengen siden den ikke rendres som HTML.
    expect(payload.text).toMatchInlineSnapshot(`
      "Du er invitert til <script>alert("x")</script> på Tørny

      Jørgen har invitert deg til spillet <script>alert("x")</script> på Tørny.

      Gå til https://tornygolf.no/login?email=venn%40example.com, skriv inn denne e-posten, og logg inn med koden du får tilsendt.

      Tørny — fyr opp golfturneringen på et par minutter.
      "
    `);
  });

  // ─────────────────────────────────────────────────────────────────────
  // Engelsk (locale: 'en') — Fase M. Beviser at katalog-rendringen flipper
  // subject + text + body til engelsk. Chrome er strukturelt locale-identisk,
  // så ingen egen EN-chrome-lås (den norske over dekker strukturen).
  // ─────────────────────────────────────────────────────────────────────

  it('locale en, uten gameName: engelsk generisk copy', async () => {
    const payload = await send({ ...baseParams, locale: 'en' });
    expect(payload.subject).toMatchInlineSnapshot(`"You're invited to Tørny"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "You're invited to Tørny

      Jørgen has invited you to a golf tournament on Tørny.

      Go to https://tornygolf.no/en/login?email=venn%40example.com, enter this email address, and log in with the code we send you.

      Tørny — fire up your golf tournament in a couple of minutes.
      "
    `);
    expect(bodyLineHtml(payload.html)).toMatchInlineSnapshot(`"<strong>Jørgen</strong> has invited you to a golf tournament on Tørny."`);
  });

  it('locale en, med gameName: engelsk spill-kontekst', async () => {
    const payload = await send({
      ...baseParams,
      locale: 'en',
      gameName: 'Stiklestad 25. mai',
      inviteToken: '11111111-2222-3333-4444-555555555555',
    });
    expect(payload.subject).toMatchInlineSnapshot(`"You're invited to Stiklestad 25. mai on Tørny"`);
    expect(payload.text).toMatchInlineSnapshot(`
      "You're invited to Stiklestad 25. mai on Tørny

      Jørgen has invited you to Stiklestad 25. mai on Tørny.

      Go to https://tornygolf.no/en/invitasjon/11111111-2222-3333-4444-555555555555?email=venn%40example.com, enter this email address, and log in with the code we send you.

      Tørny — fire up your golf tournament in a couple of minutes.
      "
    `);
    expect(bodyLineHtml(payload.html)).toMatchInlineSnapshot(`"<strong>Jørgen</strong> has invited you to <span style="font-weight:600;">Stiklestad 25. mai</span> on Tørny."`);
  });

  it('locale en, med gameMode: engelsk modus-hint + /en/-lenker', async () => {
    const payload = await send({
      ...baseParams,
      locale: 'en',
      gameName: 'Stiklestad 25. mai',
      gameMode: 'best_ball',
    });
    expect(payload.text).toMatchInlineSnapshot(`
      "You're invited to Stiklestad 25. mai on Tørny

      Jørgen has invited you to Stiklestad 25. mai on Tørny.

      Game format: Best ball — You play as a pair, and on each hole only the better net score of the two of you counts.
      Learn more about the formats: https://tornygolf.no/en/spillformater

      Go to https://tornygolf.no/en/login?email=venn%40example.com, enter this email address, and log in with the code we send you.

      Tørny — fire up your golf tournament in a couple of minutes.
      "
    `);
    expect(modeHintHtml(payload.html)).toMatchInlineSnapshot(`
      "<strong>Game format: Best ball</strong><br>
                    You play as a pair, and on each hole only the better net score of the two of you counts.<br>
                    <a href="https://tornygolf.no/en/spillformater" style="color:#1B4332;font-weight:600;text-decoration:underline;">Learn more about the formats</a>"
    `);
  });

  // ─────────────────────────────────────────────────────────────────────
  // Frist-linje (#1179 — mild tap-aversjon). expiresAt satt + i fremtiden →
  // vennlig absolutt dato i html + text. Fortid/mangler → linjen utelates.
  // ─────────────────────────────────────────────────────────────────────

  it('expiresAt i fremtiden: viser frist-linje med lokalisert dato', async () => {
    const payload = await send({
      ...baseParams,
      gameName: 'Stiklestad 25. mai',
      inviteToken: '11111111-2222-3333-4444-555555555555',
      expiresAt: FUTURE_EXPIRY,
    });
    expect(expiresLineHtml(payload.html)).toMatchInlineSnapshot(
      `"Invitasjonen din gjelder til 24. juli 2099."`,
    );
    expect(payload.text).toContain('Invitasjonen din gjelder til 24. juli 2099.');
  });

  it('expiresAt i fortid (resend av utløpt): ingen frist-linje', async () => {
    const payload = await send({
      ...baseParams,
      gameName: 'Stiklestad 25. mai',
      expiresAt: '2020-01-01T00:00:00.000Z',
    });
    expect(expiresLineHtml(payload.html)).toBeNull();
    expect(payload.text).not.toContain('gjelder til');
  });

  it('uten expiresAt: ingen frist-linje (defensivt)', async () => {
    const payload = await send({ ...baseParams, gameName: 'Stiklestad 25. mai' });
    expect(expiresLineHtml(payload.html)).toBeNull();
    expect(payload.text).not.toContain('gjelder til');
  });

  it('locale en, expiresAt i fremtiden: engelsk frist-linje', async () => {
    const payload = await send({
      ...baseParams,
      locale: 'en',
      gameName: 'Stiklestad 25. mai',
      expiresAt: FUTURE_EXPIRY,
    });
    expect(expiresLineHtml(payload.html)).toMatchInlineSnapshot(
      `"Your invitation is open until 24 July 2099."`,
    );
    expect(payload.text).toContain('Your invitation is open until 24 July 2099.');
  });

  // ─────────────────────────────────────────────────────────────────────
  // HTML chrome — låses ÉN gang (uten gameName-grenen).
  // ─────────────────────────────────────────────────────────────────────

  it('HTML chrome: full template for uten-gameName-case', async () => {
    const payload = await send(baseParams);
    expect(payload.html).toMatchInlineSnapshot(`
      "<!DOCTYPE html><html lang="no">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Du er invitert til Tørny</title>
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
                    Du er invitert
                  </h2>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">
                    <strong>Jørgen</strong> har invitert deg til en golfturnering i Tørny.
                  </p>
                  <p style="font-size:16px;line-height:1.5;margin:0 0 32px;">
                    For å komme i gang: gå til <a href="https://tornygolf.no/login?email=venn%40example.com" style="color:#1B4332;font-weight:600;text-decoration:underline;">tornygolf.no</a>, skriv inn denne e-posten, og logg inn med koden du får tilsendt.
                  </p>
                  <div style="margin:32px 0;">
                    <a href="https://tornygolf.no/login?email=venn%40example.com" style="display:inline-block;background:#1B4332;color:#F8F6F0;text-decoration:none;padding:14px 24px;border-radius:9999px;font-weight:600;font-size:15px;">
                      Åpne Tørny
                    </a>
                  </div>
                  <p style="font-size:13px;color:#4A3F30;line-height:1.5;margin:32px 0 0;border-top:1px solid #E5E0D3;padding-top:24px;">
                    Har du ikke en golfvenn ved navn Jørgen? Ignorer denne meldingen.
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

  // Strukturelle Resend-kontrakter (error-propagation, to/from, call-count)
  // dekkes av gameFinishedNotification.test.ts som kanonisk demonstrasjon.
  // Konsolideres til lib/mail/__tests__/resend-contract.test.ts i issue #263.

  it('no inviter name: the fallback comes in the recipient\'s language, as organiser or friend', async () => {
    const organiser = await send({ ...baseParams, invitedByName: null, locale: 'en' });
    expect(bodyLineHtml(organiser.html)).toMatchInlineSnapshot(`"<strong>An organiser</strong> has invited you to a golf tournament on Tørny."`);
    sendMock.mockClear();
    const friend = await send({ ...baseParams, invitedByName: null, inviterFallback: 'friend', locale: 'en' });
    expect(bodyLineHtml(friend.html)).toMatchInlineSnapshot(`"<strong>A friend</strong> has invited you to a golf tournament on Tørny."`);
  });
});

// ─── «Hent appen» (#3164) ──────────────────────────────────────────────────
// Made-up links only: the real ones are never written in this repo.

function appSectionHtml(html: string): string | null {
  const m = html.match(/<div class="get-the-app"[^>]*>\s*([\s\S]*?)\s*<\/div>/);
  return m ? m[1] : null;
}

describe('sendInviteNotification, «Hent appen»', () => {
  const IOS = 'https://testflight.apple.com/join/EXAMPLE1';
  const GROUP = 'https://groups.google.com/g/example-testers';
  const game = {
    ...baseParams,
    gameName: 'Stiklestad 25. mai',
    inviteToken: '11111111-2222-3333-4444-555555555555',
  };

  it.each<[string, string | undefined, string | undefined, string | undefined, string]>([
    ['both tests, Norwegian', undefined, IOS, GROUP, 'no'],
    ['both tests, English', undefined, IOS, GROUP, 'en'],
    ['iPhone only', undefined, IOS, undefined, 'no'],
    ['switch ios: App Store and the Android test', 'ios', IOS, GROUP, 'no'],
    ['switch on: both stores', 'on', IOS, GROUP, 'no'],
  ])('%s', async (_name, flag, ios, group, locale) => {
    vi.stubEnv('NEXT_PUBLIC_APP_LAUNCH', flag);
    vi.stubEnv('APP_TEST_IOS_URL', ios);
    vi.stubEnv('APP_TEST_ANDROID_GROUP_URL', group);
    const payload = await send({ ...game, locale });
    expect(payload.text).toMatchSnapshot('text');
    expect(appSectionHtml(payload.html)).toMatchSnapshot('section');
  });

  it('without a round there is no «tap again» line', async () => {
    vi.stubEnv('APP_TEST_IOS_URL', IOS);
    const payload = await send(baseParams);
    expect(payload.text).toMatchSnapshot('text');
  });
});
