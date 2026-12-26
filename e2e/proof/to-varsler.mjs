// Two notices at once, on the smallest phone (320 × 568) with normal and double text:
// a stroke another player changed, and a Bingo that was not saved.
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE; const SMALL = { width: 320, height: 568 };
const who = await cast(); const t = await tee();
const game = must(await db.from('games').insert({
  name: `TEST-Varsler-${Date.now()}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'bingo_bango_bongo',
  mode_config: { kind: 'bingo_bango_bongo', team_size: 1 }, registration_mode: 'invite_only', registration_type: 'solo', status: 'active', created_by: who.kari.id,
}).select('id, name').single());
console.log('runde', game.id, game.name);
const browser = await chromium.launch();
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();

try {
  must(await db.from('game_players').insert([who.kari, who.ola, who.per].map((u) => ({ game_id: game.id, user_id: u.id, flight_number: 1, course_handicap: 18, accepted_at: new Date().toISOString() }))).select('user_id'));
  const hole = (n) => `/games/${game.id}/holes/${n}`; const card = `/games/${game.id}/scorecard`;
  const page = await login(browser, BASE, who.kari.email, hole(2), SMALL);
  const seen = (id) => page.locator(`[data-testid="${id}"]:visible`);
  // The failed choice lives in the memory of the tab, so the script goes on without loading the page again.
  const push = async (path) => {
    await page.evaluate((p) => window.next.router.push(p), path);
    await page.waitForURL((u) => u.pathname === path, { timeout: 30000 }); await page.waitForTimeout(2500);
  };
  await seen('bbb-entry').waitFor({ timeout: 60000 }); await page.waitForTimeout(2500);

  // Kari types a number, and the server gets another one for the same hole after that.
  const mine = async () => must(await db.from('scores').select('id, strokes').eq('game_id', game.id).eq('user_id', who.kari.id).eq('hole_number', 2).maybeSingle());
  await page.locator(`[data-testid="score-card"][data-player-id="${who.kari.id}"]:visible button`, { hasText: /^\+$/ }).click();
  let row = null;
  for (let i = 0; i < 20 && !row; i++) { await page.waitForTimeout(1000); row = await mine(); }
  check('slaget til Kari er lagret', row !== null, true);
  await page.waitForTimeout(1500);
  const now = row.strokes + 2;
  must(await db.from('scores').update({ strokes: now, entered_by: who.ola.id, client_updated_at: new Date().toISOString() }).eq('id', row.id).select('id').single());
  await seen('conflict-notice').waitFor({ timeout: 20000 }).catch(() => {});
  check('varselet om slaget kommer av seg selv', await seen('conflict-notice').count(), 1);

  // The network drops only the save of the Bingo.
  let stopped = 0;
  const drop = (route) => {
    if (route.request().method() === 'POST' && route.request().headers()['next-action']) { stopped++; return route.abort(); }
    return route.fallback();
  };
  await page.route('**/*', drop);
  const chip = seen(`bbb-chip-bingoUserId-${who.ola.id}`); const name = oneLine(await chip.innerText());
  await chip.click(); await seen('bbb-error').waitFor({ timeout: 15000 }).catch(() => {});
  await page.unroute('**/*', drop);
  check('lagringen ble stoppet', stopped > 0, true);
  check('hullet sier selv at det ikke ble lagret', await seen('bbb-error').count(), 1);
  check('ikke noe eget varsel på det samme hullet', await seen('unsaved-hole-2').count(), 0);

  const texts = { stroke: `Hull 2: du førte ${row.strokes}. Nå står det ${now}.`, choice: `Hull 2: Bingo til ${name} ble ikke lagret.` };
  const text = async (percent) => { await page.evaluate((p) => { document.documentElement.style.fontSize = `${p}%`; scrollTo(0, 0); }, percent); await page.waitForTimeout(800); };
  for (const [n, where, path] of [[1, 'scorekortet', card], [2, 'hull 3', hole(3)]]) {
    await text(100); await push(path);
    for (const percent of [100, 200]) {
      await text(percent); const at = `${where}, ${percent} % skrift`;
      const both = (await seen('conflict-notice').count()) + (await seen('unsaved-hole-2').count());
      if (!check(`${at}: antall varsler`, both, 2)) continue;
      check(`${at}: varselet om slaget`, oneLine(await seen('conflict-notice').locator('li').innerText()), texts.stroke);
      check(`${at}: varselet om valget`, oneLine(await seen('unsaved-hole-2').locator('p').innerText()), texts.choice);
      // The first notice stands in a frame that scrolls by itself, so the frame is what covers the page.
      const m = await page.evaluate(() => {
        const shown = (id) => [...document.querySelectorAll(`[data-testid="${id}"]`)].find((e) => e.getClientRects().length > 0);
        const a = shown('conflict-notice').parentElement.getBoundingClientRect(); const b = shown('unsaved-hole-2').getBoundingClientRect();
        const cut = (e) => e.scrollWidth > e.clientWidth + 1; const doc = document.documentElement;
        return { first: Math.round(a.height), second: Math.round(b.height), overlap: b.top < a.bottom - 1, share: Math.round((100 * (Math.min(b.bottom, innerHeight) - Math.max(a.top, 0))) / innerHeight), cut: cut(shown('conflict-notice')) || cut(shown('unsaved-hole-2')), wide: doc.scrollWidth > doc.clientWidth };
      });
      console.log(`  ${at}: ${m.first} + ${m.second} punkter, ${m.share} % av skjermen`);
      // Normal text: at most half the screen. Double text may take more, as long as the page scrolls past it.
      if (percent === 100) check(`${at}: til sammen høyst halve skjermen`, m.share <= 50 ? 'ja' : `nei, ${m.share} %`, 'ja');
      check(`${at}: varslene ligger oppå hverandre`, m.overlap, false);
      check(`${at}: tekst stikker ut av varselet`, m.cut, false);
      check(`${at}: siden kan dras sidelengs`, m.wide, false);
      await page.screenshot({ path: `${out}/${n}-${where.replace(' ', '')}-${percent}.png` });
      // The choice notice stands in the page and scrolls away. The stroke notice sticks to the
      // top (SyncBanner), so it still covers its own height; that may be at most half the screen.
      const past = await page.evaluate(async () => {
        const shown = (id) => [...document.querySelectorAll(`[data-testid="${id}"]`)].find((e) => e.getClientRects().length > 0);
        const stroke = shown('conflict-notice').parentElement; const choice = shown('unsaved-hole-2');
        scrollTo(0, choice.getBoundingClientRect().bottom + scrollY); await new Promise((r) => setTimeout(r, 500));
        const seen = (e) => { const r = e.getBoundingClientRect(); return Math.max(0, Math.round(Math.min(r.bottom, innerHeight) - Math.max(r.top, 0))); };
        const left = { stroke: seen(stroke), choice: seen(choice), share: Math.round((100 * seen(stroke)) / innerHeight) };
        return left;
      });
      console.log(`  ${at}, rullet ned: varselet om slaget dekker ${past.stroke} punkter, ${past.share} % av skjermen`);
      check(`${at}: siden kan rulles forbi varselet om valget`, past.choice <= 1, true);
      check(`${at}: rullet ned dekker varselet om slaget høyst halve skjermen`, past.share <= 50 ? 'ja' : `nei, ${past.share} %`, 'ja');
      await page.screenshot({ path: `${out}/${n}-${where.replace(' ', '')}-${percent}-rullet.png` });
      await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300);
    }
  }

  // Each notice goes away on its own, and the choice can be made again.
  await text(100);
  await seen('conflict-notice').getByRole('button', { name: 'OK' }).click(); await page.waitForTimeout(800);
  check('etter «OK»: varselet om slaget', await seen('conflict-notice').count(), 0);
  check('etter «OK»: varselet om valget står', await seen('unsaved-hole-2').count(), 1);
  await seen('unsaved-hole-2').getByRole('link', { name: 'Gå til hull 2' }).click();
  await page.waitForURL((u) => u.pathname === hole(2), { timeout: 30000 }); await page.waitForTimeout(2500);
  check('på hull 2: varselet er borte', await seen('unsaved-hole-2').count(), 0);
  check('på hull 2: kortet sier det fortsatt', await seen('bbb-error').count(), 1);
  await chip.click(); await page.waitForTimeout(4000);
  check('valgt på nytt: lagret', must(await db.from('bingo_bango_bongo_holes').select('bingo_user_id').eq('game_id', game.id).eq('hole_number', 2).maybeSingle())?.bingo_user_id === who.ola.id, true);
  check('valgt på nytt: feilen er borte', await seen('bbb-error').count(), 0);
  await page.screenshot({ path: `${out}/3-lagret.png` });
} finally { await browser.close(); await finish(game.id); }
end();
