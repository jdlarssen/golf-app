// The top of the result page on the web in three formats: stableford, matchplay and
// Texas scramble. The right words, a back arrow that works, and a top that stands
// still while the page opens.
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE;
const who = await cast(); const t = await tee();
const first = (u) => u.name.trim().split(/\s+/)[0];

const made = [];
/** `sides` is [player, seat or team, strokes on each hole]. */
async function round(name, game_mode, config, sides) {
  const game = must(await db.from('games').insert({
    name: `TEST-${name}-${Date.now()}`, course_id: t.course_id, tee_box_id: t.id, game_mode, mode_config: { kind: game_mode, ...config },
    registration_mode: 'invite_only', registration_type: 'solo', status: 'active', started_at: new Date().toISOString(), created_by: who.anne.id,
  }).select('id, name').single());
  console.log('runde', game.id, game.name); made.push(game.id);
  const at = new Date().toISOString();
  must(await db.from('game_players').insert(sides.map(([u, team]) => ({ game_id: game.id, user_id: u.id, ...(team ? { team_number: team } : {}), flight_number: 1, course_handicap: 18, accepted_at: at }))).select('user_id'));
  must(await db.from('scores').insert(sides.flatMap(([u, , strokes]) => Array.from({ length: 18 }, (_, i) => ({ game_id: game.id, user_id: u.id, hole_number: i + 1, strokes, entered_by: u.id, client_updated_at: at })))).select('id'));
  await finish(game.id);
  return game;
}

const browser = await chromium.launch();
try {
  const { kari, ola, per, selma } = who;
  const podium = (page) => page.locator('[data-testid="podium-rank-1"]:visible').first();
  const FORMATS = [
    { name: 'Stableford', game: await round('Stableford', 'stableford', { team_size: 1, points_table: 'standard' }, [[kari, null, 4], [ola, null, 5], [per, null, 6]]),
      heading: 'Vinneren er kåret', winner: podium },
    { name: 'Matchplay', game: await round('Matchplay', 'singles_matchplay', { team_size: 1, teams_count: 2 }, [[kari, 1, 4], [ola, 2, 5]]),
      heading: 'Matchplay', winner: (page) => page.locator('[data-testid="matchplay-banner-decided"]:visible').first(), says: /vant 10&8/ },
    { name: 'Texas scramble', game: await round('Texas', 'texas_scramble', { team_size: 2, teams_count: 2, team_handicap_pct: 10 }, [[kari, 1, 4], [ola, 1, 4], [per, 2, 5], [selma, 2, 5]]),
      heading: 'Vinnerlaget er kåret', winner: podium },
  ];
  const page = await login(browser, BASE, kari.email, '/profile');
  // Notes every place the back arrow has had, from the first picture on.
  await page.addInitScript(() => {
    window.__places = [];
    const look = () => {
      const arrow = [...document.querySelectorAll('a[aria-label="Tilbake"]')].find((e) => e.getClientRects().length > 0);
      if (arrow) { const { left, top } = arrow.getBoundingClientRect(); const p = `${Math.round(left)},${Math.round(top)}`; if (window.__places.at(-1) !== p) window.__places.push(p); }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });

  for (const [i, { name, game, heading, winner, says }] of FORMATS.entries()) {
    const board = `/games/${game.id}/leaderboard`; const arrow = page.locator('a[aria-label="Tilbake"]:visible');
    await page.goto(board, { timeout: 60000 }); await winner(page).waitFor({ timeout: 45000 }).catch(() => {}); await page.waitForTimeout(4000);
    check(`${name}: overskrift`, (await page.locator('h1:visible').allInnerTexts()).join(' | '), heading);
    check(`${name}: navnet på runden står øverst`, (await page.locator('header:visible').first().innerText()).toLowerCase().includes(game.name.toLowerCase()), true);
    const won = (await winner(page).innerText().catch(() => 'ikke på siden')).replace(/\s+/g, ' ');
    console.log(`  ${name}: ${won}`);
    check(`${name}: Kari vant`, won.includes(first(kari)) && (!says || says.test(won)), true);
    check(`${name}: antall piler tilbake`, await arrow.count(), 1);
    const places = await page.evaluate(() => window.__places);
    console.log(`  ${name}: pila har stått på ${places.join(' og ')}`);
    check(`${name}: toppen står stille mens siden åpner`, places.length, 1);
    const size = await arrow.first().boundingBox();
    check(`${name}: pila er stor nok å treffe (44 punkter)`, size !== null && size.width >= 44 && size.height >= 44, true);
    check(`${name}: siden kan dras sidelengs`, await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
    const share = page.getByRole('button', { name: 'Del resultat' }); await share.first().waitFor({ timeout: 30000 }).catch(() => {});
    check(`${name}: «Del resultat» står én gang`, await share.count(), 1);
    await page.screenshot({ path: `${out}/${i + 1}-${name.toLowerCase().replace(' ', '-')}.png` });
    await arrow.first().click(); await page.waitForURL((u) => u.pathname !== board, { timeout: 20000 }).catch(() => {});
    check(`${name}: pila går til runden`, new URL(page.url()).pathname, `/games/${game.id}`);
  }
} finally {
  await browser.close();
  for (const id of made) await finish(id);
}
end();
