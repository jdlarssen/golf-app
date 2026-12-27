// A minicup on the web, seen by Kari: the hole page in the semifinal and the final,
// her scorecard, the board, and the finished result.
// The format is not on sale yet, so the rounds go straight into the database.
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE;
const who = await cast(); const t = await tee();
// Seats 1–4: Kari meets Ola and Per meets Selma in the semifinals.
const seats = [who.kari, who.ola, who.per, who.selma];
const words = (u) => u.name.trim().split(/\s+/);
/** The first name, or the full name when two of the four share it. */
const short = (u) => (seats.some((o) => o !== u && words(o)[0].toLowerCase() === words(u)[0].toLowerCase()) ? u.name.trim() : words(u)[0]);
const [KARI, OLA, PER, SELMA] = seats.map(short);
const CONFIG = {
  kind: 'mini_cup', team_size: 1, teams_count: 4, tie: 'last_hole_won', match_strokes: 'difference', par_strokes: 'difference',
  matches: [
    { id: 'sf1', from: 1, to: 9, sides: [{ seat: 1 }, { seat: 2 }] },
    { id: 'sf2', from: 1, to: 9, sides: [{ seat: 3 }, { seat: 4 }] },
    { id: 'final', from: 10, to: 18, sides: [{ winner_of: 'sf1' }, { winner_of: 'sf2' }] },
    { id: 'bronze', from: 10, to: 18, sides: [{ loser_of: 'sf1' }, { loser_of: 'sf2' }] },
  ],
};
// Same handicap for all four, so no match gives a stroke. Kari and Per win every hole
// to 9. Then Kari beats Per on hole 10 only, and Selma beats Ola on every hole.
const strokesOf = (seat, hole) => (hole <= 9 ? [4, 5, 4, 5] : hole === 10 ? [4, 5, 5, 4] : [4, 5, 4, 4])[seat];

const made = [];
async function round(name) {
  const game = must(await db.from('games').insert({
    name: `TEST-Minicup-${name}-${Date.now()}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'mini_cup', mode_config: CONFIG,
    registration_mode: 'invite_only', registration_type: 'solo', status: 'scheduled', created_by: who.anne.id,
  }).select('id, name').single());
  console.log('runde', game.id, game.name);
  must(await db.from('game_players').insert(seats.map((u, i) => ({ game_id: game.id, user_id: u.id, team_number: i + 1, flight_number: 1, tee_gender: 'mens', course_handicap: 10, accepted_at: new Date().toISOString() }))).select('user_id'));
  // The database starts a minicup only when the four seats are taken.
  must(await db.from('games').update({ status: 'active', started_at: new Date().toISOString() }).eq('id', game.id).select('id').single());
  made.push(game.id);
  return game.id;
}
const play = async (id, from, to) => must(await db.from('scores').insert(seats.flatMap((u, seat) => Array.from({ length: to - from + 1 }, (_, i) => ({
  game_id: id, user_id: u.id, hole_number: from + i, strokes: strokesOf(seat, from + i), entered_by: u.id, client_updated_at: new Date().toISOString(),
})))).select('id'));

const browser = await chromium.launch();
try {
  const on = await round('spilles'); await play(on, 1, 4);
  const page = await login(browser, BASE, who.kari.email, `/games/${on}/holes/4`);
  const seen = (id) => page.locator(`[data-testid="${id}"]:visible`);
  const text = async (at) => (await at.count() ? (await at.first().innerText()).replace(/\s+/g, ' ').trim() : 'ikke på siden');
  const go = async (path, wait) => { await page.goto(path, { timeout: 60000 }); await page.locator(wait).first().waitFor({ timeout: 45000 }).catch(() => {}); await page.waitForTimeout(2000); };
  const shot = async (name) => {
    check(`${name}: siden kan dras sidelengs`, await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
    await page.screenshot({ path: `${out}/${name.replaceAll(' ', '-')}.png`, fullPage: true });
  };
  /** The line under the hole number, and the line under each player's name. */
  const holePage = async (n, line, side, under) => {
    await go(`/games/${on}/holes/${n}`, '[data-testid="mini-cup-line"]');
    check(`hull ${n}: linja`, (await seen('mini-cup-line').locator('p').allInnerTexts()).slice(0, 2).join(' / '), line);
    check(`hull ${n}: til høyre`, await text(seen('mini-cup-line-side')), side);
    for (const [u, want] of under) check(`hull ${n}: under ${short(u)}`, await text(page.locator(`[data-testid="flight-row"][data-player-id="${u.id}"] [data-testid="flight-row-match"]:visible`)), want);
    await shot(`hull ${n}`);
  };

  await holePage(4, `Semifinale mot ${OLA} / Du leder med 4 hull etter hull 4`, 'Hull 10: finaler', [[who.ola, 'Møter deg'], [who.per, `Møter ${SELMA}`]]);
  await holePage(10, `Finalene venter / Semifinalen din mangler slag på hull 5.`, 'ikke på siden', []);

  await play(on, 5, 13);
  await holePage(14, `Finale mot ${PER} / Du leder med 1 hull etter hull 13`, `Bronse: ${OLA} mot ${SELMA}`, [[who.per, 'Møter deg'], [who.ola, `Bronsefinale mot ${SELMA}`]]);

  await go(`/games/${on}/scorecard`, '[data-testid="scorecard-tee"]');
  const foot = await text(page.locator('tfoot:visible'));
  check('scorekortet: spilte hull', foot.match(/Spilte hull: (\d+\/\d+)/)?.[1], '13/18');
  check('scorekortet: brutto', foot.match(/Brutto: (\d+)/)?.[1], 13 * 4);
  // The strokes belong to each match, so the card has no net score.
  check('scorekortet: ingen netto', await seen('scorecard-a-total-netto').count(), 0);
  await shot('scorekortet');

  const boardLine = (id) => page.locator(`[data-testid="mini-cup-match-${id}"]:visible > [aria-hidden]`);
  const match = async (id) => (await boardLine(id).allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim()).join(' / ');
  const order = () => page.locator('[data-testid^="mini-cup-section-"]:visible').evaluateAll((all) => all.map((e) => e.dataset.testid.replace('mini-cup-section-', '')).join(', '));
  await go(`/games/${on}/leaderboard`, '[data-testid="mini-cup-after"]');
  check('stillingen: overskrift', await text(page.locator('h1:visible')), 'Stillingen');
  check('stillingen: etter', await text(seen('mini-cup-after')), 'Etter hull 13');
  check('stillingen: rekkefølge', await order(), 'final, bronze, semifinals');
  check('stillingen: finalen', await match('final'), `${KARI} mot ${PER} 1 opp / ${KARI} leder etter hull 13`);
  check('stillingen: bronsefinalen', await match('bronze'), `${OLA} mot ${SELMA} 4 opp / ${SELMA} leder etter hull 13`);
  check('stillingen: første semifinale', await match('sf1'), `${KARI} mot ${OLA} 5&4`);
  check('stillingen: andre semifinale', await match('sf2'), `${PER} mot ${SELMA} 5&4`);
  await shot('stillingen');

  // A round of its own: the site keeps what it has read about a round for some minutes.
  const done = await round('ferdig'); await play(done, 1, 18); await finish(done);
  await go(`/games/${done}/leaderboard`, '[data-testid="mini-cup-hero"]');
  check('resultatet: overskrift', await text(page.locator('h1:visible')), `${KARI} vant sluttspillet`);
  check('resultatet: finalen', await text(seen('mini-cup-final-line')), `Finalen: 1 opp mot ${PER}`);
  for (const [place, u] of [[1, who.kari], [2, who.per], [3, who.selma], [4, who.ola]]) check(`resultatet: plassen til ${short(u)}`, await text(page.locator(`[data-testid="mini-cup-place-${u.id}"]:visible td`)), place);
  check('resultatet: bare én er merket som vinner', await page.locator('[data-testid^="mini-cup-place-"][data-winner="true"]:visible').count(), 1);
  check('resultatet: rekkefølge', await order(), 'finals, semifinals');
  check('resultatet: bronsefinalen', await match('bronze'), `${OLA} mot ${SELMA} 5&4 / Bronsefinale`);
  const share = page.getByRole('button', { name: 'Del resultat' }); await share.first().waitFor({ timeout: 30000 }).catch(() => {});
  check('resultatet: «Del resultat» står én gang', await share.count(), 1);
  await shot('resultatet');
} finally {
  await browser.close();
  for (const id of made) await finish(id);
}
end();
