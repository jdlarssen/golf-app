// An account is deleted in the middle of a round where the team shares one ball (#2067). The one who leaves owns the team's
// row, so the partner takes it over: the holes that are entered stay on the team, the partner corrects one, goes on and
// delivers. The account is one this script makes, so it runs on a local database only. Makes its own round and finishes it.
import { randomUUID } from 'node:crypto';
import { cast, check, chromium, db, end, finish, isLocal, login, must, note, out, tee } from './lib.mjs';
const BASE = process.env.BASE; const stamp = Date.now(); const now = () => new Date().toISOString();
const poll = async (read, ok = Boolean, ms = 40000) => { const from = Date.now(); for (;;) { const v = await read(); if (ok(v) || Date.now() - from > ms) return v; await new Promise((r) => setTimeout(r, 600)); } };
const row = (page, id) => page.locator(`[data-testid="flight-row"][data-player-id="${id}"]`);
const number = async (page, id) => (await row(page, id).getByTestId('score-number').innerText()).trim();
const open = async (page, path, sel) => { await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.locator(sel).first().waitFor({ timeout: 45000 }); await page.waitForTimeout(1500); };
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
/** Taps the row and then a number in the rail that is not on the row already, and gives the number. */
const enter = async (page, id, not = null) => {
  await row(page, id).click(); await page.waitForTimeout(500);
  const all = await page.getByTestId('rail-option').evaluateAll((els) => els.map((e) => Number(e.dataset.strokes))); const n = all.filter((v) => v !== not)[1];
  await page.locator(`[data-testid="rail-option"][data-strokes="${n}"]`).click(); await page.waitForTimeout(1200); return n;
};

if (!isLocal) note('sletting midt i en runde: den lager en bruker, og det gjør prøven bare på en lokal base');
else {
  const { anne, kari, ola, per } = await cast(); const t = await tee(); let game; let page; const browser = await chromium.launch();
  try {
    // The team's row belongs to the lowest id among the active ones, so this one owns it until the account is gone.
    const id = `00000000${randomUUID().slice(8)}`; const email = `torny+slettes-lag-${stamp}@example.test`; const name = 'Mona Lagprøve';
    must(await db.auth.admin.createUser({ id, email, email_confirm: true }));
    must(await db.from('users').update({ name, hcp_index: 18, handicap_updated_at: now(), profile_completed_at: now(), gender: 'mens' }).eq('id', id).select('id').single());
    game = must(await db.from('games').insert({
      name: `TEST-Sletting-lag-${stamp}`, course_id: t.course_id, tee_box_id: t.id, status: 'active', started_at: now(), created_by: anne.id, registration_mode: 'invite_only', registration_type: 'solo',
      game_mode: 'texas_scramble', mode_config: { kind: 'texas_scramble', team_size: 2, teams_count: 2, team_handicap_pct: 10 }, require_peer_approval: false,
    }).select('id').single()).id;
    must(await db.from('game_players').insert([[id, 1], [ola.id, 1], [kari.id, 2], [per.id, 2]].map(([user_id, team]) => ({ game_id: game, user_id, team_number: team, flight_number: 1, course_handicap: 18, tee_gender: 'mens', accepted_at: now() }))).select('user_id'));
    const stored = async (user, hole) => must(await db.from('scores').select('strokes').eq('game_id', game).eq('user_id', user).eq('hole_number', hole))[0]?.strokes ?? null;
    const hole = (p, n) => open(p, `/games/${game}/holes/${n}`, '[data-testid=score-rail]');

    // 1. Mona enters two holes for the team. Ola has the round open on another phone.
    const mona = page = await login(browser, BASE, email, `/games/${game}/holes/1`); await hole(mona, 1); const typed = [];
    for (const n of [1, 2]) { if (n > 1) await hole(mona, n); typed.push(await enter(mona, id)); check(`hull ${n} er lagret på raden til laget`, await poll(() => stored(id, n), (v) => v === typed[n - 1]), typed[n - 1]); }
    const mate = await login(browser, BASE, ola.email, `/games/${game}/holes/1`); await hole(mate, 1);
    check('makkeren ser slaget på hull 1', await poll(() => number(mate, id), (v) => v === String(typed[0])), typed[0]); await shot(mate, '1-makkeren-foer');

    // 2. Mona deletes the account. The page says what happens to a round under way.
    await open(mona, '/profile/slett-konto', '[data-testid=delete-account-submit]');
    check('siden sier at gruppa spiller videre', (await mona.locator('main').first().innerText()).includes('I en runde som pågår, blir du trukket automatisk, og resten av gruppa spiller videre.'), true); await shot(mona, '2-slett-konto');
    await mona.getByTestId('delete-account-submit').click(); await mona.waitForURL((u) => u.pathname.endsWith('/login'), { timeout: 60000 });
    await mona.getByText('Kontoen din er slettet.').waitFor({ timeout: 30000 }).catch(() => {}); check('etterpå står det at kontoen er slettet', await mona.getByText('Kontoen din er slettet.').count() > 0, true); await shot(mona, '3-slettet');
    const gone = must(await db.from('users').select('name, email, deleted_at').eq('id', id).single()); check('navnet og adressen er borte', Boolean(gone.deleted_at) && gone.name !== name && gone.email !== email, true);
    check('spilleren er trukket fra runden', must(await db.from('game_players').select('withdrawn_at').eq('game_id', game).eq('user_id', id).single()).withdrawn_at !== null, true);
    check('slagene hen førte, står fortsatt', `${await stored(id, 1)} og ${await stored(id, 2)}`, typed.join(' og '));

    // 3. Ola goes on. The team's row is Ola's now, and the first two holes are still on the team.
    page = mate; await hole(mate, 1); check('hull 1: raden til laget er makkerens, og slaget står', await poll(() => number(mate, ola.id).catch(() => null), (v) => v === String(typed[0])), typed[0]);
    check('navnet til den som er slettet, står ikke på hullsiden', (await mate.locator('main').first().innerText()).includes('Mona'), false); await shot(mate, '4-makkeren-overtar');
    const fixed = await enter(mate, ola.id, typed[0]); check('makkeren retter hull 1', await poll(() => stored(ola.id, 1), (v) => v === fixed), fixed);
    await hole(mate, 3); const third = await enter(mate, ola.id); check('makkeren fører hull 3', await poll(() => stored(ola.id, 3), (v) => v === third), third);
    await hole(mate, 1); check('hull 1 viser tallet som er rettet', await poll(() => number(mate, ola.id), (v) => v === String(fixed)), fixed);
    await hole(mate, 2); check('hull 2 har fortsatt tallet fra før', await poll(() => number(mate, ola.id), (v) => v === String(typed[1])), typed[1]);

    // 4. The rest of the round, then the delivery. The sum takes the corrected hole and the one that was left behind.
    const line = (user, from, strokes) => Array.from({ length: 19 - from }, (_, i) => ({ game_id: game, user_id: user, hole_number: from + i, strokes, entered_by: user, client_updated_at: now() }));
    must(await db.from('scores').insert([...line(ola.id, 4, 5), ...line([kari.id, per.id].sort()[0], 1, 6)]).select('id')); const sum = fixed + typed[1] + third + 15 * 5;
    await open(mate, `/games/${game}/leaderboard`, '[data-testid=team-leaderboard]'); const board = await mate.getByTestId('team-leaderboard').innerText();
    check('tavla har begge lagene, og ikke navnet til den som er slettet', `${/Deg og Slettet/.test(board)} ${/Kari og Per/.test(board)} ${board.includes('Mona')}`, 'true true false'); await shot(mate, '5-tavla');
    await open(mate, `/games/${game}/submit`, '[data-testid=submit-scorecard]'); const card = (await mate.locator('main').first().innerText()).replace(/\s+/g, ' ');
    check('leveringen har summen med hullene fra begge', (card.match(/Brutto totalt: (\d+)/) ?? [])[1] ?? 'ingen sum', sum); await shot(mate, '6-levering');
    await mate.getByTestId('submit-scorecard').click(); const mine = () => db.from('game_players').select('submitted_at').eq('game_id', game).eq('user_id', ola.id).single();
    check('laget er levert', Boolean(await poll(async () => must(await mine()).submitted_at)), true);
    await finish(game); await open(mate, `/games/${game}/leaderboard`, 'main'); await mate.waitForTimeout(2500); const result = await mate.locator('main').first().innerText();
    check('resultatet har ikke navnet til den som er slettet', result.includes('Mona'), false); await shot(mate, '7-resultatet');
  } catch (e) {
    check('skriptet kom i mål', `stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}${page ? ` på ${new URL(page.url()).pathname}` : ''}`, 'ja');
  } finally {
    await browser.close();
    if (game && must(await db.from('games').select('status').eq('id', game).single()).status !== 'finished') await finish(game);
  }
}
end();
