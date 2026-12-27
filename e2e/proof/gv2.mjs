// The forms that must show what is stored when they are opened again: the course, a saved draft, a player, «Rett banen»,
// «Rediger spill», «Flytt runden», the cup setup and «Fordel & generer», and the teams chosen there when a player joins or
// leaves. Makes its own courses, rounds and cup. The lines with MÅLT are measurements, not points.
import { cast, check as say, chromium, db, end, finish, login, must, out, tee as anyTee } from './lib.mjs';
const who = await cast(); const browser = await chromium.launch(); const n = Date.now();
const A = `TEST-Bane-${n}`; const B = `${A}-ny`;
const course = must(await db.from('courses').insert({ name: A, created_by: who.anne.id }).select('id').single()).id;
must(await db.from('course_holes').insert(Array.from({ length: 18 }, (_, i) => ({ course_id: course, hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1 }))).select('hole_number'));
const tee = must(await db.from('tee_boxes').insert({ course_id: course, name: 'Gul', slope_mens: 113, course_rating_mens: 72, par_total_mens: 72 }).select('id').single()).id;
console.log('bane', course, 'tee', tee);
const other = await anyTee(); const undo = [];
/** Next's own navigation: the page that is left stays alive, hidden. */
const jump = async (p, path) => { await p.evaluate((to) => window.next.router.push(to), path); await p.waitForURL((u) => u.pathname === path, { timeout: 60000 }); await p.waitForTimeout(3000); };
/** The hidden pages are in the document too, so only what is shown counts. */
const field = (p, name) => p.evaluate((n) => { const all = [...document.querySelectorAll(`[name="${n}"]`)].filter((e) => e.closest('form')?.checkVisibility()); return (all.find((e) => e.type === 'radio' && e.checked) ?? all.at(-1))?.value ?? 'ikke der'; }, name);
/** The form is open, somebody else changes what is stored, and the form is opened again. `read` says what it shows. */
async function again(p, title, path, read, before, change, after, shot) {
  try {
    await jump(p, path); if (!say(`${title} åpner på`, await read(), before)) return;
    await jump(p, '/profile'); await change(); await jump(p, path);
    say(`${title}, endret av en annen og åpnet igjen`, await read(), after); await p.screenshot({ path: `${out}/${shot}.png` });
  } catch (e) { say(`${title} kjørte ferdig`, String(e?.message ?? e).split('\n')[0].slice(0, 200), 'ja'); await p.screenshot({ path: `${out}/stoppet-${shot}.png` }).catch(() => {}); }
}
const page = await login(browser, process.env.BASE, who.anne.email, '/profile');
try {
  // Next's own navigation: the page that is left stays alive, hidden. A form that was sent is not in the history (#2746).
  const push = async (path) => { await page.evaluate((p) => window.next.router.push(p), path); await page.waitForURL((u) => u.pathname === path, { timeout: 60000 }); await page.waitForTimeout(3000); };
  const name = page.locator('input[name="name"]:not([type="hidden"]):visible').first(); const form = `/admin/courses/${course}/edit`;
  await push('/admin/courses'); await push(form); await name.waitFor();
  say('banen åpner på', await name.inputValue(), A);
  await name.fill(B); await page.locator('form button[type="submit"]:visible').last().click();
  await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2000);
  await push(form); await name.waitFor();
  say('banen: nytt navn, lagre, så skjemaet igjen', await name.inputValue(), B); await page.screenshot({ path: `${out}/1-bane.png` });
  // arr-1: a saved draft, opened again after a save.
  const D = `TEST-Utkast-${n}`; const E = `${D}-ny`;
  const draft = must(await db.from('games').insert({ name: D, course_id: course, tee_box_id: tee, game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', status: 'draft', created_by: who.anne.id }).select('id').single()).id;
  console.log('utkast', draft);
  const edit = `/admin/games/${draft}/edit`; const gameName = async () => page.evaluate(() => [...document.querySelectorAll('input[name="name"]')].map((e) => e.value).filter(Boolean).at(-1));
  await page.goto(`/admin/games/${draft}`, { timeout: 60000 }); await page.waitForTimeout(2500);
  const go = async () => { await page.locator(`a[href^="${edit}"]`).first().click(); await page.waitForURL((u) => u.pathname === edit); await page.waitForTimeout(3000); };
  await go(); say('utkastet åpner på', await gameName(), D);
  await page.goBack(); await page.waitForTimeout(1500);
  must(await db.from('games').update({ name: E }).eq('id', draft).select('id').single());
  await go(); say('utkastet endret et annet sted, åpnet igjen', await gameName(), E); await page.screenshot({ path: `${out}/2-utkast.png` });

  // The player's page in the back office. The fields keep what was typed, so something is typed first and never saved.
  const player = `/admin/spillere/${who.even.id}`; const nick = page.locator('[data-testid="admin-player-form"]:visible input[name="nickname"]');
  const store = async (nickname) => must(await db.from('users').update({ nickname }).eq('id', who.even.id).select('id').single());
  const first = must(await db.from('users').select('nickname').eq('id', who.even.id).single()).nickname; undo.push(() => store(first));
  await jump(page, player); await nick.fill('Tastet'); await jump(page, '/profile'); await store('Endret'); await jump(page, player);
  say('spilleren, endret av en annen og åpnet igjen', await nick.inputValue(), 'Endret');
  await nick.fill('Lagret'); await page.locator('[data-testid="admin-player-form"]:visible button[type="submit"]').click();
  await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2000); await jump(page, '/profile'); await jump(page, player);
  say('spilleren: nytt kallenavn, lagre, så skjemaet igjen', await nick.inputValue(), 'Lagret'); await page.screenshot({ path: `${out}/3-spiller.png` });

  // Kari is no admin: her own course, draft, round and cup.
  const kari = await login(browser, process.env.BASE, who.kari.email, '/profile'); kari.on('dialog', (d) => void d.accept());
  const mine = must(await db.from('courses').insert({ name: `${A}-rett`, created_by: who.kari.id }).select('id, slug').single());
  must(await db.from('course_holes').insert(Array.from({ length: 18 }, (_, i) => ({ course_id: mine.id, hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1 }))).select('hole_number'));
  const myTee = must(await db.from('tee_boxes').insert({ course_id: mine.id, name: 'Gul', slope_mens: 113, course_rating_mens: 72, par_total_mens: 72 }).select('id').single()).id;
  const fix = `/baner/${mine.slug}/rett`; const named = kari.locator('input[name="name"]:not([type="hidden"]):visible').first();
  await again(kari, '«Rett banen»', fix, () => named.inputValue(), `${A}-rett`, async () => must(await db.from('courses').update({ name: `${A}-to` }).eq('id', mine.id).select('id').single()), `${A}-to`, '4-rett-banen');
  await named.fill(`${A}-tre`); await kari.locator('form button[type="submit"]:visible').last().click();
  await kari.waitForURL(/status=saved/, { timeout: 60000 }); await kari.waitForTimeout(2000); await jump(kari, '/profile'); await jump(kari, fix);
  say('«Rett banen»: nytt navn, lagre, så skjemaet igjen', await named.inputValue(), `${A}-tre`);

  const round = { game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', created_by: who.kari.id, course_id: mine.id, tee_box_id: myTee };
  const hers = must(await db.from('games').insert({ ...round, name: `${D}-kari`, status: 'draft' }).select('id').single()).id; console.log('utkast', hers);
  await again(kari, '«Rediger spill» fra runden', `/games/${hers}/rediger`, () => field(kari, 'course_id'), mine.id,
    async () => must(await db.from('games').update({ course_id: other.course_id, tee_box_id: other.id }).eq('id', hers).select('id').single()), other.course_id, '5-rediger');

  const day = new Date(n + 7 * 86400000).toISOString().slice(0, 10); const at = (utc) => `${day}T${utc}:00:00.000Z`;
  const clock = (utc) => new Intl.DateTimeFormat('nb-NO', { timeZone: 'Europe/Oslo', hour: '2-digit', minute: '2-digit' }).format(new Date(at(utc))).replace('.', ':');
  const moved = must(await db.from('games').insert({ ...round, name: `TEST-Flytt-${n}`, status: 'scheduled', scheduled_tee_off_at: at('08') }).select('id').single()).id; console.log('runde', moved); undo.push(() => finish(moved));
  await again(kari, '«Flytt runden»', `/games/${moved}/flytt`, () => field(kari, 'time'), clock('08'),
    async () => must(await db.from('games').update({ scheduled_tee_off_at: at('10') }).eq('id', moved).select('id').single()), clock('10'), '6-flytt');

  const cup = must(await db.from('tournaments').insert({ name: `TEST-Skjemacup-${n}`, team_1_name: 'Furu', team_2_name: 'Gran', points_to_win: 2.5, status: 'draft', created_by: who.kari.id }).select('id').single()).id; console.log('cup', cup); undo.push(async () => must(await db.from('tournaments').update({ status: 'finished' }).eq('id', cup).select('id').single()));
  must(await db.from('tournament_plans').insert({ tournament_id: cup, preset_id: 'splittet-cup-dag', strategy: 'handicap', course_id: other.course_id, tee_box_id: other.id }).select('id').single());
  must(await db.from('tournament_participants').insert([['kari', 1], ['ola', 1], ['per', 2], ['selma', 2]].map(([k, team_number]) => ({ tournament_id: cup, user_id: who[k].id, team_number }))).select('user_id'));
  await again(kari, 'cupoppsettet', `/admin/cup/${cup}/oppsett`, () => field(kari, 'strategy'), 'handicap',
    async () => must(await db.from('tournament_plans').update({ strategy: 'random', updated_at: new Date().toISOString() }).eq('tournament_id', cup).select('id').single()), 'random', '7-cupoppsett');
  const team = () => kari.evaluate((id) => [...document.querySelectorAll(`[data-testid^="cup-wizard-assign-${id}-"]`)].find((e) => e.checkVisibility() && e.classList.contains('bg-primary'))?.dataset.testid.split('-').at(-1) ?? 'ikke der', who.selma.id);
  await again(kari, '«Fordel & generer», laget til Selma', `/admin/cup/${cup}/generer`, team, 'team2',
    async () => must(await db.from('tournament_participants').update({ team_number: 1 }).eq('tournament_id', cup).eq('user_id', who.selma.id).select('user_id').single()), 'team1', '8-generer');

  // What Kari chooses in the wizard stands when a player joins and leaves: all four on the other team than the saved one,
  // and one singles match fewer than the teams could play. A split day has no numbers to turn down, so the format is «Singler».
  must(await db.from('tournament_plans').update({ preset_id: 'singler', updated_at: new Date().toISOString() }).eq('tournament_id', cup).select('id').single());
  must(await db.from('tournament_participants').update({ team_number: 2 }).eq('tournament_id', cup).eq('user_id', who.selma.id).select('user_id').single());
  await kari.goto('/profile', { timeout: 60000 }); await kari.waitForTimeout(2000);
  const generer = `/admin/cup/${cup}/generer`; const people = `/admin/cup/${cup}/spillere`; const four = { kari: 'team2', ola: 'team2', per: 'team1', selma: 'team1' };
  const shown = (id) => kari.locator(`[data-testid="${id}"]:visible`);
  const teams = (keys) => kari.evaluate((ids) => ids.map(([k, id]) => `${k} ${[...document.querySelectorAll(`[data-testid^="cup-wizard-assign-${id}-"]`)].find((e) => e.checkVisibility() && e.classList.contains('bg-primary'))?.dataset.testid.split('-').at(-1) ?? 'ikke der'}`).join(', '), keys.map((k) => [k, who[k].id]));
  const want = Object.entries(four).map((pair) => pair.join(' ')).join(', ');
  const matches = async () => (await shown('cup-session-count-0').innerText()).trim(); await jump(kari, generer);
  for (const [k, side] of Object.entries(four)) await shown(`cup-wizard-assign-${who[k].id}-${side}`).click();
  say('«Fordel & generer»: Kari deler lagene selv', await teams(Object.keys(four)), want); say('to singler er det meste lagene kan spille', await matches(), '2 av 2');
  await shown('cup-session-minus-0').click(); say('Kari setter tallet ned', await matches(), '1 av 2');
  await jump(kari, people); await shown(`cup-participants-add-${who.aksel.id}`).click();
  await shown(`cup-participants-remove-${who.aksel.id}`).waitFor({ timeout: 40000 }); await kari.waitForTimeout(2000);
  // A save may leave its own page in the history, so it can take more than one step.
  for (let step = 0; step < 3 && new URL(kari.url()).pathname !== generer; step++) { await kari.goBack(); await kari.waitForTimeout(2500); }
  say('nettleserens tilbake går til «Fordel & generer»', new URL(kari.url()).pathname, generer);
  say('Aksel er lagt til: de andre står på lagene hun valgte, Aksel uten lag', await teams([...Object.keys(four), 'aksel']), `${want}, aksel unassigned`); say('Aksel er lagt til: tallet hennes står', await matches(), '1 av 2'); await kari.screenshot({ path: `${out}/9-lagt-til.png`, fullPage: true });
  await jump(kari, people); await shown(`cup-participants-remove-${who.aksel.id}`).click(); await shown('cup-remove-confirm').click();
  await shown(`cup-participants-add-${who.aksel.id}`).waitFor({ timeout: 40000 }); await kari.waitForTimeout(2000); await jump(kari, generer);
  say('Aksel er tatt ut igjen: de andre står på lagene hun valgte', await teams([...Object.keys(four), 'aksel']), `${want}, aksel ikke der`); say('Aksel er tatt ut igjen: tallet hennes står', await matches(), '1 av 2'); await kari.screenshot({ path: `${out}/10-tatt-ut.png`, fullPage: true });

  // Not points: what the two forms show after a refusal. The real actions answer with a redirect, so the page is drawn again.
  const measure = async (title, run) => console.log(`MÅLT ${title}: ${await run().catch((e) => `kom ikke i mål, ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`)}`);
  await measure('«Rediger spill» etter et avslag', async () => {
    const g = must(await db.from('games').insert({ ...round, name: `TEST-Avslag-${n}`, status: 'scheduled', scheduled_tee_off_at: at('08') }).select('id').single()).id; console.log('runde', g); undo.push(() => finish(g));
    must(await db.from('game_players').insert(['kari', 'ola'].map((k) => ({ game_id: g, user_id: who[k].id, flight_number: 1, course_handicap: 18, accepted_at: new Date().toISOString() }))).select('user_id'));
    await kari.goto(`/games/${g}/rediger?del=innstillinger`, { timeout: 60000 }); await shown('save-changes').waitFor({ timeout: 40000 }); await kari.waitForTimeout(2000);
    const approval = () => kari.evaluate(() => [...document.querySelectorAll('input[name="require_peer_approval"]')].filter((e) => e.closest('form')?.checkVisibility()).at(-1)?.checked);
    const stored = await approval(); await kari.evaluate(() => [...document.querySelectorAll('input[name="require_peer_approval"]')].filter((e) => e.closest('form')?.checkVisibility()).at(-1).click()); await kari.waitForTimeout(800); const chosen = await approval();
    // Another format than the stored one is refused by the server; the round itself is not changed.
    await kari.evaluate(() => { [...document.querySelectorAll('input[name="game_mode"]')].filter((e) => e.closest('form')?.checkVisibility()).at(-1).value = 'solo_strokeplay'; });
    await shown('save-changes').click(); await kari.waitForURL(/error=/, { timeout: 40000 }); await kari.waitForTimeout(3000); await kari.screenshot({ path: `${out}/11-avslag-rediger.png`, fullPage: true });
    return `lagret ${stored}, valgt ${chosen}, etter avslaget ${await approval()} (${new URL(kari.url()).search})`;
  });
  await measure('spillersiden etter et avslag', async () => {
    await page.goto(player, { timeout: 60000 }); await nick.waitFor(); await page.waitForTimeout(2000); const stored = await nick.inputValue();
    // «a@b» is an address to the browser, not to the server.
    await nick.fill('Skrevet nå'); await page.locator('[data-testid="admin-player-form"]:visible input[name="email"]').fill('a@b'); await page.locator('[data-testid="admin-player-form"]:visible button[type="submit"]').click();
    await page.waitForURL(/error=/, { timeout: 40000 }); await page.waitForTimeout(3000); await page.screenshot({ path: `${out}/12-avslag-spiller.png`, fullPage: true });
    return `lagret ${stored}, skrevet Skrevet nå, etter avslaget ${await nick.inputValue()} (${new URL(page.url()).search})`;
  });
} catch (e) {
  say('skriptet kom i mål', String(e?.message ?? e).split('\n')[0].slice(0, 300), 'ja');
} finally {
  for (const back of undo) await back().catch((e) => console.log('  ikke satt tilbake:', String(e.message).slice(0, 200)));
  await browser.close();
}
end();
