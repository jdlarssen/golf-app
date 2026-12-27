// What the organiser gets by making the matches once more in a cup that is a draft and has its two matches already.
// It measures what was there before #3229. Lines with MÅLT say what was seen; they are not points.
import { cast, check as say, chromium, db, end, login, must, out, tee } from './lib.mjs';
const who = await cast(); const t = await tee(); let cup = null;
const browser = await chromium.launch();
const seen = (page, id) => page.locator(`[data-testid="${id}"]:visible`);
const at = (page) => new URL(page.url()).pathname.replace(cup, '<cup>') + new URL(page.url()).search;
const state = async () => {
  const games = must(await db.from('games').select('id, name, status, game_players(user_id)').eq('tournament_id', cup).order('created_at'));
  const each = Object.entries(who).map(([k, p]) => [k, games.filter((g) => g.game_players.some((r) => r.user_id === p.id)).length]).filter(([, n]) => n > 0);
  return { count: games.length, cup: must(await db.from('tournaments').select('status').eq('id', cup).single()).status, names: games.map((g) => `${g.name} (${g.status})`).join(' | '), each: each.map(([k, n]) => `${k} ${n}`).join(', ') };
};
/** Every line on the page about the matches, and every message. */
const shows = async (page) => {
  const lines = (await page.locator('main:visible').first().innerText()).split('\n').map((l) => l.trim()).filter(Boolean);
  return [...new Set(lines.filter((l) => /match|feil|gikk ikke|klarte|prøv igjen/i.test(l)))].slice(0, 12).join(' / ');
};
/** From the cup's page to step 2, as the organiser taps it. */
async function toStep2(page) {
  const path = `/admin/cup/${cup}/generer`;
  await page.locator(`a[href="${path}"]:visible`).first().click(); await page.waitForURL((u) => u.pathname === path, { timeout: 40000 }); await page.waitForTimeout(3000);
  await seen(page, 'cup-wizard-next').click(); await seen(page, 'cup-wizard-generate').waitFor({ timeout: 20000 }); await page.waitForTimeout(1000);
}
try {
  cup = must(await db.from('tournaments').insert({ name: `TEST-Igjen-${Date.now()}`, team_1_name: 'Furu', team_2_name: 'Gran', points_to_win: 1.5, status: 'draft', created_by: who.kari.id }).select('id').single()).id; console.log('cup', cup);
  must(await db.from('tournament_plans').insert({ tournament_id: cup, preset_id: 'singler', strategy: 'handicap', course_id: t.course_id, tee_box_id: t.id }).select('id').single());
  must(await db.from('tournament_participants').insert([['kari', 1], ['ola', 1], ['per', 2], ['selma', 2]].map(([k, team_number]) => ({ tournament_id: cup, user_id: who[k].id, team_number }))).select('user_id'));
  const page = await login(browser, process.env.BASE, who.kari.email, `/admin/cup/${cup}`); await page.waitForTimeout(2500);
  page.on('dialog', (d) => { console.log(`MÅLT siden spør: ${d.message()}`); void d.accept(); });
  await toStep2(page); await seen(page, 'cup-wizard-generate').click();
  await page.waitForURL((u) => u.pathname === `/admin/cup/${cup}`, { timeout: 40000 }); await page.waitForTimeout(3000);
  const before = await state(); say('første gang: matchene er laget, og cupen er et utkast', `${before.count} ${before.cup}`, '2 draft');
  console.log(`MÅLT før: ${before.count} matcher, cupen er ${before.cup}, matcher per spiller: ${before.each}`); console.log(`MÅLT før, matchene: ${before.names}`);

  await toStep2(page); const make = seen(page, 'cup-wizard-generate');
  console.log(`MÅLT steg 2 før trykket: knappen «${(await make.innerText()).trim()}» er ${await make.isEnabled() ? 'klar' : 'sperret'}; siden sier: ${await shows(page)}`); await page.screenshot({ path: `${out}/1-foer.png`, fullPage: true });
  if (await make.isEnabled()) { await make.click(); await page.waitForTimeout(12000); }
  const after = await state();
  console.log(`MÅLT etter: ${after.count} matcher (før: ${before.count}), cupen er ${after.cup}, matcher per spiller: ${after.each}`); console.log(`MÅLT etter, matchene: ${after.names}`);
  console.log(`MÅLT etter, siden er ${at(page)} og sier: ${await shows(page)}`); await page.screenshot({ path: `${out}/2-etter.png`, fullPage: true });
} catch (e) {
  say('skriptet kom i mål', String(e?.message ?? e).split('\n')[0].slice(0, 300), 'ja');
} finally {
  await browser.close();
  if (cup) {
    const { error } = await db.from('games').update({ status: 'finished', ended_at: new Date().toISOString() }).eq('tournament_id', cup).select('id'); if (error) console.log('  matchene er ikke avsluttet:', error.message);
    must(await db.from('tournaments').update({ status: 'finished' }).eq('id', cup).select('id').single());
  }
}
end();
