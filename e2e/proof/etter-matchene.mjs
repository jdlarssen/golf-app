// What «Fordel & generer» shows when the organiser comes back after the matches are made, while the cup is still a draft:
// by the link on the cup's page, and with the browser's «back». Lines with MÅLT say what was seen; they are not points.
import { cast, check as say, chromium, db, end, login, must, out, tee } from './lib.mjs';
const who = await cast(); const t = await tee(); const stamp = Date.now(); const cups = [];
const browser = await chromium.launch();
const seen = (page, id) => page.locator(`[data-testid="${id}"]:visible`);
const at = (page) => new URL(page.url()).pathname;
const matches = async (cup) => must(await db.from('games').select('id').eq('tournament_id', cup)).length;
const look = async (page) => {
  const [next, make] = [seen(page, 'cup-wizard-next'), seen(page, 'cup-wizard-generate')];
  if (await make.count()) return `steg 2, knappen for å lage matchene er ${await make.first().isEnabled() ? 'klar' : 'sperret'}`;
  return await next.count() ? 'steg 1' : `ingen veiviser på ${at(page)}`;
};
/** Kari makes the matches of a cup of her own and stands on the cup's page. She came from there too. */
async function made(page, name) {
  const cup = must(await db.from('tournaments').insert({ name: `TEST-${name}-${stamp}`, team_1_name: 'Furu', team_2_name: 'Gran', points_to_win: 1.5, status: 'draft', created_by: who.kari.id }).select('id').single()).id; cups.push(cup); console.log('cup', cup);
  must(await db.from('tournament_plans').insert({ tournament_id: cup, preset_id: 'singler', strategy: 'handicap', course_id: t.course_id, tee_box_id: t.id }).select('id').single());
  must(await db.from('tournament_participants').insert([['kari', 1], ['ola', 1], ['per', 2], ['selma', 2]].map(([k, team_number]) => ({ tournament_id: cup, user_id: who[k].id, team_number }))).select('user_id'));
  await page.goto(`/admin/cup/${cup}`, { timeout: 60000 }); await page.waitForTimeout(2500); await open(page, cup);
  await seen(page, 'cup-wizard-next').click(); await seen(page, 'cup-wizard-generate').click();
  await page.waitForURL((u) => u.pathname === `/admin/cup/${cup}`, { timeout: 40000 }); await page.waitForTimeout(3000);
  say(`${name}: matchene er laget, og cupen er fortsatt et utkast`, `${await matches(cup)} ${must(await db.from('tournaments').select('status').eq('id', cup).single()).status}`, '2 draft');
  return cup;
}
/** The link on the cup's page, as the organiser taps it. */
async function open(page, cup) {
  const path = `/admin/cup/${cup}/generer`;
  await page.locator(`a[href="${path}"]:visible`).first().click(); await page.waitForURL((u) => u.pathname === path, { timeout: 40000 }); await page.waitForTimeout(3000);
}
/** One more press, to see whether the matches are made again. */
async function press(page, cup, name) {
  const make = seen(page, 'cup-wizard-generate');
  if (!(await make.count())) return;
  await make.first().click(); await page.waitForTimeout(8000);
  console.log(`MÅLT ${name}: etter ett trykk til har cupen ${await matches(cup)} matcher (før: 2), siden er ${at(page)}`);
}
try {
  const page = await login(browser, process.env.BASE, who.kari.email, '/profile'); page.on('dialog', (d) => void d.accept());
  const a = await made(page, 'Lenke'); await open(page, a);
  console.log(`MÅLT med lenken på cupsiden: ${await look(page)}`); await page.screenshot({ path: `${out}/1-lenke.png`, fullPage: true }); await press(page, a, 'med lenken');

  const b = await made(page, 'Tilbake'); const trail = [];
  for (let step = 1; step <= 3 && at(page) !== `/admin/cup/${b}/generer`; step++) { await page.goBack(); await page.waitForTimeout(3000); trail.push(at(page).replace(b, '<cup>')); }
  console.log(`MÅLT nettleserens tilbake rett etter at matchene er laget: ${trail.join(' → ')}: ${await look(page)}`); await page.screenshot({ path: `${out}/2-tilbake.png`, fullPage: true }); await press(page, b, 'med tilbake');

  // Opened by the link, then away to another page, and «back» to it.
  const c = await made(page, 'Bort'); await open(page, c); const first = await look(page);
  await page.locator('[data-testid="bottom-nav"] a[href="/profile"]:visible').first().click(); await page.waitForURL((u) => u.pathname === '/profile'); await page.waitForTimeout(2500);
  await page.goBack(); await page.waitForTimeout(3000);
  console.log(`MÅLT åpnet med lenken (${first}), så Profil, så tilbake: ${await look(page)} på ${at(page).replace(c, '<cup>')}`); await page.screenshot({ path: `${out}/3-bort-og-tilbake.png`, fullPage: true }); await press(page, c, 'bort og tilbake');
} catch (e) {
  say('skriptet kom i mål', String(e?.message ?? e).split('\n')[0].slice(0, 300), 'ja');
} finally {
  await browser.close();
  for (const id of cups) {
    const { error } = await db.from('games').update({ status: 'finished', ended_at: new Date().toISOString() }).eq('tournament_id', id).select('id'); if (error) console.log('  matchene er ikke avsluttet:', error.message);
    must(await db.from('tournaments').update({ status: 'finished' }).eq('id', id).select('id').single());
  }
}
end();
