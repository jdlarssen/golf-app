// The scoring link in the browser, from the first opening to the delivery (#3174): two guests and two players on one round
// card. A stroke without network, a stroke the card did not take, a number somebody else changed, and a round that ends.
// Makes its own cup and card and ends both. The two guests are made once and used again. The key is never printed.
import { randomBytes } from 'node:crypto';
import { cast, check, chromium, db, end, finish, must, note, out, tee } from './lib.mjs';

const key = randomBytes(20).toString('base64url');
const hide = (text) => String(text).replaceAll(key, '<nøkkel>');
const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const poll = async (read, ok = Boolean, ms = 30000) => { const from = Date.now(); for (;;) { const v = await read(); if (ok(v) || Date.now() - from > ms) return v; await sleep(400); } };

const who = await cast(); const t = await tee(); const { anne, ola, selma } = who;
const pars = must(await db.from('course_holes').select('hole_number, par_mens').eq('course_id', t.course_id).order('hole_number')).map((h) => h.par_mens);
const guest = async (n, name) => {
  const email = `torny+dev-foring-gjest${n}@example.test`;
  const found = must(await db.from('users').select('id, name').ilike('email', email))[0]; if (found) return found;
  // The row in `users` comes from the trigger on auth.users.
  const id = must(await db.auth.admin.createUser({ email, email_confirm: true })).user.id;
  return must(await db.from('users').update({ name, hcp_index: 20, handicap_updated_at: now(), gender: 'mens', is_guest: true, guest_created_by: anne.id, profile_completed_at: now() }).eq('id', id).select('id, name').single());
};
const ask = await guest(1, 'Ask Lund'); const bo = await guest(2, 'Bo Dahl');
const four = [ask, ola, bo, selma]; const first = (u) => u.name.trim().split(/\s+/)[0];
/** The name as the page writes it: the first name, or the whole one when two share it (playerShortName). */
const called = (u) => (four.some((o) => o.id !== u.id && first(o).toLowerCase() === first(u).toLowerCase()) ? u.name.trim() : first(u));

const cupName = `TEST-Lenke-${Date.now()}`; let cup; let card; let page; const seen = [];
const browser = await chromium.launch();
try {
  cup = must(await db.from('tournaments').insert({ name: cupName, team_1_name: 'Furu', team_2_name: 'Gran', status: 'active', started_at: now(), created_by: anne.id }).select('id').single()).id;
  card = must(await db.from('games').insert({
    name: `${cupName}-kort`, course_id: t.course_id, tee_box_id: t.id, tournament_id: cup, is_round_card: true, tournament_match_label: 'Gruppe 1', game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay', team_size: 1 },
    registration_mode: 'invite_only', registration_type: 'solo', hcp_allowance_pct: 100, status: 'scheduled', scheduled_tee_off_at: new Date(Date.now() + 3600e3).toISOString(), created_by: anne.id,
  }).select('id').single()).id;
  must(await db.from('game_players').insert(four.map((u, i) => ({ game_id: card, user_id: u.id, team_number: i < 2 ? 1 : 2, flight_number: 1, course_handicap: 18, tee_gender: 'mens', accepted_at: now() }))).select('user_id'));
  const made = must(await db.rpc('create_scoring_link', { p_tournament_id: cup, p_game_id: card, p_link_key: key, p_replace: false }));
  if (made[0]?.outcome !== 'ok') throw new Error(`lenken ble ikke laget: ${made[0]?.outcome}`);

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, baseURL: process.env.BASE, locale: 'nb-NO' });
  ctx.on('request', (r) => seen.push(r.url().split('#')[0]));
  const open = async () => { const p = await ctx.newPage(); p.setDefaultTimeout(30000); p.on('pageerror', (e) => console.log('  feil på siden:', hide(e.message.split('\n')[0]))); await p.goto(`/foring#${key}`, { waitUntil: 'domcontentloaded', timeout: 60000 }); return p; };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const plus = (u) => button(`Ett slag mer for ${called(u)}`); const minus = (u) => button(`Ett slag mindre for ${called(u)}`);
  const row = (u) => page.getByRole('listitem').filter({ has: plus(u) });
  const shown = async (u) => (await row(u).locator('.sr-only').textContent()).trim();
  const heading = () => page.getByRole('heading', { level: 1 });
  const flat = (s) => s.replace(/\s+/g, ' ').trim();
  /** The text is on the page and visible: the whole text of its element, or a part of it with `exact` false. */
  const sees = async (what, text, exact = true) => { const ok = await page.getByText(text, { exact }).first().waitFor().then(() => true, () => false); return check(what, ok ? text : `ikke der. Siden: ${hide(flat(await page.locator('main').innerText())).slice(0, 400)}`, text); };
  const title = async (what, text) => { await page.getByRole('heading', { name: text, exact: true }).waitFor().catch(() => {}); return check(what, await heading().innerText(), text); };
  const shot = (name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  const stroke = async (u, hole) => must(await db.from('scores').select('strokes, entered_by, scoring_link_id').eq('game_id', card).eq('user_id', u.id).eq('hole_number', hole))[0] ?? null;
  const saved = async (what, u, hole, want) => check(what, (await poll(() => stroke(u, hole), (s) => (s?.strokes ?? null) === want))?.strokes ?? null, want);
  const delivered = async (u) => must(await db.from('game_players').select('submitted_at').eq('game_id', card).eq('user_id', u.id).single()).submitted_at !== null;
  /** Another phone enters a number. The stamp is newer than ours. */
  const others = async (u, hole, strokes) => must(await db.from('scores').update({ strokes, client_updated_at: new Date(Date.now() + 2000).toISOString() }).eq('game_id', card).eq('user_id', u.id).eq('hole_number', hole).select('id').single());
  const par = (hole) => pars[hole - 1];

  // 1. Without a key, then before the start, then open.
  page = await ctx.newPage(); await page.goto('/foring', { timeout: 60000 }); await title('siden uten nøkkel', 'Lenken virker ikke'); await page.close();
  page = await open(); await title('før start', 'Runden har ikke startet');
  check('før start: navnet på cupen', (await page.locator('main').innerText()).includes(`${cupName} starter`), true); await shot('1-for-start');
  must(await db.from('games').update({ status: 'active', started_at: now() }).eq('id', card).select('id').single());
  // Nobody touches the page: it asks again every 20 seconds.
  await plus(ask).waitFor({ timeout: 45000 }); await title('åpner seg selv når runden starter', 'Hull 1');
  check('fire rader', await page.getByRole('button', { name: /^Ett slag mer for / }).count(), 4);
  check('tomt hull', await shown(ask), `${called(ask)}: Ikke ført`);

  // 2. Hole 1: the first tap gives par, the next ones step from it.
  for (const u of four) await plus(u).click();
  check('første trykk gir par', await shown(selma), `${called(selma)}: ${par(1)} slag`);
  await plus(ask).click(); await minus(bo).click();
  await saved('«+» fra par er lagret', ask, 1, par(1) + 1); await saved('«−» fra par er lagret', bo, 1, par(1) - 1); await saved('hull 1 for den med konto', ola, 1, par(1));
  await sees('linja når alt er sendt', 'Alle slag er sendt.');
  const s = await stroke(ask, 1); check('slaget er merket med lenken og spilleren', s.scoring_link_id !== null && s.entered_by === ask.id, true); await shot('2-hull-1');

  // 3. Holes 2, 3 and 4 without network. The page is closed and opened again, still without network.
  const kept = await poll(() => page.evaluate(async () => !!navigator.serviceWorker?.controller && !!(await caches.match('/foring', { ignoreVary: true }))), Boolean, 15000); await sleep(3000);
  await button('Neste hull').last().click(); await title('neste hull', 'Hull 2');
  await ctx.setOffline(true); for (const u of [ask, bo]) await plus(u).click();
  await sees('uten nett: to slag venter', '2 slag venter på nett'); await sees('uten nett: hva spilleren kan gjøre', 'Du kan føre videre. Ha siden åpen når du har nett, så sendes slagene.'); await shot('3-uten-nett');
  await button('Neste hull').last().click(); await title('uten nett: hull 3', 'Hull 3'); await plus(bo).click();
  await button('Neste hull').last().click(); await title('uten nett: hull 4', 'Hull 4'); for (const u of [ask, bo]) await plus(u).click(); await plus(ask).click();
  await sees('uten nett: fem slag på tre hull venter', '5 slag venter på nett');
  if (kept) {
    await page.close(); page = await open(); await plus(ask).waitFor();
    await title('lukket og åpnet uten nett: samme hull', 'Hull 4'); check('lukket og åpnet uten nett: hull 4', `${await shown(ask)}, ${await shown(bo)}`, `${called(ask)}: ${par(4) + 1} slag, ${called(bo)}: ${par(4)} slag`);
    await sees('lukket og åpnet uten nett: fem slag venter fortsatt', '5 slag venter på nett');
    await button('Forrige hull').click(); await title('lukket og åpnet uten nett: ett hull tilbake', 'Hull 3'); check('lukket og åpnet uten nett: hull 3', `${await shown(ask)}, ${await shown(bo)}`, `${called(ask)}: Ikke ført, ${called(bo)}: ${par(3)} slag`); await shot('3-aapnet-uten-nett');
    await button('Forrige hull').click(); await title('lukket og åpnet uten nett: to hull tilbake', 'Hull 2'); check('lukket og åpnet uten nett: hull 2', `${await shown(ask)}, ${await shown(bo)}`, `${called(ask)}: ${par(2)} slag, ${called(bo)}: ${par(2)} slag`);
  } else {
    note('siden lukket og åpnet uten nett: nettleseren hadde ikke lagret den');
    for (const hole of [3, 2]) { await button('Forrige hull').click(); await title('uten nett: tilbake', `Hull ${hole}`); }
  }
  check('ingenting er lagret ennå', must(await db.from('scores').select('hole_number').eq('game_id', card).gt('hole_number', 1)).length, 0);
  await ctx.setOffline(false); await saved('nettet er tilbake: slaget er sendt', ask, 2, par(2)); await saved('nettet er tilbake: det andre også', bo, 2, par(2));
  await saved('nettet er tilbake: hull 3', bo, 3, par(3)); await saved('nettet er tilbake: hull 4', ask, 4, par(4) + 1); await saved('nettet er tilbake: hull 4 for den andre', bo, 4, par(4)); await sees('linja er tilbake', 'Alle slag er sendt.');
  await plus(selma).click(); await saved('hull 2 for den siste med konto', selma, 2, par(2));

  // 4. The organiser changes a number this phone entered.
  await others(bo, 1, par(1) + 3); await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await sees('endret av en annen', 'Et tall du førte, er endret'); await sees('endret av en annen: hvilket', `${called(bo)}, hull 1: endret fra ${par(1) - 1} til ${par(1) + 3}`); await shot('4-endret');
  await button('OK').click(); check('«OK» tar varselet', await page.getByText('Et tall du førte, er endret').count(), 0);

  // 5. Hole 3: Ola delivers in the app while a stroke for Ola waits here. The guest's stroke on the same hole goes in.
  await button('Neste hull').last().click(); await title('hull 3', 'Hull 3'); await ctx.setOffline(true);
  await plus(ola).click(); await plus(ask).click(); await sees('to slag venter igjen', '2 slag venter på nett');
  must(await db.from('game_players').update({ submitted_at: now() }).eq('game_id', card).eq('user_id', ola.id).select('user_id').single()); await ctx.setOffline(false);
  await sees('avslått slag', '1 slag ble ikke lagret'); await sees('avslått slag: hvilket', `${called(ola)}, hull 3: ${par(3)} slag`); await sees('avslått slag: hvorfor', 'Kortet er låst.'); await shot('5-avslatt');
  await saved('gjestens slag på samme hull er lagret', ask, 3, par(3)); check('det avslåtte slaget er ikke lagret', await stroke(ola, 3), null);
  check('raden er låst', await plus(ola).isDisabled(), true); check('raden sier hvorfor', (await row(ola).innerText()).includes('Levert, kortet er låst'), true); check('raden viser ikke tallet som ble avslått', await shown(ola), `${called(ola)}: Ikke ført`);
  await button('OK').click(); await sees('«OK» tar varselet om avslag', 'Alle slag er sendt.');

  // 6. The rest of the round. One hole is left out for one guest.
  for (let hole = 3; hole <= 18; hole++) {
    if (hole > 3) await page.getByRole('heading', { name: `Hull ${hole}`, exact: true }).waitFor();
    for (const u of [ask, bo, selma]) if (!(hole === 3 && u !== selma) && !(hole === 4 && u !== selma) && !(hole === 17 && u === bo)) await plus(u).click();
    await button(hole === 18 ? 'Til levering' : 'Neste hull').last().click();
  }
  await title('levering med et hull som mangler', '1 hull er ikke ført'); await sees('hvilket hull', 'Hull 17 mangler slag. Leverer du nå, går det som ikke spilt.', false); await shot('6-mangler-hull');
  await button('Se hullene igjen').click(); await title('tilbake til hullet som mangler', 'Hull 17'); await plus(bo).click(); await button('Til levering').click();
  await title('alle hull er ført', 'Alle 18 hull er ført'); await sees('før levering', 'Sjekk slagene før du leverer. Et levert kort er låst.'); await saved('siste hull er sendt', bo, 17, par(17));
  const line = async (u) => flat(await page.getByRole('listitem').filter({ hasText: called(u) }).filter({ hasText: /Levere|Levert/ }).first().innerText());
  const sum = async (u) => must(await db.from('scores').select('strokes').eq('game_id', card).eq('user_id', u.id)).reduce((n, r) => n + (r.strokes ?? 0), 0);
  check('gjesten leveres her, med riktig sum', (await line(ask)).endsWith(`Leveres her ${await sum(ask)}`), true); check('den med konto leverer selv, med riktig sum', (await line(selma)).endsWith(`Leverer selv i appen ${await sum(selma)}`), true); await shot('7-levering');

  // 7. A number changes between the look and the tap: nothing is delivered. The next tap delivers the guests, and only them.
  await ctx.route('**/api/foring', (r) => r.abort()); await others(ask, 5, par(5) + 2); await ctx.unroute('**/api/foring');
  await button('Lever kortene til gjestene').click(); await sees('tallene er endret: ikke levert', 'Kortet er ikke levert ennå, fordi tallene over er endret. Se over dem og lever på nytt.');
  check('ingen av gjestene er levert', [await delivered(ask), await delivered(bo)].join(), 'false,false'); check('summen er ny', (await line(ask)).endsWith(` ${await sum(ask)}`), true); await shot('8-endret-for-levering');
  await button('Lever kortene til gjestene').click(); await sees('levert', 'Kortene til gjestene er levert.');
  check('begge gjestene er levert, den med konto er ikke', [await delivered(ask), await delivered(bo), await delivered(selma)].join(), 'true,true,false'); check('leveringsknappen er borte', await button('Lever kortene til gjestene').count(), 0); await shot('9-levert');
  check('siden er ikke bredere enn skjermen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await button('Se hullene igjen').click(); await plus(selma).waitFor(); check('gjestens rad er låst, den andre er åpen', [await plus(ask).isDisabled(), await plus(selma).isDisabled()].join(), 'true,false');

  // 8. The round ends while a stroke waits: the page tells which one, for the organiser.
  await title('hullene igjen', 'Hull 1'); await ctx.setOffline(true); await plus(selma).click(); await sees('ett slag venter', '1 slag venter på nett');
  must(await db.from('games').update({ status: 'finished', ended_at: now() }).eq('id', card).select('id').single()); await ctx.setOffline(false);
  await title('runden er ferdig', 'Runden er ferdig'); await sees('slaget som ikke ble sendt', '1 slag på denne telefonen ble ikke sendt. Gi det til arrangøren:'); await sees('hvilket slag', `${called(selma)}, hull 1: ${par(1) + 1} slag`); await shot('10-ferdig');
  check('kortet har fortsatt det gamle tallet', (await stroke(selma, 1)).strokes, par(1));
  check('nøkkelen er aldri i en adresse', seen.some((u) => u.includes(key)), false);
} catch (e) {
  if (page) { await page.screenshot({ path: `${out}/stopp.png` }).catch(() => {}); console.log('  siden da det stoppet:', hide(await page.locator('main').innerText({ timeout: 5000 }).catch(() => 'ingen side')).replace(/\s+/g, ' ').slice(0, 500)); }
  check('skriptet kom i mål', hide(e?.message ?? e).split('\n').slice(0, 2).join(' ').slice(0, 400), 'ja');
} finally {
  await browser.close();
  if (card) await finish(card);
  if (cup) { must(await db.from('tournaments').update({ status: 'finished', finished_at: now() }).eq('id', cup).select('id').single()); console.log('cupen er avsluttet'); }
}
end();
