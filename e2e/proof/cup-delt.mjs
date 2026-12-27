// A split cup day on the website, from the setup to the result: the organiser picks the course and the format, signs up
// four players, puts them on teams, makes the matches, starts the cup and both rounds, types strokes, delivers and ends the
// cup. The strokes are such that team 1 wins every match. Makes its own cup, finishes it, deletes nothing.
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE; const who = await cast(); const t = await tee(); const stamp = Date.now();
const { kari, ola, per, selma } = who; const team1 = [kari, ola], team2 = [per, selma], four = [...team1, ...team2];
const now = () => new Date().toISOString();
const poll = async (fn, ms = 40000) => { const from = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - from > ms) return null; await new Promise((r) => setTimeout(r, 600)); } };
const cup = must(await db.from('tournaments').insert({ name: `TEST-Delt-cupdag-${stamp}`, team_1_name: 'Furu', team_2_name: 'Gran', points_to_win: 2.5, status: 'draft', created_by: kari.id }).select('id').single()).id;
console.log('cup', cup);
const games = async () => must(await db.from('games').select('id, game_mode, status, hole_from, hole_to, source_game_id, course_id, tee_box_id').eq('tournament_id', cup));
const statuses = async (list = null) => [...new Set((list ?? await games()).map((g) => g.status))].sort().join(', ');
const browser = await chromium.launch(); let page;
const shot = (name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
const open = async (path, sel) => { await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.locator(sel).first().waitFor({ timeout: 45000 }); await page.waitForTimeout(1500); };
/** The page is left when the action went through. A refusal stays on it, with a message. */
const leaves = async (part) => { const ok = await page.waitForURL((u) => !u.pathname.endsWith(part), { timeout: 40000 }).then(() => true, () => false); if (!ok) console.log('  siden sier:', (await page.locator('main').first().innerText()).replace(/\s+/g, ' ').slice(0, 500)); return ok; };
const id = (testid) => page.getByTestId(testid);
const row = (userId) => page.locator(`[data-testid="flight-row"][data-player-id="${userId}"]`);
/** Types the lowest or the highest number in the rail for one row, and gives the number. */
const enter = async (userId, which) => {
  await row(userId).click(); await page.waitForTimeout(500);
  const all = await id('rail-option').evaluateAll((els) => els.map((e) => Number(e.dataset.strokes ?? e.textContent)));
  await id('rail-option').nth(which === 'low' ? 0 : all.length - 1).click(); await page.waitForTimeout(1200); return all.at(which === 'low' ? 0 : -1);
};
const stored = async (game, hole) => must(await db.from('scores').select('user_id, strokes').eq('game_id', game).eq('hole_number', hole));
try {
  page = await login(browser, BASE, kari.email, '/profile'); page.on('dialog', (d) => void d.accept());

  await open(`/admin/cup/${cup}/oppsett`, '[data-testid=cup-plan-course]');
  await id('cup-plan-course').selectOption(t.course_id); await id('cup-plan-tee').selectOption(t.id);
  await id('cup-plan-preset-splittet-cup-dag').check(); await id('cup-plan-strategy-handicap').check();
  await shot('1-oppsett'); await id('cup-plan-save').click();
  check('oppsettet blir lagret', await leaves('/oppsett'), true);
  const plan = must(await db.from('tournament_plans').select('preset_id, course_id, tee_box_id').eq('tournament_id', cup).maybeSingle());
  check('oppsettet i basen er en splittet cup-dag på banen som ble valgt', plan?.preset_id === 'splittet-cup-dag' && plan.course_id === t.course_id && plan.tee_box_id === t.id, true);

  await open(`/admin/cup/${cup}/spillere`, '[data-testid^=cup-participants-add-]');
  for (const u of four) { await id(`cup-participants-add-${u.id}`).click(); await id(`cup-participants-remove-${u.id}`).waitFor({ timeout: 40000 }); }
  check('spillere på lista', must(await db.from('tournament_participants').select('user_id').eq('tournament_id', cup)).length, 4);
  await shot('2-spillere');

  await open(`/admin/cup/${cup}/generer`, '[data-testid=cup-wizard-step1]');
  for (const [n, team] of [[1, team1], [2, team2]]) for (const u of team) await id(`cup-wizard-assign-${u.id}-team${n}`).click();
  await id('cup-wizard-next').click(); await id('cup-wizard-step2-bundle').waitFor();
  check('grupper i forslaget', await page.locator('[data-testid^=cup-wizard-lineup-][data-testid$="-side1-0"]').count(), 1);
  await shot('3-matcher'); await id('cup-wizard-generate').click();
  check('matchene blir laget', await leaves('/generer'), true);

  const made = await games(); const pick = (mode) => made.filter((g) => g.game_mode === mode);
  const [green] = pick('greensome_matchplay'), [ball] = pick('best_ball'), singles = pick('singles_matchplay');
  check('matcher i cupen', made.map((g) => g.game_mode).sort().join(', '), 'best_ball, greensome_matchplay, singles_matchplay, singles_matchplay');
  if (!green || !ball || singles.length !== 2) throw new Error('matchene mangler');
  check('hullene til greensome og best ball', `${green.hole_from}-${green.hole_to} og ${ball.hole_from}-${ball.hole_to}`, '1-9 og 10-18');
  check('singlene leser slagene fra best ball', singles.every((g) => g.source_game_id === ball.id && g.hole_from === 10 && g.hole_to === 18), true);
  check('banen er den i oppsettet', made.every((g) => g.course_id === t.course_id && g.tee_box_id === t.id), true);

  await open(`/admin/cup/${cup}`, 'main'); await page.getByRole('button', { name: 'Start cupen' }).click();
  check('cupen er i gang', Boolean(await poll(async () => must(await db.from('tournaments').select('status').eq('id', cup).single()).status === 'active')), true);
  check('rundene venter til de blir startet', await statuses(), 'scheduled');
  for (const [name, g] of [['greensome', green], ['best ball', ball]]) {
    await open(`/games/${g.id}`, '[data-testid=start-scheduled-game]'); await id('start-scheduled-game').first().click();
    check(`${name} er startet`, Boolean(await poll(async () => (await games()).find((x) => x.id === g.id).status === 'active')), true);
  }
  check('singlene startet sammen med best ball', Boolean(await poll(async () => (await statuses()) === 'active')), true);

  // Greensome: one ball per team. The row of a team is kept on one of its two players.
  await open(`/games/${green.id}/holes/1`, '[data-testid=score-rail]');
  const seats = await page.getByTestId('flight-row').evaluateAll((els) => els.map((e) => e.dataset.playerId));
  const owner1 = seats.find((s) => team1.some((u) => u.id === s)), owner2 = seats.find((s) => team2.some((u) => u.id === s));
  check('greensome har én linje per lag', seats.length === 2 && Boolean(owner1 && owner2), true);
  const low = await enter(owner1, 'low'), high = await enter(owner2, 'high');
  const saved = await poll(async () => { const s = await stored(green.id, 1); return s.length === 2 ? s : null; });
  const of = (u) => saved?.find((s) => s.user_id === u)?.strokes ?? 'ingen';
  check('hull 1 i basen', `${of(owner1)} og ${of(owner2)}`, `${low} og ${high}`);
  await shot('4-greensome-hull-1');
  // Best ball: everybody has a ball.
  await open(`/games/${ball.id}/holes/10`, '[data-testid=score-rail]');
  check('best ball har én linje per spiller', await page.getByTestId('flight-row').count(), 4);
  const mine = await enter(kari.id, 'low');
  check('slaget til Kari på hull 10', await poll(async () => (await stored(ball.id, 10)).find((s) => s.user_id === kari.id)?.strokes), mine);

  // The rest of the strokes: 3 for team 1 and 9 for team 2.
  const cards = [[green.id, 2, 9, [[owner1, 3], [owner2, 9]]], [ball.id, 11, 18, four.map((u) => [u.id, team1.includes(u) ? 3 : 9])], [ball.id, 10, 10, four.filter((u) => u !== kari).map((u) => [u.id, team1.includes(u) ? 3 : 9])]];
  const rows = cards.flatMap(([game_id, from, to, of]) => of.flatMap(([user_id, strokes]) => Array.from({ length: to - from + 1 }, (_, i) => ({ game_id, user_id, hole_number: from + i, strokes, entered_by: user_id, client_updated_at: now() }))));
  must(await db.from('scores').insert(rows).select('id'));

  // A match without strokes of its own sends the player to the round that has them.
  const single = singles[0]; await open(`/games/${single.id}`, `a[href*="/games/${ball.id}"]`);
  check('singelen viser vei til runden der slagene blir ført', await page.locator(`a[href*="/games/${ball.id}"]`).count() > 0, true);
  await page.goto(`/games/${single.id}/holes/10`, { timeout: 60000 }); await page.waitForTimeout(1500);
  check('singelen har ingen hullside', new URL(page.url()).pathname.endsWith(`/games/${single.id}`), true);

  // Kari delivers both cards on the site. The others deliver from their phones.
  const theyDeliver = async (game, users) => must(await db.from('game_players').update({ submitted_at: now() }).eq('game_id', game).in('user_id', users.map((u) => u.id)).is('submitted_at', null).select('user_id'));
  for (const [name, g] of [['greensome', green], ['best ball', ball]]) {
    await theyDeliver(g.id, team2);
    await open(`/games/${g.id}/submit`, '[data-testid=submit-scorecard]'); await id('submit-scorecard').click();
    check(`${name}: Karis kort er levert`, Boolean(await poll(async () => must(await db.from('game_players').select('submitted_at').eq('game_id', g.id).eq('user_id', kari.id).single()).submitted_at)), true);
    await theyDeliver(g.id, [ola]);
  }
  await open(`/cup/${cup}`, `[data-testid="cup-public-match-status-${single.id}"]`);
  for (const [name, g] of [['greensome', green], ['best ball', ball], ['singel 1', singles[0]], ['singel 2', singles[1]]]) check(`cupsiden: ${name}`, await id(`cup-public-match-status-${g.id}`).getAttribute('data-status'), 'scorecardsSubmitted');
  await shot('5-cupsiden');

  await open(`/admin/cup/${cup}`, '[data-testid=cup-finish-submit]'); await shot('6-styr-cupen'); await id('cup-finish-submit').click();
  check('ett trykk avslutter cupen', await page.waitForURL(/status=finished/, { timeout: 60000 }).then(() => true, () => false), true);
  check('alle fire matchene er avsluttet', await statuses(), 'finished');
  check('vinneren i basen er lag 1', must(await db.from('tournaments').select('winner_team').eq('id', cup).single()).winner_team, 1);

  await open(`/cup/${cup}`, '[data-testid=cup-results-door]'); await open(`/cup/${cup}/resultater`, '[data-testid=cup-results-totals]');
  const totals = (await id('cup-results-totals').innerText()).split('\n').map((s) => s.trim()).filter(Boolean);
  check('poengene på resultatsiden', totals.slice(0, 4).join(' '), 'Furu 4 Gran 0');
  for (const g of made) check(`resultatet i ${g.game_mode}`, (await id(`cup-results-match-score-${g.id}`).innerText()).trim(), '1–0');
  check('resultatsiden er ikke bredere enn skjermen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await shot('7-resultater');
} catch (e) {
  check('skriptet gikk til slutten', `stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}${page ? ` på ${new URL(page.url()).pathname}` : ''}`, 'ja');
} finally {
  await browser.close();
  for (const g of await games()) if (g.status !== 'finished') await finish(g.id);
  must(await db.from('tournaments').update({ status: 'finished', finished_at: now() }).eq('id', cup).neq('status', 'finished').select('id'));
  console.log('cupen er avsluttet');
}
end();
