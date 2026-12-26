// The eight browser walks for «gamle verdier PR 2», and the countdown at login. ONLY=1,4 runs some of them.
// Makes its own league and rounds, sets them to finished, and deletes nothing. Every walk stands by itself.
import { cast, check as say, chromium, db, end, login, must, note, out, tee } from './lib.mjs';
const BASE = process.env.BASE; const only = process.env.ONLY?.split(',').map(Number);
const who = await cast(); const t = await tee(); const stamp = Date.now();
const browser = await chromium.launch();
async function walk(n, title, run) {
  if (only && !only.includes(n)) return;
  console.log(`\n${n}. ${title}`);
  try { await run(); } catch (e) {
    say(`${n} kjørte ferdig`, `stoppet: ${String(e.message ?? e).split('\n')[0]}`, 'ja');
    // The page as it stood, or the next walk hides why this one stopped.
    for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) await page.screenshot({ path: `${out}/stoppet-${n}-${i + 1}.png`, timeout: 5000 }).catch(() => {});
  }
  // A walk that stopped leaves its page open.
  for (const ctx of browser.contexts()) await ctx.close();
}
/** Next's own navigation: the page that is left stays alive, hidden. */
const go = async (page, path) => { await page.evaluate((p) => window.next.router.push(p), path); const want = new URL(path, BASE).pathname; await page.waitForURL((u) => u.pathname === want, { timeout: 40000 }); await page.waitForTimeout(2500); };
const back = async (page) => { await page.goBack(); await page.waitForTimeout(2500); };
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` });
/** The hidden pages are in the document too, so only what is shown counts. */
const field = (page, name) => page.evaluate((n) => [...document.querySelectorAll(`[name="${n}"]`)].filter((e) => e.closest('form')?.checkVisibility()).at(-1)?.value ?? '', name);
const seen = (page, id) => page.locator(`[data-testid="${id}"]:visible`);
const step = (page) => Number(new URL(page.url()).searchParams.get('step') ?? 1);
const next = async (page) => { const from = step(page); await seen(page, 'wizard-next').last().click(); await page.waitForFunction((s) => Number(new URL(location.href).searchParams.get('step') ?? 1) !== s, from, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1500); return step(page); };
const pickCourse = async (page, not) => {
  await seen(page, 'course-search').first().click(); await page.waitForTimeout(600);
  const options = seen(page, 'course-search-option'); const ids = await options.evaluateAll((all) => all.map((e) => e.dataset.courseId));
  await options.nth(Math.max(0, ids.findIndex((id) => id !== not))).click(); await page.waitForTimeout(600);
  await seen(page, 'tee-button').first().click(); await page.waitForTimeout(800);
};
/** From an empty wizard to step 4, with a format and a course. */
const fill = async (page) => {
  await seen(page, 'intent-tile-kompis').click(); await page.waitForTimeout(2000);
  if (step(page) === 1) await next(page);
  if (await seen(page, 'format-row').count()) await seen(page, 'format-row').first().click();
  await page.waitForTimeout(600); await next(page); await pickCourse(page); return next(page);
};
const drafts = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => /draft|utkast/i.test(k)).length);
const kari = async (path) => login(browser, BASE, who.kari.email, path);

await walk(1, 'Et slettet utkast er borte', async () => {
  const page = await kari('/opprett-spill'); await page.waitForTimeout(2500);
  say('kommet til steg', await fill(page), 4);
  await go(page, '/'); say('kortet på Hjem', await seen(page, 'resume-draft-card').count(), 1);
  await seen(page, 'resume-draft-delete').click(); await seen(page, 'delete-draft-confirm').click(); await page.waitForTimeout(3000);
  await go(page, '/opprett-spill'); await shot(page, '1');
  say('banen i veiviseren', await field(page, 'course_id'), ''); say('steget', step(page), 1);
  await page.waitForTimeout(1500); say('utkast lagret', await drafts(page), 0);
  await go(page, '/'); say('kortet på Hjem etterpå', await seen(page, 'resume-draft-card').count(), 0);
  await page.context().close();
});

await walk(2, 'Lenkene til veiviseren', async () => {
  const page = await kari('/opprett-spill'); await page.waitForTimeout(2500);
  await fill(page); const course = await field(page, 'course_id');
  const club = must(await db.from('group_members').select('group_id, role').eq('user_id', who.kari.id).limit(1))[0]?.group_id;
  if (!club) return note('Kari er ikke med i en klubb: klubblenka er ikke prøvd');
  await go(page, '/'); await go(page, `/opprett-spill?klubb=${club}`);
  say('klubben er valgt', await field(page, 'group_id'), club); say('banen er tom', await field(page, 'course_id'), ''); await shot(page, '2-klubb');
  await go(page, '/'); say('utkastet ligger der etter en titt', await seen(page, 'resume-draft-card').count(), 1);
  await go(page, '/opprett-spill?intent=cup'); await page.waitForTimeout(1500);
  await go(page, '/'); say('utkastet ligger der etter «Ny cup»', await seen(page, 'resume-draft-card').count(), 1);
  await seen(page, 'resume-draft-continue').click(); await page.waitForURL(/opprett-spill/); await page.waitForTimeout(3000);
  say('«Fortsett» gir banen tilbake', await field(page, 'course_id'), course);
  // All the steps on the club's link, by way of «Opprett ny bane».
  await go(page, '/'); await go(page, `/opprett-spill?klubb=${club}`);
  if (step(page) === 1) await next(page);
  if (await seen(page, 'format-row').count()) await seen(page, 'format-row').first().click();
  const mode = await field(page, 'game_mode'); await page.waitForTimeout(600); await next(page); await pickCourse(page);
  const chosen = await field(page, 'course_id');
  await go(page, '/opprett-bane'); await back(page);
  say('banen står etter turen til «Opprett ny bane»', await field(page, 'course_id'), chosen); say('formatet står', await field(page, 'game_mode'), mode); say('klubben står', await field(page, 'group_id'), club);
  say('neste steg', await next(page), 4); say('banen står på steg 4', await field(page, 'course_id'), chosen); await shot(page, '2-steg4');
  await page.context().close();
});

await walk(3, 'Revansje og «Som sist»', async () => {
  // A round of its own, finished before anybody opens it. The site keeps a round it has shown for 15 minutes, so one that
  // another proof opened and then finished in the database can still count as not finished.
  const old = { course_id: t.course_id, id: must(await db.from('games').insert({ name: `TEST-Revansje-${stamp}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', status: 'active', created_by: who.kari.id }).select('id').single()).id };
  must(await db.from('game_players').insert(['kari', 'ola'].map((k) => ({ game_id: old.id, user_id: who[k].id, flight_number: 1, course_handicap: 18, accepted_at: new Date().toISOString() }))).select('user_id'));
  must(await db.from('games').update({ status: 'finished', ended_at: new Date().toISOString() }).eq('id', old.id).select('id').single()); console.log('  runde', old.id);
  const page = await kari('/');
  for (const param of ['fra', 'sist']) {
    // By way of Home: `go` waits for the path, and the wizard has the same one on both links.
    await go(page, '/'); await go(page, `/opprett-spill?${param}=${old.id}`);
    say(`?${param}= åpner på banen fra runden`, await field(page, 'course_id'), old.course_id);
    for (let i = 0; i < 5 && step(page) < 3; i++) await next(page);
    if (step(page) !== 3) { say(`?${param}= steg`, step(page), 3); continue; }
    await pickCourse(page, old.course_id); const chosen = await field(page, 'course_id');
    if (chosen === old.course_id) note('det finnes bare én bane: byttet er ikke prøvd');
    for (let i = 0; i < 3 && step(page) < 5; i++) await next(page);
    say(`?${param}= banen du byttet til, på steg ${step(page)}`, await field(page, 'course_id'), chosen);
    await go(page, '/'); await back(page); say(`?${param}= banen etter Hjem og «tilbake»`, await field(page, 'course_id'), chosen); await shot(page, `3-${param}`);
    if (param === 'fra') {
      await go(page, '/'); await go(page, `/opprett-spill?sist=${old.id}`); await page.waitForTimeout(2000);
      await go(page, '/'); await go(page, `/opprett-spill?fra=${old.id}`); say('en titt på «Som sist» lar utkastet fra «Revansje» stå', await field(page, 'course_id'), chosen);
    }
  }
  await page.context().close();
});

await walk(4, 'Kortene på Hjem', async () => {
  const answered = new Set(must(await db.from('ai_consents').select('user_id').in('user_id', Object.values(who).map((u) => u.id))).map((r) => r.user_id));
  const open = Object.values(who).find((u) => !answered.has(u.id));
  if (open) {
    const page = await login(browser, BASE, open.email, '/'); await page.waitForTimeout(3000);
    if (say('AI-kortet står', await seen(page, 'ai-consent-home-nudge').count(), 1)) {
      await page.getByRole('button', { name: 'Nei takk' }).click(); await page.waitForTimeout(3000);
      await go(page, '/profile'); await go(page, '/'); say('AI-kortet etter svaret', await seen(page, 'ai-consent-home-nudge').count(), 0); await shot(page, '4-ai');
    }
    await page.context().close();
  } else note('alle testbrukerne har svart på AI-spørsmålet: ikke prøvd');
  // News. It stands behind the Kavalkade, so any player will do: the walk says which card came.
  let shown = false;
  for (const u of new Set([open, who.selma, who.per, who.kari, who.anne].filter(Boolean))) {
    const news = must(await db.from('notifications').insert({ user_id: u.id, kind: 'product_update', payload: { source_id: '00000000-0000-4000-8000-000000000000', title: `TEST-Nyhet ${stamp}`, body: 'Prøve av kortet på Hjem.' } }).select('id').single()).id;
    try {
      const page = await login(browser, BASE, u.email, '/'); await page.waitForTimeout(3000); const card = page.locator('[data-testid="product-update-banner"]:visible');
      if (!(await card.count())) { console.log('  et annet kort står foran nyheten hos denne spilleren, prøver neste'); await shot(page, `4-foran-${u.name}`); await page.context().close(); continue; }
      const from = Date.now(); await card.getByRole('button').last().click(); await page.waitForTimeout(2500);
      await go(page, '/profile'); await back(page); say('nyheten etter ✕, Profil og «tilbake»', await card.count(), 0);
      say('nyheten er lest i databasen', must(await db.from('notifications').select('read_at').eq('id', news).single()).read_at !== null, true); console.log(`  (${Date.now() - from} ms)`); await shot(page, '4-nyhet');
      await page.context().close(); shown = true; break;
    } finally { must(await db.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', news).select('id')); console.log('  varsel', news, 'er satt til lest'); }
  }
  if (!shown) note('nyheten sto ikke fremst hos noen av spillerne');
  note('hoppet i den installerte nettappen må ses på en telefon');
});

await walk(5, 'Lagpåmelding: «Gå til Venner»', async () => {
  const game = must(await db.from('games').insert({ name: `TEST-Lagpåmelding-${stamp}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'texas_scramble', mode_config: { kind: 'texas_scramble', team_size: 2 }, registration_mode: 'open', registration_type: 'team', status: 'scheduled', scheduled_tee_off_at: new Date(stamp + 7 * 86400000).toISOString(), created_by: who.anne.id }).select('id, short_id').single());
  console.log('  runde', game.id);
  try {
    const page = await kari(`/signup/${game.short_id}`); await page.waitForTimeout(3000);
    await page.locator('[data-testid="add-friend"]:visible, [data-testid="add-first-friend"]:visible').first().click(); await page.waitForTimeout(1200);
    const link = page.getByRole('link', { name: 'Gå til Venner' }); say('arket er åpent', await link.isVisible(), true); await shot(page, '5-ark');
    await link.click(); await page.waitForURL(/\/profile\/venner/, { timeout: 30000 }); await page.waitForTimeout(2000); say('siden', new URL(page.url()).pathname, '/profile/venner');
    await back(page); say('arket etter «tilbake»', await page.getByRole('link', { name: 'Gå til Venner' }).isVisible(), false); await shot(page, '5-tilbake');
    await page.context().close();
  } finally { must(await db.from('games').update({ status: 'finished', ended_at: new Date().toISOString() }).eq('id', game.id).select('id')); console.log('  runden er avsluttet'); }
});

await walk(6, 'Liga: en spiller du har fjernet', async () => {
  const day = 86400000; const date = (n) => new Date(stamp + n * day).toISOString().slice(0, 10);
  const league = must(await db.from('leagues').insert({ name: `TEST-Ligaspillere-${stamp}`, season_start: date(-1), season_end: date(30), format: 'stroke', scoring: 'net', standings_model: 'total', course_scope: 'single_course_single_tee', course_id: t.course_id, tee_box_id: t.id, status: 'active', created_by: who.anne.id }).select('id').single()).id;
  console.log('  liga', league); const path = `/admin/liga/${league}`;
  const members = async () => must(await db.from('league_players').select('user_id').eq('league_id', league)).map((r) => Object.values(who).find((u) => u.id === r.user_id)?.name).sort().join(', ');
  try {
    const page = await login(browser, BASE, who.anne.email, path); await page.waitForTimeout(3000);
    const box = (u) => page.locator('label:visible', { hasText: u.name }).locator('input[type=checkbox]').first();
    const add = page.locator('form:visible', { has: page.locator('input[name="player_ids"]') }).locator('button[type=submit]');
    await box(who.ola).check(); await add.click(); await page.waitForTimeout(4000); say('etter første', await members(), who.ola.name);
    await go(page, `${path}/fjern/${who.ola.id}`); await page.locator('main form:visible button[type=submit]').last().click(); await page.waitForTimeout(4000); say('etter fjerning', await members(), '');
    if (new URL(page.url()).pathname !== path) await go(page, path);
    say('Ola er ikke krysset av', await box(who.ola).isChecked(), false);
    await box(who.kari).check(); await add.click(); await page.waitForTimeout(4000); say('bare den nye er med', await members(), who.kari.name); await shot(page, '6');
    // A refusal: the league ends while the page is open.
    await box(who.ola).check(); must(await db.from('leagues').update({ status: 'finished' }).eq('id', league).select('id'));
    await add.click(); await page.waitForTimeout(4000); say('krysset står etter et avslag', await box(who.ola).isChecked().catch(() => 'lista er borte'), true); await shot(page, '6-avslag');
    await page.context().close();
  } finally { must(await db.from('leagues').update({ status: 'finished' }).eq('id', league).select('id')); console.log('  ligaen er avsluttet'); }
});

await walk(7, 'Punkt ved greenen uten nett', async () => {
  const game = must(await db.from('games').insert({ name: `TEST-Green-${stamp}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', status: 'active', created_by: who.kari.id }).select('id').single()).id;
  console.log('  runde', game);
  try {
    must(await db.from('game_players').insert({ game_id: game, user_id: who.kari.id, flight_number: 1, course_handicap: 18, accepted_at: new Date().toISOString() }).select('user_id'));
    const page = await kari(`/games/${game}/holes/1`); const ctx = page.context();
    await ctx.grantPermissions(['geolocation'], { origin: BASE });
    // The position takes four seconds, so that the network can go while it is fetched.
    await page.evaluate(() => { navigator.geolocation.getCurrentPosition = (ok) => setTimeout(() => ok({ coords: { latitude: 59.9, longitude: 10.7, accuracy: 5 } }), 4000); });
    await page.waitForTimeout(2500); await seen(page, 'rail-option').nth(1).click(); await page.waitForTimeout(2500);
    const chip = seen(page, 'green-pin-chip'); if (!say('knappen står', await chip.count(), 1)) return;
    await chip.click(); await page.waitForTimeout(800); await ctx.setOffline(true); await page.waitForTimeout(8000); await ctx.setOffline(false); await page.waitForTimeout(2500);
    say('knappen er tilbake', await chip.count(), 1); say('og kan trykkes', await chip.isEnabled(), true); await shot(page, '7');
    await ctx.close();
  } finally { must(await db.from('games').update({ status: 'finished', ended_at: new Date().toISOString() }).eq('id', game).select('id')); console.log('  runden er avsluttet'); }
});

await walk(8, 'Nedtellingen ved innlogging (egen PR)', async () => {
  // The address of the code step, without asking for a code: no mail is sent.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE, locale: 'nb-NO' }); const page = await ctx.newPage();
  await page.goto(`/login?step=verify&email=${encodeURIComponent(who.kari.email)}&sent=${Math.floor(Date.now() / 1000)}`, { timeout: 60000 }); await page.waitForTimeout(2500);
  const left = async () => { const m = (await page.locator('body').innerText()).match(/Ny kode om (\d+):(\d+)/); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };
  const first = await left(); const from = Date.now(); console.log('  står på', first);
  await page.locator('a[href*="/legal/privacy"]:visible').first().click(); await page.waitForURL(/legal\/privacy/, { timeout: 30000 }); await page.waitForTimeout(8000); await back(page);
  const want = first - (Date.now() - from) / 1000; const now = await left(); console.log('  står på', now, 'ventet omtrent', Math.round(want));
  say('nedtellingen fortsatte', Math.abs(now - want) <= 3, true); await shot(page, '8'); await ctx.close();
});

await browser.close();
end();
