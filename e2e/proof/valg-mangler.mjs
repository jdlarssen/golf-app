// Delivering a card when a hole lacks its Wolf or bingo choice: the sheet asks, and «Lever likevel»
// always delivers. One Wolf round and one Bingo Bango Bongo round, both with Kari, Ola and Per.
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const now = Date.now(); const base = process.env.BASE; const at = new Date(now).toISOString();
const who = await cast(); const t = await tee(); const games = {};
// Three players: the Wolf rotation runs evenly through all 18 holes. Kari 1, 4, 7 …, Ola 2, 5, 8 …, Per 3, 6, 9 …
const players = [who.kari, who.ola, who.per];
const wolfOn = (hole) => players[(hole - 1) % 3];
const holes = Array.from({ length: 18 }, (_, i) => i + 1);

const make = async (key, game_mode, mode_config) => {
  const id = must(await db.from('games').insert({
    name: `TEST-Valg-${key}-${now}`, course_id: t.course_id, tee_box_id: t.id, game_mode, mode_config,
    registration_mode: 'invite_only', registration_type: 'solo', status: 'active', started_at: new Date(now - 3600000).toISOString(), created_by: who.kari.id,
  }).select('id').single()).id;
  games[key] = id;
  must(await db.from('game_players').insert(players.map((u, i) => ({ game_id: id, user_id: u.id, team_number: game_mode === 'wolf' ? i + 1 : null, flight_number: 1, course_handicap: 18, accepted_at: at }))).select('user_id'));
  must(await db.from('scores').insert(players.flatMap((u, i) => holes.map((hole_number) => ({ game_id: id, user_id: u.id, hole_number, strokes: 4 + i, entered_by: u.id, client_updated_at: at })))).select('id'));
};
const choose = (list) => db.from('wolf_hole_choices').insert(list.map((hole_number) => ({ game_id: games.wolf, hole_number, wolf_user_id: wolfOn(hole_number).id, choice: 'lone', entered_by: wolfOn(hole_number).id }))).select('hole_number');
const delivered = async (key, u) => Boolean(must(await db.from('game_players').select('submitted_at').eq('game_id', games[key]).eq('user_id', u.id).single()).submitted_at);
const deliveredSoon = async (key, u) => {
  for (let i = 0; i < 30; i++) { if (await delivered(key, u)) return true; await new Promise((r) => setTimeout(r, 500)); }
  return false;
};

const browser = await chromium.launch();
try {
  await make('wolf', 'wolf', { kind: 'wolf', team_size: 1, teams_count: 3, wolf_scoring: 'net' });
  await make('bingo', 'bingo_bango_bongo', { kind: 'bingo_bango_bongo', team_size: 1 });
  // Wolf: hole 5 (Ola) and 6 (Per) lack the choice. Bingo: hole 4 has none of the three, hole 8 has one.
  must(await choose(holes.filter((h) => h !== 5 && h !== 6)));
  must(await db.from('bingo_bango_bongo_holes').insert(holes.filter((h) => h !== 4).map((hole_number) => ({
    game_id: games.bingo, hole_number, bingo_user_id: who.kari.id, bango_user_id: hole_number === 8 ? null : who.ola.id, bongo_user_id: hole_number === 8 ? null : who.per.id, entered_by: who.kari.id,
  }))).select('hole_number'));

  const sheet = (page) => page.getByRole('dialog');
  const said = (page) => page.getByTestId('missing-choices-ask').innerText();
  const card = async (page, key) => { await page.goto(`/games/${games[key]}/submit`, { timeout: 60000 }); await page.getByTestId('submit-scorecard').waitFor({ timeout: 60000 }); };
  const deliver = (page) => page.getByTestId('submit-scorecard').click({ timeout: 30000 });

  // 1. Per: two holes lack the choice, and only hole 6 is his to fix.
  const per = await login(browser, base, who.per.email, `/games/${games.wolf}/submit`);
  await deliver(per);
  await sheet(per).waitFor({ timeout: 10000 });
  check('Wolf, to hull: teksten', (await said(per)).includes('Hull 5 og 6 mangler Wolf-valget. Hullene gir ingen poeng.'), true);
  check('Per sendes til hullet der han selv er ulv', await sheet(per).getByRole('link', { name: 'Gå til hull 6' }).count(), 1);
  check('siden er ikke bredere enn skjermen', await per.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await per.waitForTimeout(600);
  await per.screenshot({ path: `${out}/1-wolf-to-hull.png` });
  await sheet(per).getByRole('button', { name: 'Lukk' }).click();
  await sheet(per).waitFor({ state: 'hidden', timeout: 10000 });
  check('lukket: kortet er ikke levert', await delivered('wolf', who.per), false);

  await deliver(per);
  await sheet(per).getByRole('link', { name: 'Gå til hull 6' }).click();
  await per.waitForURL((u) => u.pathname.endsWith('/holes/6'), { timeout: 30000 });
  check('«Gå til hull 6» åpner hull 6', new URL(per.url()).pathname, `/games/${games.wolf}/holes/6`);
  check('kortet er fortsatt ikke levert', await delivered('wolf', who.per), false);

  // Per has chosen. One hole left, and it is Ola's: the text names him.
  must(await choose([6]));
  await card(per, 'wolf');
  await deliver(per);
  await sheet(per).waitFor({ timeout: 10000 });
  const one = await said(per);
  check('Wolf, ett hull: teksten navngir ulven', one.includes('Hull 5 mangler Wolf-valget til') && one.includes(who.ola.name.split(' ')[0]) && one.includes('Hullet gir ingen poeng.'), true);
  // The sheet ignores the second half of a double tap.
  await per.waitForTimeout(1000);
  await per.screenshot({ path: `${out}/2-wolf-ett-hull.png` });
  await sheet(per).getByRole('button', { name: 'Lever likevel' }).click();
  check('«Lever likevel» leverer kortet', await deliveredSoon('wolf', who.per), true);
  await per.context().close();

  // 2. Kari: Ola chooses while her page is open. The sheet sees it and closes, and nothing is delivered.
  const kari = await login(browser, base, who.kari.email, `/games/${games.wolf}/submit`);
  await kari.getByTestId('submit-scorecard').waitFor({ timeout: 60000 });
  must(await choose([5]));
  await deliver(kari);
  await sheet(kari).waitFor({ state: 'hidden', timeout: 20000 });
  await kari.waitForTimeout(3000);
  check('valget kom imens: arket er borte', await sheet(kari).count(), 0);
  check('valget kom imens: kortet er ikke levert av seg selv', await delivered('wolf', who.kari), false);
  await deliver(kari);
  check('alle valg er gjort: «Lever» leverer uten å spørre', await deliveredSoon('wolf', who.kari), true);

  // 3. Bingo Bango Bongo: only the hole with none of the three.
  await card(kari, 'bingo');
  await deliver(kari);
  await sheet(kari).waitFor({ timeout: 10000 });
  check('bingo: teksten nevner bare hull 4', (await said(kari)).includes('Hull 4 mangler bingo, bango og bongo. Hullet gir ingen poeng.'), true);
  await kari.waitForTimeout(600);
  await kari.screenshot({ path: `${out}/3-bingo.png` });

  // 4. The organiser sees the same line where the round is finished.
  await kari.goto(`/games/${games.bingo}/avslutt`, { timeout: 60000 });
  await kari.getByTestId('missing-choices').first().waitFor({ timeout: 60000 });
  check('avslutt-siden: den samme linja', await kari.getByTestId('missing-choices').first().innerText(), 'Hull 4 mangler bingo, bango og bongo. Hullet gir ingen poeng.');
  await kari.screenshot({ path: `${out}/4-avslutt.png`, fullPage: true });
} finally {
  await browser.close();
  for (const id of Object.values(games)) await finish(id);
}
end();
