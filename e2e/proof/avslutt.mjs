// Ending a round when cards are missing: the pages the organiser sees (#3220). Makes one league with
// two rounds, looks at the admin page and the finish pages, ends both and looks at the league page.
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const day = 86400000; const now = Date.now(); const who = await cast(); const t = await tee(); const games = {};
const league = must(await db.from('leagues').insert({
  name: `TEST-Avslutning-liga-${now}`, season_start: new Date(now - day).toISOString().slice(0, 10), season_end: new Date(now + 30 * day).toISOString().slice(0, 10),
  format: 'stroke', scoring: 'net', standings_model: 'total', course_scope: 'single_course_single_tee', course_id: t.course_id, tee_box_id: t.id, status: 'active', created_by: who.anne.id,
}).select('id').single()).id;
const browser = await chromium.launch();
try {
  const round = must(await db.from('league_rounds').insert({
    league_id: league, sequence: 1, label: 'Runde 1', course_id: t.course_id, tee_box_id: t.id,
    opens_at: new Date(now - day).toISOString(), closes_at: new Date(now + 7 * day).toISOString(), original_closes_at: new Date(now + 7 * day).toISOString(),
  }).select('id').single()).id;
  must(await db.from('league_players').insert([who.kari, who.ola].map((u) => ({ league_id: league, user_id: u.id }))).select('user_id'));
  // Each card: the player, the number of holes, and whether it is delivered.
  const flight = async (key, cards) => {
    games[key] = must(await db.from('games').insert({
      name: `TEST-Avslutning-${key}-${now}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay' },
      registration_mode: 'invite_only', registration_type: 'solo', status: 'active', started_at: new Date(now - 3600000).toISOString(), created_by: who.anne.id, league_round_id: round,
    }).select('id').single()).id;
    const at = new Date().toISOString();
    must(await db.from('game_players').insert(cards.map(([u, , delivered]) => ({ game_id: games[key], user_id: u.id, flight_number: 1, course_handicap: 18, accepted_at: at, submitted_at: delivered ? at : null }))).select('user_id'));
    must(await db.from('scores').insert(cards.flatMap(([u, n]) => Array.from({ length: n }, (_, i) => ({ game_id: games[key], user_id: u.id, hole_number: i + 1, strokes: 5, entered_by: u.id, client_updated_at: at })))).select('id'));
  };
  await flight('manglerHull', [[who.kari, 17, true], [who.ola, 18, true]]);
  await flight('ikkeLevert', [[who.kari, 18, true], [who.ola, 13, false]]);

  const page = await login(browser, process.env.BASE, who.anne.email, '/profile');
  const at = async (path) => { await page.goto(path, { timeout: 60000 }); await page.getByTestId('league-finish-note').first().waitFor({ timeout: 60000 }); await page.waitForTimeout(1500); };
  const text = async (id) => (await page.getByTestId(id).allInnerTexts()).join(' | ') || '(ikke der)';
  const first = (u) => u.name.split(' ')[0];

  await at(`/admin/games/${games.manglerHull}`);
  const line = await text('league-finish-note'); console.log('  adminsiden:', line);
  check('adminsiden sier hvem kortet mangler hull for', line.includes(first(who.kari)) && line.includes('mangler hull'), true);
  check('adminsiden er ikke bredere enn skjermen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByTestId('league-finish-note').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/1-admin-390.png` });

  await at(`/games/${games.manglerHull}/avslutt`);
  check('avslutt-siden sier det samme', (await text('league-finish-note')).includes('mangler hull'), true);
  await page.screenshot({ path: `${out}/2-avslutt-mangler-hull.png`, fullPage: true });

  for (const [n, title, path] of [[3, 'spillsiden', `/games/${games.ikkeLevert}/avslutt`], [4, 'sekretariatet', `/admin/games/${games.ikkeLevert}/avslutt-likevel`]]) {
    await at(path);
    const said = await text('league-finish-note'); console.log(`  ${title}:`, said);
    check(`${title}: hullene til Ola`, await text(`holes-filled-${who.ola.id}`), '13 av 18 hull ført');
    check(`${title}: Ola har ikke levert`, said.includes(first(who.ola)) && said.includes('ikke levert'), true);
    check(`${title}: linja om slag på en telefon uten nett`, (await text('holes-left')).includes('telefon uten nett'), true);
    await page.screenshot({ path: `${out}/${n}-avslutt-ikke-levert-${n === 3 ? 'spill' : 'admin'}.png`, fullPage: true });
  }

  for (const id of Object.values(games)) await finish(id);
  await page.goto(`/liga/${league}`, { timeout: 60000 }); await page.getByTestId('liga-round').first().waitFor(); await page.waitForTimeout(1500);
  check('ligasiden viser «Teller ikke»', await page.getByText('Teller ikke').count() > 0, true);
  await page.screenshot({ path: `${out}/5-liga.png`, fullPage: true });
} finally {
  await browser.close();
  must(await db.from('games').update({ status: 'finished', ended_at: new Date().toISOString() }).in('id', Object.values(games)).neq('status', 'finished').select('id'));
  must(await db.from('leagues').update({ status: 'finished', finished_at: new Date().toISOString() }).eq('id', league).select('id').single());
  console.log('ligaen og rundene er avsluttet');
}
end();
