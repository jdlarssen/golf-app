// The season table in a league (#3042): only the rounds scroll. Makes four leagues with players of its own:
// twelve rounds with «Beste 10», «Average» and «Totalt», and one with three rounds. Nothing is deleted.
import { randomUUID } from 'node:crypto';
import { check, chromium, db, end, isLocal, login, must, out, tee } from './lib.mjs';
if (!isLocal) throw new Error('This proof makes players, so it runs on a local database only.');
const BASE = process.env.BASE;
const day = 86400000; const now = Date.now(); const iso = (days) => new Date(now + days * day).toISOString(); const t = await tee();

const who = {};
for (const name of ['Anna', 'Bo', 'Cato', 'Dina']) {
  const email = `torny+sesongtabell-${name.toLowerCase()}@example.test`;
  const id = must(await db.from('users').select('id').ilike('email', email))[0]?.id ?? must(await db.auth.admin.createUser({ email, email_confirm: true })).user.id;
  must(await db.from('users').update({ name, hcp_index: 18, handicap_updated_at: iso(0), profile_completed_at: iso(0), gender: 'mens' }).eq('id', id).select('id').single());
  who[name] = { id, email };
}
const holes = must(await db.from('course_holes').select('hole_number').eq('course_id', t.course_id)).map((h) => h.hole_number);

/** Anna and Bo have played every round, Dina is in the first one only, Cato has not played. Bo has not confirmed. The last round is open. */
async function makeLeague(title, rounds, model) {
  const league = must(await db.from('leagues').insert({
    name: `TEST-Sesongtabell-${title}`, season_start: iso(-7 * rounds).slice(0, 10), season_end: iso(30).slice(0, 10), format: 'stroke', scoring: 'net', missed_round_policy: 'must_play_all',
    course_scope: 'single_course_single_tee', course_id: t.course_id, tee_box_id: t.id, status: 'active', created_by: who.Anna.id, spectate_token: randomUUID(), ...model,
  }).select('id, spectate_token').single());
  must(await db.from('league_players').insert(Object.entries(who).map(([name, u]) => ({ league_id: league.id, user_id: u.id, accepted_at: name === 'Bo' ? null : iso(0) }))).select('user_id'));
  for (let n = 1; n <= rounds; n++) {
    const opens = -7 * (rounds - n) - 2;
    const round = must(await db.from('league_rounds').insert({
      league_id: league.id, sequence: n, label: `Runde ${n}`, course_id: t.course_id, tee_box_id: t.id, opens_at: iso(opens), closes_at: iso(opens + 6), original_closes_at: iso(opens + 6),
    }).select('id').single()).id;
    const game = must(await db.from('games').insert({
      name: `TEST-Sesongtabell-${title}-${n}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay' }, registration_mode: 'invite_only',
      registration_type: 'solo', status: 'finished', started_at: iso(opens), ended_at: iso(opens + 0.2), created_by: who.Anna.id, league_round_id: round,
    }).select('id').single()).id;
    const cards = [[who.Anna, 5], [who.Bo, 5], ...(n === 1 ? [[who.Dina, 6]] : [])]; const at = iso(opens + 0.2);
    must(await db.from('game_players').insert(cards.map(([u]) => ({ game_id: game, user_id: u.id, flight_number: 1, course_handicap: 18, accepted_at: at, submitted_at: at, approved_at: at }))).select('user_id'));
    // Bo takes a few strokes more, a new number in each round.
    must(await db.from('scores').insert(cards.flatMap(([u, s]) => holes.map((h) => ({ game_id: game, user_id: u.id, hole_number: h, strokes: s + (u === who.Bo && h <= n % 6 + 1 ? 1 : 0), entered_by: u.id, client_updated_at: at })))).select('id'));
  }
  console.log('liga', title, league.id);
  return league;
}
const best = await makeLeague('tolv', 12, { standings_model: 'best_n', best_n_count: 10 });
const average = await makeLeague('snitt', 12, { standings_model: 'average' });
const total = await makeLeague('totalt', 12, { standings_model: 'total' });
const three = await makeLeague('tre', 3, { standings_model: 'best_n', best_n_count: 10 });

const browser = await chromium.launch();
/** The left edge of everything that must stand still, and what scrolls. */
const measure = (page) => page.evaluate(() => {
  const table = document.querySelector('[data-testid="liga-standings"]'); const box = table.parentElement; const x = (e) => Math.round(e.getBoundingClientRect().left * 10) / 10;
  const rows = [...table.querySelectorAll('tr')]; const lines = rows.filter((r) => r.children.length > 1);
  const head = [...lines[0].children];
  /** Is the text of the heading inside its cell? */
  const fits = (cell) => { const range = document.createRange(); range.selectNodeContents(cell); const text = range.getBoundingClientRect(); const c = cell.getBoundingClientRect(); return text.left >= c.left - 0.5 && text.right <= c.right + 0.5; };
  const locked = lines.flatMap((r) => [...r.children].slice(0, 3));
  return {
    left: rows.map((r) => (r.children.length > 1 ? [...r.children].slice(0, 3).map(x) : [x(r.querySelector('span') ?? r.children[0])]).join('/')).join(' '),
    groups: rows.filter((r) => r.children.length === 1).map((r) => r.innerText.trim()).join(', '), scrolled: box.scrollLeft, scrolls: box.scrollWidth > box.clientWidth + 1,
    heads: head.map((h) => h.innerText.trim()).join(' '), headsFit: head.slice(0, 3).every(fits),
    lastRound: head.at(-1).getBoundingClientRect().right <= box.getBoundingClientRect().right + 1,
    onTop: locked.every((c) => { const r = c.getBoundingClientRect(); return [0.15, 0.5, 0.95].every((f) => { const e = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2); return e && c.contains(e); }); }),
    wide: document.documentElement.scrollWidth > innerWidth,
  };
});
const drag = async (page, to) => { await page.evaluate((left) => { document.querySelector('[data-testid="liga-standings"]').parentElement.scrollLeft = left; }, to); await page.waitForTimeout(400); };
/** The locked part of the table, as a picture. */
const lockedPicture = async (page) => {
  const clip = await page.evaluate(() => { const table = document.querySelector('[data-testid="liga-standings"]'); const b = table.parentElement.getBoundingClientRect(); return { x: Math.ceil(b.left), y: Math.floor(b.top), width: 197, height: Math.ceil(b.height) }; });
  return page.screenshot({ clip });
};
const open = async (page, path) => {
  await page.goto(path, { timeout: 60000 }); await page.getByTestId('liga-standings').waitFor({ timeout: 60000 });
  await page.getByTestId('liga-standings').scrollIntoViewIfNeeded(); await page.evaluate(() => { const r = document.querySelector('[data-testid="liga-standings"]').getBoundingClientRect(); scrollBy(0, r.top - 120); }); await page.waitForTimeout(1200);
};
/** Everything the owner sees when the table is dragged all the way. */
async function dragged(page, what, picture) {
  const before = await measure(page); const still = await lockedPicture(page);
  await page.screenshot({ path: `${out}/${picture}-0-ikke-dratt.png` });
  await drag(page, 9999);
  const after = await measure(page);
  await page.screenshot({ path: `${out}/${picture}-1-dratt.png` });
  console.log(`  ${what}: ${before.heads} | ${before.groups} | dratt ${after.scrolled}`);
  check(`${what}: tabellen er dratt`, after.scrolled > 100, true);
  check(`${what}: den siste runden er framme`, after.lastRound, true);
  check(`${what}: samme venstrekant på plass, navn, sum og overskrifter`, after.left, before.left);
  check(`${what}: rundene ligger bak de låste cellene`, after.onTop, true);
  check(`${what}: den låste delen ser helt lik ut`, still.equals(await lockedPicture(page)), true);
  check(`${what}: overskriftene får plass`, after.headsFit, true);
  check(`${what}: siden er ikke bredere enn skjermen`, after.wide, false);
}

try {
  const page = await login(browser, BASE, who.Bo.email, '/profile');
  for (const [scheme, title] of [['light', 'lys'], ['dark', 'mørk']]) {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, `/liga/${best.id}`);
    await dragged(page, `ligasiden ${title}`, `1-ligasiden-${scheme}`);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page, `/liga/${best.id}`);
  const first = await measure(page);
  check('ligasiden: «Beste 10» og gruppeoverskriften står der', `${first.heads.includes('Beste 10')} ${first.groups}`, 'true Ikke rangert ennå');
  await drag(page, 9999);
  // A link that takes the focus must not end up behind the locked columns.
  // WebKit moves the box a little after the focus, so it is measured both at once and after a moment.
  const place = () => page.evaluate(() => { const link = document.querySelector('[data-testid="liga-standings-card-link"]'); return { link: Math.round(link.getBoundingClientRect().left), sum: Math.round(link.closest('tr').children[2].getBoundingClientRect().right), scrolled: Math.round(link.closest('table').parentElement.scrollLeft), focused: document.activeElement === link }; });
  await page.evaluate(() => document.querySelector('[data-testid="liga-standings-card-link"]').focus());
  const atOnce = await place(); await page.waitForTimeout(800); const later = await place();
  console.log('  fokus:', JSON.stringify({ atOnce, later }));
  const clear = later.focused && later.link >= later.sum - 1;
  check('ligasiden: en lenke med fokus havner ikke bak de låste kolonnene', clear, true);
  await drag(page, 9999);
  await page.getByTestId('liga-standings-row').nth(1).getByTestId('liga-standings-card-link').last().click();
  await page.waitForURL((u) => u.pathname.includes('/kort/'), { timeout: 30000 });
  check('ligasiden: et trykk på det siste tallet når tabellen er dratt, åpner et kort', new URL(page.url()).pathname.startsWith(`/liga/${best.id}/kort/`), true);

  await open(page, `/en/liga/${average.id}`);
  check('engelsk: overskriften er «Average»', (await measure(page)).heads.includes('Average'), true);
  await dragged(page, 'ligasiden på engelsk', '2-engelsk');

  await open(page, `/liga/${three.id}`);
  const small = await measure(page);
  check('tre runder: tabellen ruller ikke, og overskriftene får plass', `${small.scrolls} ${small.headsFit}`, 'false true');
  check('tre runder: ingen celle er låst', await page.getByTestId('liga-standings').locator('.sticky').count(), 0);
  await page.screenshot({ path: `${out}/3-tre-runder.png` });

  // Those who see the embed are not signed in, and have not chosen a language here.
  const visitor = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, baseURL: BASE, locale: 'nb-NO' })).newPage();
  await open(visitor, `/embed/liga/${total.spectate_token}`);
  check('innbyggingen: begge gruppeoverskriftene står der', (await measure(visitor)).groups, 'Ikke rangert, Ikke rangert ennå');
  await dragged(visitor, 'innbyggingen', '4-innbyggingen');
} finally { await browser.close(); }
end();
