// Strokes the server refuses, because the player who typed them no longer keeps score for that player,
// and a player who withdraws and goes on for the group. Makes its own round, finishes it, deletes nothing.
import { cast, chromium, db, finish, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE; const t = await tee(); const who = await cast(); const stamp = Date.now();
/** cast() may give only the four first: the rest are found by the same kind of address. */
const person = async (name) => who[name] ?? { email: `torny+dev-helprove-${name}@example.test`, ...must(await db.from('users').select('id, name').ilike('email', `torny+dev-helprove-${name}@example.test`).single()) };
let bad = 0;
const check = (what, ok, got = '') => { if (!ok) bad++; const v = String(got).replace(/\s+/g, ' ').trim().slice(0, 400); console.log(ok ? `OK   ${what}: ${v || 'ja'}` : `FEIL ${what}: ${v || 'nei'} (skal være ja)`); };
const has = (what, text, want) => { const v = String(text).replace(/\s+/g, ' ').trim(); if (!v.includes(want)) bad++; console.log(v.includes(want) ? `OK   ${what}: ${want}` : `FEIL ${what}: ${v.slice(0, 400)} (skal være ${want})`); };
const poll = async (fn, ms = 45000) => { const from = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - from > ms) return null; await new Promise((r) => setTimeout(r, 700)); } };
const now = () => new Date().toISOString(); const anHourAgo = () => new Date(Date.now() - 3600e3).toISOString();
const SAVE = '**/rest/v1/rpc/upsert_score_if_newer*';
const open = async (page, path, sel) => { await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 60000 }); if (sel) await page.locator(sel).first().waitFor({ timeout: 45000 }); };
/** The name as the notices write it: the first name, or the whole one when two share it (playerShortName). */
const called = (u, all) => { const first = (n) => n.trim().split(/\s+/)[0]; return all.some((o) => o.id !== u.id && first(o.name) === first(u.name)) ? u.name.trim() : first(u.name); };
/** Types a number for a player on a hole, and gives the number. `not`: a number it must not be. */
const enter = async (page, game, hole, user, not = null) => {
  await open(page, `/games/${game}/holes/${hole}`, '[data-testid=score-rail]'); await page.waitForTimeout(1500);
  await page.locator(`[data-testid="flight-row"][data-player-id="${user.id}"]`).click(); await page.waitForTimeout(500);
  const all = await page.getByTestId('rail-option').evaluateAll((els) => els.map((e) => Number(e.dataset.strokes)));
  const n = all.filter((v) => v !== not).at(-1); await page.locator(`[data-testid="rail-option"][data-strokes="${n}"]`).click(); await page.waitForTimeout(900); return n;
};
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` }).catch(() => {});
const [selma, aksel, tuva] = [await person('selma'), await person('aksel'), await person('tuva')];
const { anne, kari, ola, per } = who;
// Six players: with four or fewer everybody may keep score for everybody (0095). Anne made it, so Kari is only a player.
const game = must(await db.from('games').insert({ name: `TEST-Slag-avslag-${stamp}`, course_id: t.course_id, tee_box_id: t.id, status: 'active', game_mode: 'stableford',
  mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', created_by: anne.id, started_at: now() }).select('id').single()).id;
console.log('runde', game);
const browser = await chromium.launch(); let page;
const move = async (user, flight) => must(await db.from('game_players').update({ flight_number: flight }).eq('game_id', game).eq('user_id', user.id).select('user_id').single());
const stored = async (user) => must(await db.from('scores').select('hole_number, strokes').eq('game_id', game).eq('user_id', user.id).order('hole_number'));
try {
  const first = [kari, ola, per]; const everybody = [...first, selma, aksel, tuva];
  must(await db.from('game_players').insert(everybody.map((u) => ({ game_id: game, user_id: u.id, flight_number: first.includes(u) ? 1 : 2, course_handicap: 10, accepted_at: now() }))).select('user_id'));
  page = await login(browser, BASE, kari.email, `/games/${game}/holes/4`); const ctx = page.context(); page.on('dialog', (d) => d.accept());
  await page.clock.install();
  await ctx.route(SAVE, (r) => r.abort());
  const typed = {}; for (const hole of [4, 5, 6]) typed[hole] = await enter(page, game, hole, ola);
  /** The line under the players: «Lagret på telefonen …», «Lagret · 12:03». It must not stand by a refused stroke. */
  const status = page.locator('[role=status]:has([data-testid=sync-dot])'); const line = async () => (await status.count()) > 0;
  has('uten svar fra basen: linja under spillerne', await status.innerText().catch(() => 'linja mangler'), 'Lagret på telefonen. Ha runden åpen når du har nett, så sendes slagene.');
  await move(ola, 2); await ctx.unroute(SAVE);
  await open(page, `/games/${game}/holes/7`, '[data-testid=score-rail]');
  const box = page.getByTestId('refused-strokes'); await box.waitFor({ timeout: 45000 });
  const text = `Du kan ikke lenger føre for ${called(ola, everybody)}. Ikke sendt: ${typed[4]} på hull 4, ${typed[5]} på hull 5 og ${typed[6]} på hull 6.`;
  has('avslaget har navn, hull og tall', await box.innerText(), text); await shot(page, 'avslag-hull');
  check('ingen «mangler tilgang» og ingen linje om at slagene venter', !/mangler tilgang/.test(await page.locator('body').innerText()) && !(await line()));
  await box.getByRole('button').click(); await page.waitForTimeout(2000);
  has('boksen står etter «Prøv igjen»', await box.innerText(), text); check('ingenting er lagret for Ola', (await stored(ola)).length === 0, JSON.stringify(await stored(ola)));
  await ctx.setOffline(true); await page.waitForTimeout(35000);
  has('35 sekunder uten nett: boksen står', await box.innerText().catch(() => 'boksen er borte'), text); check('35 sekunder uten nett: ingen linje om at slagene er lagret', !(await line()));
  // The login runs out while there is no network.
  await page.clock.fastForward('02:00:00'); await page.waitForTimeout(20000);
  has('utløpt innlogging uten nett: boksen står', await box.innerText().catch(() => 'boksen er borte'), text); check('utløpt innlogging uten nett: ingen «mangler tilgang»', !/mangler tilgang/.test(await page.locator('body').innerText()) && !(await line())); await shot(page, 'avslag-uten-nett');
  await page.context().close();
  // A new login has an empty phone, so the strokes are typed and refused once more, for Hjem and for the way back.
  await move(ola, 1); page = await login(browser, BASE, kari.email, `/games/${game}/holes/4`); const ctx2 = page.context(); page.on('dialog', (d) => d.accept());
  await ctx2.route(SAVE, (r) => r.abort()); const again = {}; for (const hole of [4, 5]) again[hole] = await enter(page, game, hole, ola);
  await move(ola, 2); await ctx2.unroute(SAVE); await open(page, `/games/${game}/holes/7`, '[data-testid=score-rail]'); await page.getByTestId('refused-strokes').waitFor({ timeout: 45000 });
  await open(page, '/', 'main'); const home = page.getByTestId('refused-strokes'); await home.waitFor({ timeout: 30000 }).catch(() => {});
  has('Hjem sier fra', await home.innerText().catch(() => 'linja mangler'), 'Noe du førte for andre, er ikke sendt.'); check('Hjem har lenke til runden', (await home.locator(`a[href$="/games/${game}"]`).count()) === 1); await shot(page, 'avslag-hjem');
  await move(ola, 1); await open(page, `/games/${game}/holes/7`, '[data-testid=score-rail]');
  const back = await poll(async () => { const r = await stored(ola); return r.length === 2 && r; });
  check('tilbake i gruppa: slagene kommer fram av seg selv', !!back && back.every((r) => r.strokes === again[r.hole_number]), JSON.stringify(back)); await page.waitForTimeout(2500); check('boksen er borte', (await page.getByTestId('refused-strokes').count()) === 0);
  // Kari withdraws on the real page, and goes on for the others.
  await open(page, `/games/${game}/trekk-fra`, 'main form button[type=submit]'); await page.waitForTimeout(1500); await page.locator('main form button[type=submit]').last().click();
  check('Kari er trukket', !!(await poll(async () => must(await db.from('game_players').select('withdrawn_at').eq('game_id', game).eq('user_id', kari.id).single()).withdrawn_at)));
  await open(page, `/games/${game}`, '[data-testid=withdrawn-score-mates]'); await shot(page, 'trukket-hjem'); const link = page.getByTestId('withdrawn-score-mates');
  check('«Før for de andre» åpner første hull som mangler slag', /\/holes\/1$/.test(await link.getAttribute('href')), await link.getAttribute('href'));
  await link.click(); await page.waitForURL(/\/holes\/1$/, { timeout: 45000 }); const one = await enter(page, game, 1, ola);
  check('slaget Kari fører etter trekket, kommer fram', !!(await poll(async () => (await stored(ola)).some((r) => r.hole_number === 1 && r.strokes === one))), one); await shot(page, 'trukket-hull');
  await page.getByRole('link', { name: 'Neste hull · 2' }).first().click(); await page.waitForURL(/\/holes\/2$/, { timeout: 45000 }).catch(() => {}); check('«Neste hull» åpner hull 2', /\/holes\/2$/.test(page.url()), new URL(page.url()).pathname);
  await open(page, `/games/${game}/holes/18`, '[data-testid=score-rail]'); await page.waitForTimeout(1500);
  check('hull 18 har «Tilbake til spillet» og ingen «Lever»', (await page.getByRole('link', { name: 'Tilbake til spillet' }).count()) > 0 && (await page.getByRole('link', { name: /Lever/ }).count()) === 0);
} catch (e) { bad++; console.log(`FEIL skriptet stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 400)} på ${page ? new URL(page.url()).pathname : 'ingen side'} (skal være ferdig)`); if (page) await shot(page, 'avslag-stopp'); }
finally { await browser.close(); await finish(game); }
console.log(bad ? `${bad} FEIL` : 'alt OK'); process.exit(bad ? 1 : 0);
