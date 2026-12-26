// The privacy page, the page about deleting an account, and the deletion itself (#3041). The words are
// the ones the owner is asked about, and the pictures are for them. The account that is deleted is one
// this script makes: a player who arranged a match that never started, in a cup that is gone.
import { cast, check, chromium, db, end, finish, isLocal, login, must, note, out, tee } from './lib.mjs';
const now = Date.now(); const base = process.env.BASE; const at = new Date(now).toISOString();
const rounds = [];
const browser = await chromium.launch();
try {
  // 1. The two public pages, logged out, in Norwegian and English.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, baseURL: base, locale: 'nb-NO' });
  const page = await ctx.newPage();
  const open = async (path, name) => {
    const answer = await page.goto(path, { timeout: 60000 });
    check(`${path} åpner uten innlogging`, `${answer.status()} ${new URL(page.url()).pathname}`, `200 ${path}`);
    await page.locator('h2').first().waitFor({ timeout: 30000 });
    check(`${path} er ikke bredere enn skjermen`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    return page.locator('main').first().innerText();
  };
  const says = (what, text, line) => check(what, text.includes(line), true);

  const privacy = await open('/legal/privacy', '1-personvern');
  says('personvern: omtrentlig posisjon på banen', privacy, 'den omtrentlige posisjonen din på banen, hvis du sier ja når appen spør');
  says('personvern: rundt 1 kilometer', privacy, 'Vi lagrer posisjonen avrundet til rundt 1 kilometer');
  check('personvern: 100 meter står ikke lenger der', privacy.includes('100 meter'), false);
  says('personvern: IP-adressen', privacy, 'sletter den innen 3 dager');
  says('personvern: føringslenken', privacy, 'føringslenken til en gruppe i en cup');
  says('personvern: hvor lenge svarene står', privacy, 'Svarene slettes når ligaen slettes.');

  const about = await open('/legal/slett-konto', '2-om-sletting');
  says('om sletting: posisjonen slettes', about, 'den omtrentlige posisjonen du har sendt fra baner');
  says('om sletting: svarene blir stående uten navn', about, 'Svarene dine på spørreskjemaer om ligaer.');

  says('engelsk personvern: 1 kilometre', await open('/en/legal/privacy', '3-personvern-engelsk'), 'rounded to about 1 kilometre');
  await open('/en/legal/slett-konto', '4-om-sletting-engelsk');
  await ctx.close();

  // 2. An organiser with a round under way, and a planned match that reads it. The cup is deleted.
  if (!isLocal) {
    note('slettingen av en konto: den lager en bruker, og det gjør prøven bare på en lokal base');
  } else {
    const who = await cast(); const t = await tee();
    const email = `torny+slettes-${now}@example.test`;
    const me = must(await db.auth.admin.createUser({ email, email_confirm: true })).user.id;
    must(await db.from('users').update({ name: 'Mona Prøve', hcp_index: 18, handicap_updated_at: at, profile_completed_at: at, gender: 'mens' }).eq('id', me).select('id').single());
    const game = async (row) => {
      const id = must(await db.from('games').insert({
        course_id: t.course_id, tee_box_id: t.id, registration_mode: 'invite_only', registration_type: 'solo', created_by: me, ...row,
      }).select('id').single()).id;
      rounds.push(id);
      return id;
    };
    const round = await game({ name: `TEST-Sletting-runde-${now}`, game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay' }, status: 'active', started_at: new Date(now - 3600000).toISOString() });
    must(await db.from('game_players').insert([me, who.kari.id].map((user_id) => ({ game_id: round, user_id, flight_number: 1, course_handicap: 18, accepted_at: at, submitted_at: at }))).select('user_id'));
    const match = await game({ name: `TEST-Sletting-match-${now}`, game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 }, status: 'scheduled', scheduled_tee_off_at: at, source_game_id: round });

    const mine = await login(browser, base, email, '/profile/slett-konto');
    const blocked = mine.getByTestId('delete-account-blocked');
    await blocked.waitFor({ timeout: 60000 });
    check('runden er i gang: kontoen kan ikke slettes', await blocked.getAttribute('data-block-reason'), 'active_engagements');
    check('teksten sier hva som må gjøres', await mine.getByTestId('delete-account-blocked-banner').innerText(), 'Du arrangerer noe som ikke er avsluttet ennå. Avslutt, avlys eller slett runder, cuper og ligaer først. Etterpå kan du slette kontoen.');
    await mine.screenshot({ path: `${out}/5-sperret.png`, fullPage: true });

    // The round is over. The match still stands as planned, and only an administrator can remove it.
    await finish(round);
    check('matchen står fortsatt som planlagt', must(await db.from('games').select('status').eq('id', match).single()).status, 'scheduled');
    await mine.reload({ timeout: 60000 });
    const submit = mine.getByTestId('delete-account-submit');
    await submit.waitFor({ timeout: 60000 });
    check('runden er ferdig: kontoen kan slettes', await submit.innerText(), 'Slett kontoen min for alltid');
    check('siden viser hvem som slettes', (await mine.locator('main').first().innerText()).includes('Mona Prøve'), true);
    await mine.screenshot({ path: `${out}/6-kan-slettes.png`, fullPage: true });

    await submit.click();
    await mine.waitForURL((u) => u.pathname.endsWith('/login'), { timeout: 60000 });
    const left = must(await db.from('users').select('name, email, deleted_at').eq('id', me).maybeSingle());
    check('kontoen er slettet: navnet og adressen er borte', !left || (Boolean(left.deleted_at) && left.name !== 'Mona Prøve' && left.email !== email), true);
    check('Kari er fortsatt med i runden', must(await db.from('game_players').select('user_id').eq('game_id', round).eq('user_id', who.kari.id)).length, 1);
    await mine.waitForTimeout(1500);
    await mine.screenshot({ path: `${out}/7-slettet.png` });
  }
} finally {
  await browser.close();
  if (rounds.length > 0) must(await db.from('games').update({ status: 'finished', ended_at: new Date().toISOString() }).in('id', rounds).neq('status', 'finished').select('id'));
}
end();
