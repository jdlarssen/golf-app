// Cup matches that read a round card, on the website. The round is set up through the route the app uses: greensome on holes
// 1-9, best ball and two singles on 10-18. One card for the four players, four matches that read it. Checks the start, one
// ball per team and then one each on the same card, what the matches show, the delivery and the result. Makes its own cup,
// finishes it, deletes nothing.
import { createClient } from '@supabase/supabase-js';
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE; const who = await cast(); const t = await tee(); const stamp = Date.now();
const { kari, ola, per, selma } = who; const team1 = [kari, ola], team2 = [per, selma], four = [...team1, ...team2];
const now = () => new Date().toISOString();
const poll = async (fn, ms = 40000) => { const from = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - from > ms) return null; await new Promise((r) => setTimeout(r, 600)); } };
/** Kari's token, as the app sends it. A client of its own: `db` must stay the admin. */
const token = await (async () => {
  const otp = must(await db.auth.admin.generateLink({ type: 'magiclink', email: kari.email })).properties.email_otp;
  const app = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  return must(await app.auth.verifyOtp({ type: 'email', email: kari.email, token: otp })).session.access_token;
})();
const api = async (method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const text = await r.text(); if (!r.ok) throw new Error(`${method} ${path.replace(/[0-9a-f-]{36}/g, '…')} ga ${r.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
};
let cup = null; let page; const browser = await chromium.launch();
const games = async () => must(await db.from('games').select('id, game_mode, status, hole_from, hole_to, source_game_id, is_round_card, tournament_match_label').eq('tournament_id', cup));
const statuses = async () => [...new Set((await games()).map((g) => g.status))].sort().join(', ');
const shot = (name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
const open = async (path, sel) => { await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.locator(sel).first().waitFor({ timeout: 45000 }); await page.waitForTimeout(1500); };
const id = (testid) => page.getByTestId(testid);
const enter = async (userId, which) => {
  await page.locator(`[data-testid="flight-row"][data-player-id="${userId}"]`).click(); await page.waitForTimeout(500);
  const all = await id('rail-option').evaluateAll((els) => els.map((e) => Number(e.dataset.strokes)));
  await id('rail-option').nth(which === 'low' ? 0 : all.length - 1).click(); await page.waitForTimeout(1200); return all.at(which === 'low' ? 0 : -1);
};
const stored = async (game, hole) => must(await db.from('scores').select('user_id, strokes').eq('game_id', game).eq('hole_number', hole));
try {
  cup = (await api('POST', '/api/cup', { name: `TEST-Rundekort-cup-${stamp}`, team1Name: 'Furu', team2Name: 'Gran', winPoints: '', tiePoints: '' })).id; console.log('cup', cup);
  await api('PUT', `/api/cup/${cup}/plan`, { courseId: t.course_id, teeBoxId: t.id, teeOffAt: new Date(Date.now() + 86400e3).toISOString(), presetId: 'splittet-cup-dag', customSessions: null, strategy: 'handicap', bestBallAllowancePct: null });
  for (const u of four) {
    await api('POST', `/api/cup/${cup}/participants`, { userId: u.id });
    await api('POST', `/api/cup/${cup}/participants/${u.id}/role`, { teamNumber: team1.includes(u) ? 1 : 2, isCaptain: false, groupNumber: 1 });
  }
  const back = { from: 10, to: 18 }; const sides = (a, b) => ({ side1: a.map((u) => u.id), side2: b.map((u) => u.id) });
  const match = (key, type, holes, allowancePct) => ({ id: key, type, holes, winPoints: 1, tiePoints: 0.5, allowancePct });
  await api('POST', `/api/cup/${cup}/generate`, { replaces: [], setup: {
    teamBall: [{ from: 1, to: 9, format: 'greensome_matchplay' }],
    matches: [match('greensome', 'greensome_matchplay', { from: 1, to: 9 }, 100), match('best-ball', 'fourball_matchplay', back, 90), match('singel-1', 'singles_matchplay', back, 100), match('singel-2', 'singles_matchplay', back, 100)],
    groups: [{ players: four.map((u) => ({ userId: u.id, team: team1.includes(u) ? 1 : 2 })), sides: { greensome: sides(team1, team2), 'best-ball': sides(team1, team2), 'singel-1': sides([kari], [per]), 'singel-2': sides([ola], [selma]) } }],
  } });
  await api('POST', `/api/cup/${cup}/start`);
  const made = await games(); const card = made.find((g) => g.is_round_card); const matches = made.filter((g) => !g.is_round_card);
  check('runden har ett kort og fire matcher', `${made.length - matches.length} og ${matches.length}`, '1 og 4');
  if (!card || matches.length !== 4) throw new Error('runden mangler');
  check('alle matchene leser kortet', matches.every((g) => g.source_game_id === card.id), true);
  const green = matches.find((g) => g.game_mode === 'greensome_matchplay'), ball = matches.find((g) => g.game_mode === 'fourball_matchplay'), singles = matches.filter((g) => g.game_mode === 'singles_matchplay');
  if (!green || !ball || singles.length !== 2) throw new Error('matchene har feil format');
  const mySingle = must(await db.from('game_players').select('game_id').eq('user_id', kari.id).in('game_id', singles.map((g) => g.id)).single()).game_id;

  page = await login(browser, BASE, kari.email, '/profile'); page.on('dialog', (d) => void d.accept());
  await open(`/games/${mySingle}`, 'main'); await shot('1-match-foer-start');
  check('en match i runden kan ikke startes alene', await id('start-scheduled-game').count(), 0);
  await open(`/games/${card.id}`, '[data-testid=start-scheduled-game]'); await id('start-scheduled-game').first().click();
  check('kortet og alle matchene starter sammen', Boolean(await poll(async () => (await statuses()) === 'active')), true);

  // Holes 1-9: one ball per team. Holes 10-18: everybody has a ball. The same card.
  await open(`/games/${card.id}/holes/1`, '[data-testid=score-rail]');
  const seats = await id('flight-row').evaluateAll((els) => els.map((e) => e.dataset.playerId));
  const owner1 = seats.find((s) => team1.some((u) => u.id === s)), owner2 = seats.find((s) => team2.some((u) => u.id === s));
  check('hull 1 har én linje per lag', seats.length === 2 && Boolean(owner1 && owner2), true);
  const low = await enter(owner1, 'low'), high = await enter(owner2, 'high');
  const saved = await poll(async () => { const s = await stored(card.id, 1); return s.length === 2 ? s : null; }); const of = (u) => saved?.find((s) => s.user_id === u)?.strokes ?? 'ingen';
  check('hull 1 i basen, på kortet', `${of(owner1)} og ${of(owner2)}`, `${low} og ${high}`); await shot('2-kortet-hull-1');
  await open(`/games/${card.id}/holes/10`, '[data-testid=score-rail]');
  check('hull 10 har én linje per spiller', await id('flight-row').count(), 4);
  const mine = await enter(kari.id, 'low');
  check('slaget til Kari på hull 10, på kortet', await poll(async () => (await stored(card.id, 10)).find((s) => s.user_id === kari.id)?.strokes), mine); await shot('3-kortet-hull-10');

  // The match shows the strokes on the card while it is played, and has none of its own.
  await open(`/games/${green.id}/leaderboard`, '[data-testid=foursomes-status-banner]');
  check('greensomen er i gang etter ett hull', await id('foursomes-banner-live').count(), 1); await shot('4-greensome-etter-ett-hull');
  await open(`/games/${mySingle}`, `a[href*="/games/${card.id}"]`);
  check('matchen viser vei til kortet', await page.locator(`a[href*="/games/${card.id}"]`).count() > 0, true);
  await page.goto(`/games/${mySingle}/holes/10`, { timeout: 60000 }); await page.waitForTimeout(1500);
  check('matchen har ingen hullside', new URL(page.url()).pathname.endsWith(`/games/${mySingle}`), true);

  // The rest of the strokes: 3 for team 1 and 9 for team 2. Team 1 wins every hole, so a match over nine holes ends 5&4.
  const line = (user_id, from, to, strokes) => Array.from({ length: to - from + 1 }, (_, i) => ({ game_id: card.id, user_id, hole_number: from + i, strokes, entered_by: user_id, client_updated_at: now() }));
  must(await db.from('scores').insert([...line(owner1, 2, 9, 3), ...line(owner2, 2, 9, 9), ...four.flatMap((u) => line(u.id, u === kari ? 11 : 10, 18, team1.includes(u) ? 3 : 9))]).select('id'));
  for (const [name, prefix, game] of [['greensome', 'foursomes', green.id], ['best ball', 'fourball', ball.id], ['Karis singel', 'matchplay', mySingle]]) {
    await open(`/games/${game}/leaderboard`, `[data-testid=${prefix}-status-banner]`);
    const text = (await id(`${prefix}-banner-decided`).allInnerTexts()).join(' ').replace(/\s+/g, ' '); console.log(`  ${name}:`, text);
    check(`${name} er avgjort 5&4`, /5\s*&\s*4/.test(text), true);
  }
  await shot('5-singel-avgjort');
  check('matchene har ingen egne slag i basen', must(await db.from('scores').select('id').in('game_id', matches.map((g) => g.id))).length, 0);

  // Kari delivers the card on the site. The others deliver from their phones. The matches follow the card.
  const theyDeliver = async (users) => must(await db.from('game_players').update({ submitted_at: now() }).eq('game_id', card.id).in('user_id', users.map((u) => u.id)).is('submitted_at', null).select('user_id'));
  await theyDeliver(team2); await open(`/games/${card.id}/submit`, '[data-testid=submit-scorecard]'); await shot('6-lever'); await id('submit-scorecard').click();
  check('Karis kort er levert', Boolean(await poll(async () => must(await db.from('game_players').select('submitted_at').eq('game_id', card.id).eq('user_id', kari.id).single()).submitted_at)), true);
  await theyDeliver([ola]);
  await open(`/cup/${cup}`, `[data-testid="cup-public-match-status-${green.id}"]`);
  check('cupsiden viser matchene og ikke kortet', `${await page.locator('[data-testid^=cup-public-match-status-]').count()} matcher, ${await id(`cup-public-match-status-${card.id}`).count()} kort`, '4 matcher, 0 kort');
  for (const g of matches) check(`cupsiden: ${g.tournament_match_label}`, await id(`cup-public-match-status-${g.id}`).getAttribute('data-status'), 'scorecardsSubmitted');
  await shot('7-cupsiden');

  await open(`/admin/cup/${cup}`, '[data-testid=cup-finish-submit]'); await id('cup-finish-submit').click();
  check('ett trykk avslutter cupen', await page.waitForURL(/status=finished/, { timeout: 60000 }).then(() => true, () => false), true);
  check('kortet og matchene er avsluttet', await statuses(), 'finished');
  await open(`/cup/${cup}/resultater`, '[data-testid=cup-results-totals]');
  const totals = (await id('cup-results-totals').innerText()).split('\n').map((s) => s.trim()).filter(Boolean);
  check('poengene på resultatsiden', totals.slice(0, 4).join(' '), 'Furu 4 Gran 0');
  check('matcher på resultatsiden', await page.locator('[data-testid^=cup-results-match-score-]').count(), 4);
  for (const g of matches) check(`resultatet i ${g.tournament_match_label}`, (await id(`cup-results-match-score-${g.id}`).innerText()).trim(), '1–0');
  await shot('8-resultater');
} catch (e) {
  check('skriptet gikk til slutten', `stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}${page ? ` på ${new URL(page.url()).pathname}` : ''}`, 'ja');
} finally {
  await browser.close();
  if (cup) {
    for (const g of (await games()).sort((a, b) => Number(a.is_round_card) - Number(b.is_round_card))) if (g.status !== 'finished') await finish(g.id);
    must(await db.from('tournaments').update({ status: 'finished', finished_at: now() }).eq('id', cup).neq('status', 'finished').select('id'));
    console.log('cupen er avsluttet');
  }
}
end();
