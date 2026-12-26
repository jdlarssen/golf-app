// The board of a fourball and of a foursomes match outside a cup, while they are played. The boards inside a cup are
// opened in cup-rundekort.mjs. Everybody has the same handicap, so the lowest gross wins the hole.
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE;
const who = await cast(); const t = await tee(); const stamp = Date.now();
const teams = [[who.kari, who.ola], [who.per, who.selma]];
const made = [];

async function round(name, kind) {
  const game = must(await db.from('games').insert({
    name: `TEST-${name}-${stamp}`, course_id: t.course_id, tee_box_id: t.id, game_mode: kind, mode_config: { kind, team_size: 2, teams_count: 2, allowance_pct: 100 },
    registration_mode: 'invite_only', registration_type: 'solo', status: 'active', created_by: who.kari.id,
  }).select('id, tournament_id').single());
  made.push(game.id); console.log('runde', game.id, kind);
  check(`${name}: runden hører ikke til en cup`, game.tournament_id, null);
  must(await db.from('game_players').insert(teams.flatMap((team, i) => team.map((u) => ({ game_id: game.id, user_id: u.id, team_number: i + 1, flight_number: 1, course_handicap: 18, accepted_at: new Date().toISOString() })))).select('user_id'));
  return game.id;
}
/** One line per hole, one number per ball. */
const strokes = async (game, owners, holes) => must(await db.from('scores').insert(holes.flatMap((balls, i) => balls.map((n, k) => ({
  game_id: game, user_id: owners[k].id, hole_number: i + 1, strokes: n, entered_by: owners[k].id, client_updated_at: new Date().toISOString(),
})))).select('id'));

const browser = await chromium.launch();
try {
  const four = await round('Fourball', 'fourball_matchplay');
  // Kari, Ola, Per, Selma. Team 1 wins hole 1 with Kari's ball and hole 3 with Ola's. Hole 2 is halved. Team 2 wins hole 4.
  await strokes(four, teams.flat(), [[4, 6, 5, 5], [5, 6, 6, 5], [6, 3, 4, 4], [5, 5, 6, 4]]);
  const two = await round('Foursomes', 'foursomes_matchplay');
  // One ball per team, kept on the player with the lowest id. Team 2 wins holes 1, 3 and 4.
  await strokes(two, teams.map((team) => [...team].sort((a, b) => (a.id < b.id ? -1 : 1))[0]), [[5, 4], [5, 5], [6, 5], [5, 4]]);

  const page = await login(browser, BASE, who.kari.email, '/profile');
  for (const [name, prefix, game, banner, rows] of [
    ['Fourball', 'fourball', four, 'Lag 1 leder 1 up', 'side1_wins tied side1_wins side2_wins unplayed'],
    ['Foursomes', 'foursomes', two, 'Lag 2 leder 3 up', 'side2_wins tied side2_wins side2_wins unplayed'],
  ]) {
    const answer = await page.goto(`/games/${game}/leaderboard`, { timeout: 60000 });
    await page.getByTestId(`${prefix}-status-banner`).waitFor({ timeout: 40000 }).catch(() => {}); await page.waitForTimeout(1500);
    check(`${name}: siden svarer`, answer.status(), 200);
    const text = (await page.getByTestId(`${prefix}-banner-live`).allInnerTexts()).join(' ').replace(/\s+/g, ' '); console.log(`  ${name}:`, text);
    check(`${name}: stillingen`, text.includes(banner) && text.includes('Etter 4 hull'), true);
    check(`${name}: hull 1 til 5`, (await page.locator(`tr[data-testid^="${prefix}-hole-"]`).evaluateAll((trs) => trs.slice(0, 5).map((tr) => tr.dataset.result))).join(' '), rows);
    check(`${name}: hull i tabellen`, await page.locator(`tr[data-testid^="${prefix}-hole-"]`).count(), 18);
    const sides = (await page.getByTestId(`${prefix}-status-banner`).allInnerTexts()).join(' ');
    check(`${name}: lagene og spillerne står der`, ['Lag 1', 'Lag 2', ...teams.flat().map((u) => u.name.split(' ')[0])].filter((s) => !sides.includes(s)).join(', ') || 'alle', 'alle');
    await page.screenshot({ path: `${out}/${prefix}.png`, fullPage: true });
  }
} finally { await browser.close(); for (const id of made) await finish(id); }
end();
