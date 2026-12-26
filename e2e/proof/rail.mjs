// The score rail with two players on two phones: a number that comes in while the other one taps.
import { cast, check, chromium, db, end, finish, login, must, out, tee } from './lib.mjs';
const BASE = process.env.BASE;
const who = await cast(); const t = await tee();
const game = must(await db.from('games').insert({
  name: `TEST-Tallrekka-${Date.now()}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'stableford',
  mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', status: 'active', created_by: who.kari.id,
}).select('id, name').single());
console.log('runde', game.id, game.name);
const browser = await chromium.launch();
try {
  const now = new Date().toISOString();
  must(await db.from('game_players').insert([who.kari, who.ola, who.per].map((u) => ({ game_id: game.id, user_id: u.id, flight_number: 1, course_handicap: 18, accepted_at: now }))).select('user_id'));
  const hole = (n) => `/games/${game.id}/holes/${n}`;
  const kari = await login(browser, BASE, who.kari.email, hole(1));
  const nameOf = Object.fromEntries(Object.values(who).map((u) => [u.id, u.name]));
  const active = (p) => p.locator('[data-testid="flight-row"][data-active="true"]').getAttribute('data-player-id');
  const row = (p, id) => p.locator(`[data-testid="flight-row"][data-player-id="${id}"] [data-testid="score-number"]`);
  const stored = async (n) => must(await db.from('scores').select('user_id, strokes').eq('game_id', game.id).eq('hole_number', n)).map((s) => `${nameOf[s.user_id]}=${s.strokes}`).sort().join(', ');
  const settle = (p) => p.waitForTimeout(2500);
  let mate = null;
  for (const n of [1, 2]) {
    await kari.goto(hole(n)); await kari.getByTestId('score-rail').waitFor(); await settle(kari);
    await kari.getByTestId('rail-option').nth(1).click(); await settle(kari);
    const id = await active(kari); const u = Object.values(who).find((x) => x.id === id);
    check(`hull ${n}: tallrekka går videre fra Kari med en gang`, id !== who.kari.id, true);
    mate ??= await login(browser, BASE, u.email, hole(n));
    await mate.goto(hole(n)); await mate.getByTestId('score-rail').waitFor(); await settle(mate);
    // The clock runs in Kari's page: when the mate's number shows, and when the rail moves.
    const watch = kari.evaluate(({ id, tap }) => new Promise((done) => {
      const seen = {}; const t0 = performance.now();
      const look = () => {
        const r = document.querySelector(`[data-testid="flight-row"][data-player-id="${id}"]`);
        const num = r?.querySelector('[data-testid="score-number"]')?.textContent;
        if (seen.shown === undefined && num && num !== '—') {
          seen.shown = performance.now(); seen.number = num; seen.stillOnMate = r.getAttribute('data-active');
          if (tap) setTimeout(() => { seen.headingAtTap = document.querySelector('[data-testid="score-rail-heading"]')?.textContent; document.querySelectorAll('[data-testid="rail-option"]')[tap].click(); }, 400);
        }
        const a = document.querySelector('[data-testid="flight-row"][data-active="true"]')?.getAttribute('data-player-id');
        if (seen.shown !== undefined && a !== id) { seen.movedAfterMs = Math.round(performance.now() - seen.shown); return done(seen); }
        if (performance.now() - t0 > 40000) return done({ ...seen, timeout: true });
        requestAnimationFrame(look);
      };
      look();
    }), { id, tap: n === 2 ? 3 : 0 });
    await kari.waitForTimeout(300);
    await mate.getByTestId('rail-option').nth(1).click();
    const seen = await watch;
    console.log(`hull ${n}:`, JSON.stringify(seen));
    await kari.screenshot({ path: `${out}/rail-hull${n}.png` });
    await settle(kari); await settle(kari);
    console.log(`  hull ${n}: lagret`, await stored(n));
    const strokes = async (of) => must(await db.from('scores').select('strokes').eq('game_id', game.id).eq('hole_number', n).eq('user_id', of))[0]?.strokes ?? 'ingen';
    const third = [who.kari, who.ola, who.per].find((x) => x.id !== who.kari.id && x.id !== id);
    check(`hull ${n}: tallet fra den andre telefonen vises mens tallrekka står på samme spiller`, seen.stillOnMate, 'true');
    check(`hull ${n}: Kari har sitt eget tall`, await strokes(who.kari.id), 4);
    if (n === 1) {
      check('hull 1: tallrekka står stille i omtrent ett sekund', seen.movedAfterMs >= 800 && seen.movedAfterMs <= 2500, true);
      check('hull 1: tallet fra den andre telefonen er lagret', await strokes(id), 4);
    } else {
      check('hull 2: navnet over tallene da Kari trykket', String(seen.headingAtTap).includes(u.name.split(' ')[0]), true);
      check('hull 2: trykket gikk til spilleren Kari så', await strokes(id), 6);
    }
    check(`hull ${n}: den tredje spilleren fikk ikke noe tall`, await strokes(third.id), 'ingen');
  }
  // Two quick taps on «+».
  await kari.goto(hole(3)); await kari.getByTestId('score-rail').waitFor(); await settle(kari);
  await kari.getByTestId('rail-option').nth(1).click(); await settle(kari);
  await kari.locator(`[data-testid="flight-row"][data-player-id="${who.kari.id}"]`).click(); await kari.waitForTimeout(600);
  const before = await row(kari, who.kari.id).textContent();
  await kari.evaluate(() => { const b = document.querySelector('[data-testid="rail-step-up"]'); b.click(); b.click(); });
  await settle(kari); await settle(kari);
  check('hull 3: tallet før', before, 4);
  check('hull 3: tallet etter to raske trykk på «+»', await row(kari, who.kari.id).textContent(), 6);
  check('hull 3: lagret', await stored(3), `${who.kari.name}=6`);
  await kari.screenshot({ path: `${out}/rail-hull3.png` });
} finally { await browser.close(); await finish(game.id); }
end();
