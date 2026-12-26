// The notices about strokes that did not get onto the card: refused by a delivered card, replaced by another phone
// (also a number set with «+»), and the team's card. Makes its own round, finishes it, deletes nothing.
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
const { anne, kari, ola, per } = who; const first = [kari, ola, per, selma]; const everybody = [...first, aksel, tuva];
const game = must(await db.from('games').insert({ name: `TEST-Slag-varsler-${stamp}`, course_id: t.course_id, tee_box_id: t.id, status: 'active', game_mode: 'stableford',
  mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', created_by: anne.id, started_at: now() }).select('id').single()).id;
console.log('runde', game);
const browser = await chromium.launch(); let page;
const put = async (user, hole_number, strokes, at = now()) => must(await db.from('scores').upsert({ game_id: game, user_id: user.id, hole_number, strokes, entered_by: user.id, client_updated_at: at }, { onConflict: 'game_id,user_id,hole_number' }).select('strokes').single());
const stored = async (user, hole) => must(await db.from('scores').select('strokes').eq('game_id', game).eq('user_id', user.id).eq('hole_number', hole).maybeSingle())?.strokes;
/** The phone's own store. Reads one row, or writes the rows given. */
const phone = (p, store, key) => p.evaluate(async ([s, k]) => { const d = await new Promise((ok) => { const q = indexedDB.open('golf-app'); q.onsuccess = () => ok(q.result); }); const v = await new Promise((ok) => { const q = d.transaction(s).objectStore(s).get(k); q.onsuccess = () => ok(q.result ?? null); }); d.close(); return v; }, [store, key]);
const lay = (p, rows) => p.evaluate(async (all) => { const d = await new Promise((ok) => { const q = indexedDB.open('golf-app'); q.onsuccess = () => ok(q.result); }); const tx = d.transaction([...new Set(all.map(([s]) => s))], 'readwrite'); for (const [s, row] of all) tx.objectStore(s).put(row); await new Promise((ok) => { tx.oncomplete = ok; }); d.close(); }, rows);
const key = (user, hole) => `${game}:${user.id}:${hole}`; const hole = (n) => `/games/${game}/holes/${n}`; const RAIL = '[data-testid=score-rail]';
try {
  must(await db.from('game_players').insert(everybody.map((u) => ({ game_id: game, user_id: u.id, flight_number: first.includes(u) ? 1 : 2, course_handicap: 10, accepted_at: now() }))).select('user_id'));
  await put(ola, 5, 4, anHourAgo()); await put(per, 14, 4, anHourAgo());
  page = await login(browser, BASE, kari.email, hole(5)); const ctx = page.context(); const accept = (d) => d.accept(); page.on('dialog', accept);
  const box = (id) => page.getByTestId(id); const text = (id) => box(id).first().innerText().catch(() => `${id} mangler`);
  await ctx.route(SAVE, (r) => r.abort());
  const typed = { 5: await enter(page, game, 5, ola, 4) }; for (const n of [7, 8]) typed[n] = await enter(page, game, n, ola);
  const six = await enter(page, game, 6, per); const moved = []; for (const n of [1, 2, 3]) moved.push(await enter(page, game, n, selma));
  // Meanwhile Ola delivers, Per corrects on another phone, and Selma is moved to the other group.
  must(await db.from('game_players').update({ submitted_at: now() }).eq('game_id', game).eq('user_id', ola.id).select('user_id').single());
  await page.waitForTimeout(1500); await put(per, 6, six + 1);
  must(await db.from('game_players').update({ flight_number: 2 }).eq('game_id', game).eq('user_id', selma.id).select('user_id').single());
  await ctx.unroute(SAVE); await open(page, hole(9), RAIL);
  for (const id of ['lost-strokes', 'refused-strokes', 'conflict-notice']) await box(id).waitFor({ timeout: 60000 });
  has('levert kort: navnet', await text('lost-strokes'), `Kom ikke med på kortet til ${called(ola, everybody)}`);
  has('levert kort: hull 5 med begge tallene', await text('lost-strokes'), `Hull 5: du førte ${typed[5]}. Kortet har 4.`);
  has('levert kort: hull 7 er tomt', await text('lost-strokes'), `Hull 7: du førte ${typed[7]}. Kortet er tomt der.`);
  has('byttet ut: navn, hull og begge tallene', await text('conflict-notice'), `${called(per, everybody)}, hull 6: du førte ${six}. Nå står det ${six + 1}.`);
  has('avslått: tallene', await text('refused-strokes'), `Ikke sendt: ${moved[0]} på hull 1, ${moved[1]} på hull 2 og ${moved[2]} på hull 3.`);
  await shot(page, 'varsler-hull');
  // The number buttons can be pressed under the notices, also on the smallest phone with large text.
  const fits = async (label, width, height, size) => {
    await page.setViewportSize({ width, height }); await page.evaluate((z) => { document.documentElement.style.fontSize = z; scrollTo(0, 0); }, size); await page.waitForTimeout(1000);
    const r = await page.evaluate(() => { const s = document.querySelector('[data-testid=refused-strokes]').parentElement.getBoundingClientRect();
      const free = [...document.querySelectorAll('[data-testid=rail-option]')].filter((e) => { const b = e.getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('[data-testid=rail-option]'); }).length;
      return { varsler: Math.round(s.height), skjerm: innerHeight, knapper: free, forBred: document.documentElement.scrollWidth > innerWidth }; });
    check(`${label}: varslene tar høyst 40 % av skjermen, og slagknappene kan trykkes`, r.varsler <= r.skjerm * 0.4 + 1 && r.knapper > 0 && !r.forBred, JSON.stringify(r)); await shot(page, `varsler-${label}-topp`);
    const retry = box('refused-strokes').getByRole('button'); await retry.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
    check(`${label}: «Prøv igjen» kan nås`, await retry.evaluate((e) => { const b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)); }));
    await box('conflict-notice').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await shot(page, `varsler-${label}-bunn`);
  };
  await fits('375', 375, 667, ''); await fits('320-stor-skrift', 320, 568, '200%');
  await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await open(page, '/', 'main'); await box('lost-strokes').first().waitFor({ timeout: 30000 }).catch(() => {});
  has('Hjem teller de tre på det leverte kortet og det ene som ble byttet ut', await text('lost-strokes'), '4 slag kom ikke med.'); has('Hjem sier fra om det som ikke er sendt', await text('refused-strokes'), 'Noe du førte for andre, er ikke sendt.'); await shot(page, 'varsler-hjem');
  // «+» on a number the server gave: it is typed here from then on, so the player is told when it is replaced.
  await open(page, hole(14), RAIL); const row = page.locator(`[data-testid="flight-row"][data-player-id="${per.id}"]`);
  check('hull 14 viser tallet fra serveren', !!(await poll(async () => (await row.getByTestId('score-number').textContent()) === '4', 20000)), await row.getByTestId('score-number').textContent());
  await row.click(); await page.waitForTimeout(600); await box('rail-step-up').click();
  check('«+» er lagret', !!(await poll(async () => (await stored(per, 14)) === 5)), await stored(per, 14)); await page.waitForTimeout(1500);
  await put(per, 14, 3); await open(page, hole(9), RAIL); await poll(async () => (await text('conflict-notice')).includes('hull 14'));
  has('et tall satt med «+» blir byttet ut: varselet kommer', await text('conflict-notice'), `${called(per, everybody)}, hull 14: du førte 5. Nå står det 3.`); await shot(page, 'varsler-pluss');
  // The other phone sends the same number, and then a new one: only the last is told.
  const eleven = await enter(page, game, 11, per); check('hull 11 er lagret', !!(await poll(async () => (await stored(per, 11)) === eleven)), await stored(per, 11));
  await put(per, 11, eleven); await open(page, hole(9), RAIL);
  check('samme tall fra den andre telefonen: ikke noe varsel', (await poll(async () => (await phone(page, 'scores', key(per, 11)))?.enteredBy === per.id)) === true && (await phone(page, 'conflicts', key(per, 11))) === null);
  await put(per, 11, eleven + 1); await open(page, hole(9), RAIL); await poll(async () => (await text('conflict-notice')).includes('hull 11'));
  has('så et nytt tall: varselet har begge', await text('conflict-notice'), `${called(per, everybody)}, hull 11: du førte ${eleven}. Nå står det ${eleven + 1}.`);
  // The card is corrected to the number that was typed: that line goes.
  await put(ola, 5, typed[5]); await open(page, hole(9), RAIL); await box('lost-strokes').waitFor(); await poll(async () => !(await text('lost-strokes')).includes('Hull 5:'));
  const rest = await text('lost-strokes'); check('kortet rettes til tallet som ble ført: linja er borte', !rest.includes('Hull 5:') && rest.includes('Hull 7:'), rest);
  // A new notice for hole 7 comes while the question is open: only the one the player saw goes.
  const tab = await ctx.newPage(); await open(tab, '/sw.js'); const old = await phone(tab, 'conflicts', key(ola, 7)); page.off('dialog', accept);
  page.once('dialog', async (d) => { await lay(tab, [['conflicts', { ...old, localStrokes: 9, serverStrokes: 3, resolvedAt: now() }]]); await d.accept(); });
  await box('lost-dismiss').click(); await page.waitForTimeout(2000); page.on('dialog', accept); await tab.close(); await open(page, hole(9), RAIL); await box('lost-strokes').waitFor();
  const left = await text('lost-strokes'); check('«Fjern varselet» mens et nytt varsel kommer: bare det nye står', left.includes('Hull 7: du førte 9. Kortet har 3.') && !left.includes('Hull 8:'), left);
  await box('lost-dismiss').click(); await page.waitForTimeout(1500); check('«Fjern varselet» tar boksen', (await box('lost-strokes').count()) === 0);
  // The notice about the team's card is laid on the phone. This is about the text and the picture, not about the lock.
  await lay(page, [[12, 4], [13, null]].map(([holeNumber, serverStrokes]) => ['conflicts', { id: key(kari, holeNumber), gameId: game, userId: kari.id, holeNumber, localStrokes: 6, serverStrokes, resolvedAt: now(), forOwnScore: true, teamDelivered: true }]));
  await open(page, hole(9), RAIL); await box('lost-strokes').waitFor(); has('«Laget har levert» (lagt på telefonen): begge tallene', await text('lost-strokes'), 'Hull 12: du førte 6. Kortet har 4.'); has('«Laget har levert»: et tomt hull', await text('lost-strokes'), 'Hull 13: du førte 6. Kortet er tomt der.'); await shot(page, 'varsler-laget');
  await open(page, '/', 'main'); await box('lost-strokes').first().waitFor(); await page.waitForTimeout(1000); check('Hjem har én linje per grunn', (await box('lost-strokes').count()) === 2, (await box('lost-strokes').allInnerTexts()).join(' | ')); await shot(page, 'varsler-hjem-to-linjer');
  // A stroke the phone has given up on: without network the notice stands, with network the hole takes the server's number.
  await put(per, 10, 3); await open(page, hole(9), RAIL); await page.waitForTimeout(1500); const id = key(per, 10); const long = '2026-01-01T00:00:00.000Z';
  await lay(page, [['scores', { id, gameId: game, userId: per.id, holeNumber: 10, strokes: 9, putts: null, enteredBy: kari.id, clientUpdatedAt: new Date(Date.now() + 1000).toISOString(), serverUpdatedAt: null }], ['syncQueue', { id, scoreId: id, attemptCount: 5, lastError: 'violates check constraint', createdAt: long, abandonedAt: long }]]);
  await open(page, hole(10), RAIL); await box('quarantine-banner').waitFor(); await ctx.route('**/rest/v1/scores*', (r) => r.abort()); await box('quarantine-dismiss').click(); await box('quarantine-dismiss-failed').waitFor({ timeout: 20000 }).catch(() => {});
  has('«Fjern varselet» uten nett: varselet står og sier hvorfor', await text('quarantine-dismiss-failed'), 'Prøv igjen når du har nett.');
  await ctx.unroute('**/rest/v1/scores*'); await box('quarantine-dismiss').click(); await box('quarantine-banner').waitFor({ state: 'detached', timeout: 20000 }).catch(() => {});
  const now10 = { tall: (await phone(page, 'scores', id))?.strokes, iKø: !!(await phone(page, 'syncQueue', id)) }; check('«Fjern varselet» med nett: hullet har serverens tall, og ingenting venter', now10.tall === 3 && !now10.iKø, JSON.stringify(now10));
} catch (e) { bad++; console.log(`FEIL skriptet stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 400)} på ${page ? new URL(page.url()).pathname : 'ingen side'} (skal være ferdig)`); if (page) await shot(page, 'varsler-stopp'); }
finally { await browser.close(); await finish(game); }
console.log(bad ? `${bad} FEIL` : 'alt OK'); process.exit(bad ? 1 : 0);
