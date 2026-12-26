// The board on three phones: how often an open board fetches while strokes come in
// every fifth second, and that going back three pages shows the new numbers.
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE;
const who = await cast(); const t = await tee();
const game = must(await db.from('games').insert({
  name: `TEST-Tavle-${Date.now()}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'stableford',
  mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', status: 'active', created_by: who.per.id,
}).select('id, name').single());
console.log('runde', game.id, game.name);
const board = `/games/${game.id}/leaderboard`;
const browser = await chromium.launch();

const stroke = async (hole) => {
  must(await db.from('scores').insert({ game_id: game.id, user_id: who.kari.id, hole_number: hole, strokes: 4, entered_by: who.kari.id, client_updated_at: new Date().toISOString() }).select('id').single());
  return Date.now();
};
const holesOf = (page) => page.locator(`[data-testid="board-row"][data-user-id="${who.kari.id}"] [data-testid="board-holes"]:visible`).first().innerText({ timeout: 10000 }).catch(() => 'raden er ikke der');
const rows = async (page) => (await page.locator('[data-testid="board-row"]:visible').allInnerTexts()).map((r) => r.replace(/\s+/g, ' ').trim()).join(' | ');
/** The same board, loaded from the start in a tab of its own. */
const fresh = async (page) => {
  const tab = await page.context().newPage();
  await tab.goto(board, { timeout: 60000 }); await tab.getByTestId('board-row').first().waitFor({ timeout: 30000 }); await tab.waitForTimeout(1500);
  const text = await rows(tab); await tab.close(); return text;
};
/** Opens the board and counts what the page asks the server for from then on. */
async function open(user) {
  const page = await login(browser, BASE, user.email, board);
  await page.getByTestId('board-row').first().waitFor({ timeout: 60000 });
  const seen = { fetched: [], links: [] };
  page.on('request', (r) => {
    const h = r.headers(); const path = new URL(r.url()).pathname;
    if (h['next-router-prefetch'] || h['next-router-segment-prefetch']) seen.links.push(path);
    else if (h.rsc === '1' && path.endsWith(board)) seen.fetched.push(Date.now());
  });
  return { page, seen };
}

try {
  must(await db.from('game_players').insert([who.kari, who.ola].map((u) => ({ game_id: game.id, user_id: u.id, flight_number: 1, course_handicap: 18, accepted_at: new Date().toISOString() }))).select('user_id'));
  // Kari plays. Anne is admin and does not play. Both hear the strokes, at most one fetch each 15 seconds.
  // Per made the round and does not play. That board hears nothing, so it fetches each 20 seconds.
  const tabs = { 'Anne (admin)': await open(who.anne), 'Kari (spiller)': await open(who.kari), 'Per (arrangør)': await open(who.per) };
  const kari = tabs['Kari (spiller)'];
  await kari.page.waitForTimeout(5000); // The listeners join.
  for (const { seen } of Object.values(tabs)) { seen.fetched.length = 0; seen.links.length = 0; }

  const t0 = Date.now(); let last = 0;
  for (let hole = 1; hole <= 12; hole++) {
    last = await stroke(hole);
    if (hole < 12) await kari.page.waitForTimeout(Math.max(0, t0 + hole * 5000 - Date.now()));
  }
  await kari.page.waitForTimeout(25000);
  const until = Date.now(); // The checks below take time, and Per's board goes on fetching.
  for (const [name, { page, seen }] of Object.entries(tabs)) {
    const n = seen.fetched.filter((x) => x <= until).length;
    console.log(`  ${name}: ${n} hentinger, etter ${seen.fetched.map((x) => ((x - t0) / 1000).toFixed(1)).join(', ')} sekunder`);
    console.log(`  ${name}: ${seen.links.length} forhåndshentinger av lenker: ${JSON.stringify([...new Set(seen.links)])}`);
    // One per stroke would be 12. Each 15 seconds is 5, and one more if the listener joins again. Each 20 seconds is 4 or 5.
    const most = name.startsWith('Per') ? 5 : 6;
    check(`${name}: høyst ${most} hentinger på 12 slag`, n <= most, true);
    check(`${name}: tavla hentet av seg selv`, n > 0, true);
    check(`${name}: tavla hentet etter det siste slaget`, seen.fetched.some((x) => x >= last), true);
    check(`${name}: hull på tavla`, await holesOf(page), 12);
    check(`${name}: tavla er lik en som lastes på nytt`, (await rows(page)) === (await fresh(page)), true);
    await page.screenshot({ path: `${out}/1-${name.split(' ')[0].toLowerCase()}.png` });
  }

  // Away through three pages by the bottom menu, a stroke meanwhile, and back three times.
  const page = kari.page;
  for (const path of ['/innboks', '/profile', '/']) {
    await page.locator(`[data-testid="bottom-nav"] a[href="${path}"]:visible`).first().click();
    await page.waitForURL((u) => u.pathname === path, { timeout: 30000 }); await page.waitForTimeout(1500);
  }
  await stroke(13); kari.seen.fetched.length = 0;
  for (let i = 0; i < 3; i++) { await page.goBack(); await page.waitForTimeout(1500); }
  await page.waitForTimeout(5000);
  check('tilbake tre ganger: siden', new URL(page.url()).pathname, board);
  check('tilbake tre ganger: hull på tavla', await holesOf(page), 13);
  check('tilbake tre ganger: tavla er lik en som lastes på nytt', (await rows(page)) === (await fresh(page)), true);
  console.log(`  tilbake tre ganger: ${kari.seen.fetched.length} hentinger`);
  check('tilbake tre ganger: hentingene stopper', kari.seen.fetched.length <= 3, true);
  await page.screenshot({ path: `${out}/2-tilbake.png` });
} finally { await browser.close(); await finish(game.id); }
end();
