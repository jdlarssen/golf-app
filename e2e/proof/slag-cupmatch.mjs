// A cup match between two players that reads the round card of four: the match page tells about strokes the card did not
// take, with the names of everybody on the card. Makes its own cup and games, finishes them, deletes nothing.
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
const [nina, jon] = [await person('nina'), await person('jon')]; const { anne, ola, per } = who; const four = [ola, per, nina, jon];
const cup = must(await db.from('tournaments').insert({ name: `TEST-Slag-cup-${stamp}`, team_1_name: 'Rød', team_2_name: 'Blå', status: 'active', started_at: now(), created_by: anne.id }).select('id').single()).id;
console.log('cup', cup); const made = []; const browser = await chromium.launch(); let page;
const add = async (row, players) => {
  const id = must(await db.from('games').insert({ course_id: t.course_id, tee_box_id: t.id, status: 'active', started_at: now(), created_by: anne.id, tournament_id: cup, registration_mode: 'invite_only', registration_type: 'solo', hcp_allowance_pct: 100, ...row }).select('id').single()).id; made.unshift(id);
  must(await db.from('game_players').insert(players.map((u) => ({ game_id: id, user_id: u.id, team_number: four.indexOf(u) % 2 + 1, flight_number: 1, course_handicap: 10, accepted_at: now() }))).select('user_id')); return id;
};
try {
  const card = await add({ name: `TEST-Slag-rundekort-${stamp}`, game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay', team_size: 1 }, is_round_card: true, tournament_match_label: 'Gruppe 1' }, four);
  const match = await add({ name: `TEST-Slag-match-${stamp}`, game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 }, source_game_id: card, tournament_match_label: 'Match 1' }, [ola, per]);
  console.log('rundekort', card, 'match', match);
  page = await login(browser, BASE, ola.email, `/games/${card}/holes/1`); const ctx = page.context(); page.on('dialog', (d) => d.accept());
  await ctx.route(SAVE, (r) => r.abort());
  const typed = []; for (const [i, u] of four.entries()) typed.push(await enter(page, card, i + 1, u));
  // All four cards are delivered from another phone before Ola's strokes get through.
  must(await db.from('game_players').update({ submitted_at: now() }).eq('game_id', card).select('user_id')); await ctx.unroute(SAVE);
  const box = page.getByTestId('lost-strokes'); const text = () => box.first().innerText().catch(() => 'varselet mangler');
  for (const [where, path] of [['matchsiden', `/games/${match}`], ['resultatsiden til matchen', `/games/${match}/leaderboard`]]) {
    await open(page, path, 'main'); await box.first().waitFor({ timeout: 45000 }).catch(() => {}); await poll(async () => (await text()).includes('Hull 4:'), 20000);
    const v = await text(); for (const [i, u] of four.entries()) if (u !== ola) has(`${where}: navnet på kort ${i + 1} av 4`, v, `Kom ikke med på kortet til ${called(u, four)}`);
    has(`${where}: Olas eget kort`, v, 'Kom ikke med på kortet ditt'); for (const [i, n] of typed.entries()) has(`${where}: tallet på hull ${i + 1}`, v, `Hull ${i + 1}: du førte ${n}. Kortet er tomt der.`);
    check(`${where}: ingen heter «en medspiller»`, !v.includes('en medspiller')); await shot(page, `cup-${where.split(' ')[0]}`);
  }
  check('siden er matchen, ikke rundekortet', new URL(page.url()).pathname.includes(match), new URL(page.url()).pathname);
  await open(page, `/games/${match}`, 'main'); await box.first().waitFor(); await page.getByTestId('lost-dismiss').first().click(); await page.waitForTimeout(1500); check('«Fjern varselet» på matchsiden tar boksen', (await box.count()) === 0);
  await open(page, `/games/${card}`, 'main'); await page.waitForTimeout(3000); check('varselet er borte på rundekortet også', (await box.count()) === 0);
  check('ingenting er lagret på de leverte kortene', must(await db.from('scores').select('hole_number').eq('game_id', card)).length === 0);
} catch (e) { bad++; console.log(`FEIL skriptet stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 400)} på ${page ? new URL(page.url()).pathname : 'ingen side'} (skal være ferdig)`); if (page) await shot(page, 'cup-stopp'); }
finally { await browser.close(); for (const id of made) await finish(id); must(await db.from('tournaments').update({ status: 'finished', finished_at: now() }).eq('id', cup).select('id').single()); console.log('cupen er avsluttet'); }
console.log(bad ? `${bad} FEIL` : 'alt OK'); process.exit(bad ? 1 : 0);
