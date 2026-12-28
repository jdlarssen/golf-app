// The questionnaire when the player is signed out while the answers are sent (#3044, part 2), and signs in again
// as the same player without the page being loaded anew: is the red message still there? Two ways to be signed out:
// before the press, and while the answers are on their way. The league and the questionnaire are its own.
import { cast, check, chromium, db, end, login, must, note, out, tee } from './lib.mjs';
const day = 86400000; const now = Date.now(); const base = process.env.BASE;
const iso = (at) => new Date(at).toISOString();
const who = await cast(); const t = await tee();
const players = [who.tuva, who.jon, who.even];
const RED = 'Du er logget ut, og svarene er ikke sendt. Logg inn, så ligger de her fortsatt.';

const league = must(await db.from('leagues').insert({
  name: `TEST-Skjema-utlogget-${now}`, season_start: iso(now - 30 * day).slice(0, 10), season_end: iso(now - day).slice(0, 10),
  format: 'stroke', scoring: 'net', standings_model: 'total', course_scope: 'single_course_single_tee', course_id: t.course_id, tee_box_id: t.id,
  status: 'finished', finished_at: iso(now), created_by: who.anne.id,
}).select('id').single()).id;
must(await db.from('league_players').insert(players.map((u) => ({ league_id: league, user_id: u.id }))).select('user_id'));
must(await db.from('league_surveys').insert({ league_id: league, question_set: 'league-v1', opened_at: iso(now), closes_at: iso(now + 14 * day) }).select('league_id').single());

const form = `/liga/${league}/sporreskjema`;
const receipts = async (u) => must(await db.from('league_survey_receipts').select('user_id').eq('league_id', league).eq('user_id', u.id)).length;
/** Next keeps a page one has left, hidden. Only what the player sees counts. */
const seen = (p, id) => p.getByTestId(id).filter({ visible: true });

async function answerAll(p) {
  await seen(p, 'survey-form').waitFor({ timeout: 30000 });
  await p.getByRole('radio', { name: '5', exact: true }).click();
  for (let n = 2; n <= 12; n++) {
    await seen(p, 'survey-forward').click();
    await p.getByText(`Spørsmål ${n} av 12`, { exact: true }).filter({ visible: true }).waitFor({ timeout: 10000 });
  }
  // A press right after the last question came up does not send.
  await p.waitForTimeout(1000);
}

/** Another tab of the same browser: the sign-in is gone for both. */
async function signOutElsewhere(p) {
  const other = await p.context().newPage();
  await other.goto('/profile', { timeout: 60000 });
  await other.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  await other.getByRole('button', { name: 'Logg ut', exact: true }).click();
  await other.waitForURL((u) => u.pathname === '/login', { timeout: 40000 });
  await other.close();
}

/** «Logg inn» in the form, then the code. The run sends no mail, so the step after «Send kode» is opened by the router, as the site does it. */
async function signInFromForm(p, u) {
  await p.getByRole('link', { name: 'Logg inn', exact: true }).filter({ visible: true }).click();
  await p.waitForURL((url) => url.pathname === '/login', { timeout: 30000 });
  const next = new URL(p.url()).searchParams.get('next');
  const code = must(await db.auth.admin.generateLink({ type: 'magiclink', email: u.email })).properties.email_otp;
  await p.evaluate((to) => window.next.router.push(to), `/login?${new URLSearchParams({ step: 'verify', email: u.email, next })}`);
  const field = p.getByLabel('Kode').filter({ visible: true });
  await field.waitFor({ timeout: 30000 });
  await p.waitForTimeout(1500);
  await field.pressSequentially(code, { delay: 40 });
  await p.waitForTimeout(1500);
  if (code.length < 8) await p.getByRole('button', { name: 'Logg inn' }).filter({ visible: true }).click();
  await p.waitForURL((url) => url.pathname.endsWith(form), { timeout: 40000 });
  return next;
}

const browser = await chromium.launch();
try {
  for (const [tag, u, during] of [['logget ut før trykket', players[0], false], ['logget ut mens svarene sendes', players[1], true]]) {
    try {
      const p = await login(browser, base, u.email, form);
      await answerAll(p);
      await p.evaluate(() => { window.proofSamePage = true; });

      if (during) {
        // The answers wait on their way out until the other tab has signed out.
        let caught; let letGo;
        const sending = new Promise((r) => { caught = r; }); const gate = new Promise((r) => { letGo = r; });
        await p.route((url) => url.pathname.endsWith(form), async (route) => {
          if (route.request().method() !== 'POST') return route.fallback();
          caught(true);
          await gate;
          return route.continue();
        });
        await seen(p, 'survey-forward').click();
        check(`${tag}: svarene er på vei`, await Promise.race([sending, p.waitForTimeout(15000).then(() => false)]), true);
        await signOutElsewhere(p);
        letGo();
      } else {
        await signOutElsewhere(p);
        await seen(p, 'survey-forward').click();
      }

      const red = seen(p, 'survey-error');
      await red.waitFor({ timeout: 30000 });
      check(`${tag}: skjemaet sier det`, (await red.innerText()).trim(), RED);
      check(`${tag}: ingen svar er lagret`, await receipts(u), 0);
      await p.waitForTimeout(500);
      await p.screenshot({ path: `${out}/${during ? 3 : 1}-logget-ut.png`, fullPage: true });

      check(`${tag}: «Logg inn» fører tilbake til skjemaet`, (await signInFromForm(p, u)).startsWith(form), true);
      await seen(p, 'survey-form').waitFor({ timeout: 30000 });
      await p.waitForTimeout(3000);
      // Without this the next point says nothing: a page that is loaded anew never has the message.
      check(`${tag}: siden ble ikke lastet på nytt`, await p.evaluate(() => window.proofSamePage === true), true);
      await p.screenshot({ path: `${out}/${during ? 4 : 2}-inne-igjen.png`, fullPage: true });
      check(`${tag}: den røde meldingen er borte etter innloggingen`, await seen(p, 'survey-error').count(), 0);
      console.log(`  ${tag}: spørsmålet spilleren står på: ${(await seen(p, 'survey-progress').innerText()).trim()}`);

      // The answers are there still: the player gets to the end and sends them.
      for (let i = 0; i < 12 && !(await p.getByText('Spørsmål 12 av 12', { exact: true }).filter({ visible: true }).count()); i++) {
        await seen(p, 'survey-forward').click();
        await p.waitForTimeout(400);
      }
      await p.waitForTimeout(1000);
      await seen(p, 'survey-forward').click();
      await seen(p, 'survey-receipt').waitFor({ timeout: 30000 });
      check(`${tag}: svarene sto der, og ble lagret én gang`, await receipts(u), 1);
      await p.context().close();
    } catch (e) {
      const text = [u.email, encodeURIComponent(u.email)].reduce((s, a) => s.replaceAll(a, '<adresse>'), String(e?.message ?? e));
      check(`${tag}: skriptet kom i mål`, text.split('\n').slice(0, 2).join(' ').slice(0, 300), 'ja');
    }
  }
  note('knappen «Send kode»: kjøringen har ingen e-post, så steget etter den er åpnet direkte');
} finally {
  await browser.close();
  must(await db.from('league_surveys').update({ closes_at: iso(Date.now()) }).eq('league_id', league).select('league_id'));
}
end();
