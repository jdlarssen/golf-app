// A refused save keeps what was typed («Rediger spill» and a player's page), and the lists show who is there now: the players
// of a draft and of a planned round, the cup's players, the team picker, and a course whose proposal was approved.
// ONLY=1,4 runs some of them. Makes its own courses, rounds and cup, sets them to finished, and deletes nothing.
import { cast, check as say, chromium, db, end, finish, login, must, note, out, tee as anyTee } from './lib.mjs';
const BASE = process.env.BASE; const only = process.env.ONLY?.split(',').map(Number);
const who = await cast(); const t = await anyTee(); const n = Date.now(); const undo = [];
const browser = await chromium.launch();
async function walk(nr, title, run) {
  if (only && !only.includes(nr)) return;
  console.log(`\n${nr}. ${title}`);
  try { await run(); } catch (e) {
    say(`${nr} kjørte ferdig`, `stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 250)}`, 'ja');
    for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) await page.screenshot({ path: `${out}/stoppet-${nr}-${i + 1}.png`, timeout: 5000 }).catch(() => {});
  }
  for (const ctx of browser.contexts()) await ctx.close();
}
/** Next's own navigation: the page that is left stays alive, hidden. */
const go = async (p, path) => { await p.evaluate((to) => window.next.router.push(to), path); const want = new URL(path, BASE).pathname; await p.waitForURL((u) => u.pathname === want, { timeout: 60000 }); await p.waitForTimeout(3000); };
const seen = (p, id) => p.locator(`[data-testid="${id}"]:visible`);
const shot = (p, name) => p.screenshot({ path: `${out}/${name}.png`, fullPage: true });
/** The hidden pages are in the document too, so only the form that is shown counts. */
const inForm = (p, name, act) => p.evaluate(([nm, a]) => { const e = [...document.querySelectorAll(`[name="${nm}"]`)].filter((x) => x.closest('form')?.checkVisibility()).at(-1); if (!e) return 'ikke der'; if (a === 'click') e.click(); else if (a !== null) e.value = a; return e.type === 'checkbox' ? e.checked : e.value; }, [name, act ?? null]);
const enter = (email) => login(browser, BASE, email, '/profile');
const stamp = () => new Date().toISOString();
const teeOff = `${new Date(n + 7 * 86400000).toISOString().slice(0, 10)}T08:00:00.000Z`;
const game = async (name, status, players, extra = {}) => {
  const id = must(await db.from('games').insert({ name, course_id: t.course_id, tee_box_id: t.id, game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo', status, created_by: who.kari.id, ...(status === 'scheduled' && { scheduled_tee_off_at: teeOff }), ...extra }).select('id').single()).id;
  await join(id, players); console.log('  runde', id); if (status !== 'draft') undo.push(() => finish(id)); return id;
};
const join = async (id, keys) => must(await db.from('game_players').insert(keys.map((k) => ({ game_id: id, user_id: who[k].id, flight_number: 1, accepted_at: stamp() }))).select('user_id'));
const roster = async (id) => { const ids = must(await db.from('game_players').select('user_id').eq('game_id', id)).map((r) => r.user_id); return Object.keys(who).filter((k) => ids.includes(who[k].id)).sort().join(', '); };
/** A tap on the name: the box itself lies under its own label. */
const tile = (p, k) => p.locator('label:visible', { hasText: who[k].name, has: p.locator('input[type="checkbox"]') }).first();
const add = async (p, k) => { await tile(p, k).click(); await p.waitForTimeout(600); };
const chip = (p, k) => p.locator('button:visible[aria-label^="Fjern "]', { hasText: who[k].name });

// The lists show the players Kari shares a round or a club with, so there is one round with everybody.
await game(`TEST-Felles-${n}`, 'scheduled', Object.keys(who));

await walk(1, 'Et avslag i «Rediger spill»', async () => {
  const id = await game(`TEST-Avslag-${n}`, 'scheduled', ['kari', 'ola']); const page = await enter(who.kari.email); const part = `/games/${id}/rediger?del=innstillinger`;
  // «db_players» is what an earlier save leaves in the address when the players could not be saved.
  await go(page, `${part}&error=db_players`); await seen(page, 'save-changes').waitFor({ timeout: 40000 }); say('den gamle feilen fra adressen står først', await seen(page, 'edit-error-banner').count(), 1);
  const stored = await inForm(page, 'require_peer_approval'); const chosen = await inForm(page, 'require_peer_approval', 'click'); await page.waitForTimeout(800);
  say('valget er et annet enn det lagrede', chosen, !stored);
  // The server refuses another format than the stored one. The page never sends that by itself, so it is put in by hand.
  await inForm(page, 'game_mode', 'solo_strokeplay'); await seen(page, 'save-changes').click();
  await seen(page, 'game-form-error').waitFor({ timeout: 40000 }); await page.waitForTimeout(2000);
  console.log('  setningen:', (await seen(page, 'game-form-error').innerText()).trim());
  say('valget står etter avslaget', await inForm(page, 'require_peer_approval'), chosen); say('den gamle feilen er borte', await seen(page, 'edit-error-banner').count(), 0);
  say('ingenting er lagret', must(await db.from('games').select('require_peer_approval').eq('id', id).single()).require_peer_approval, stored); await shot(page, '1-avslag');
  await inForm(page, 'game_mode', 'stableford'); await seen(page, 'save-changes').click(); await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2000);
  say('kvitteringen står', await seen(page, 'edit-saved-banner').count(), 1);
  say('neste «Lagre» sendte valget', must(await db.from('games').select('require_peer_approval').eq('id', id).single()).require_peer_approval, chosen);
  await go(page, part); say('åpnet igjen: valget står', await inForm(page, 'require_peer_approval'), chosen); say('åpnet igjen: setningen er borte', await seen(page, 'game-form-error').count(), 0);
});

await walk(2, 'Et avslag på siden for en spiller', async () => {
  const id = who.tuva.id; const read = async () => must(await db.from('users').select('nickname, email').eq('id', id).single()); const first = await read();
  undo.push(async () => must(await db.from('users').update({ nickname: first.nickname }).eq('id', id).select('id').single()));
  const page = await enter(who.anne.email); const form = seen(page, 'admin-player-form'); const nick = form.locator('input[name="nickname"]'); const mail = form.locator('input[name="email"]'); const save = form.locator('button[type="submit"]'); const level = (name) => form.locator('label', { hasText: name }).click();
  await go(page, `/admin/spillere/${id}`); await nick.fill('Skrevet nå'); await level('Senior');
  // «a@b» is an address to the browser, not to the server.
  await mail.fill('a@b'); await save.click(); await seen(page, 'admin-player-form-error').waitFor({ timeout: 40000 }); await page.waitForTimeout(2000);
  console.log('  setningen:', (await seen(page, 'admin-player-form-error').innerText()).trim());
  say('kallenavnet står etter avslaget', await nick.inputValue(), 'Skrevet nå'); say('klassen står', await form.locator('input[name="level"]:checked').getAttribute('value'), 'senior');
  say('ingenting er lagret', (await read()).nickname, first.nickname); await shot(page, '2-avslag');
  await level('Voksen'); await mail.fill(first.email); await save.click(); await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2500);
  say('adressen er rettet: kallenavnet er lagret', (await read()).nickname, 'Skrevet nå'); say('setningen er borte', await seen(page, 'admin-player-form-error').count(), 0);
  say('kvitteringen står', await seen(page, 'admin-player-updated').count(), 1); await mail.fill('a@b'); await save.click(); await seen(page, 'admin-player-form-error').waitFor({ timeout: 40000 }); await page.waitForTimeout(1500);
  say('nytt avslag: kvitteringen er borte', await seen(page, 'admin-player-updated').count(), 0); await shot(page, '2-avslag-etter-lagring');
});

await walk(3, 'Et utkast: legg til, lagre, åpne igjen, fjern, lagre', async () => {
  const id = await game(`TEST-Utkastliste-${n}`, 'draft', ['kari', 'ola']); const page = await enter(who.kari.email); const step4 = `/games/${id}/rediger?step=4`;
  const save = async () => {
    for (let i = 0; i < 3 && !(await seen(page, 'wizard-publish').count()); i++) { await seen(page, 'wizard-next').last().click(); await page.waitForTimeout(2000); }
    await page.locator('button:visible', { hasText: 'Lagre som utkast' }).last().click(); await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2000);
  };
  await go(page, step4); await add(page, 'aksel'); await save(); say('Aksel er lagt til', await roster(id), 'aksel, kari, ola');
  await go(page, step4); say('åpnet igjen: steget i adressen', new URL(page.url()).searchParams.get('step'), '4'); say('åpnet igjen: Aksel er krysset av', await tile(page, 'aksel').locator('input').isChecked(), true); await shot(page, '3-aapnet-igjen');
  await tile(page, 'aksel').click(); await page.waitForTimeout(600); await save(); say('Aksel er fjernet', await roster(id), 'kari, ola');
  // An old error in the address, then a refusal on the last step: the format is not one the server knows. The page never sends that by itself.
  const old = () => seen(page, 'edit-error-banner').count(); const refused = () => seen(page, 'wizard-submit-error').count(); const draftButton = () => page.locator('button:visible', { hasText: 'Lagre som utkast' }).last();
  await go(page, '/profile'); await go(page, `/games/${id}/rediger?step=5&error=db_players`); await draftButton().waitFor({ timeout: 40000 }); say('veiviseren: den gamle feilen fra adressen står først', await old(), 1);
  await inForm(page, 'game_mode', 'ukjent'); await draftButton().click(); await seen(page, 'wizard-submit-error').waitFor({ timeout: 40000 }); await page.waitForTimeout(1500);
  console.log('  setningen:', (await seen(page, 'wizard-submit-error').innerText()).trim()); say('veiviseren: etter avslaget står bare avslaget', `${await refused()} ${await old()}`, '1 0');
  await page.getByRole('button', { name: /^tilbake$/i }).first().click(); await page.waitForTimeout(2000); say('veiviseren: ett steg tilbake er den gamle feilen fortsatt borte', `${new URL(page.url()).searchParams.get('step')} ${await old()}`, '4 0'); await shot(page, '3-avslag-annet-steg');
  for (let i = 0; i < 4 && !(await seen(page, 'wizard-publish').count()); i++) { await seen(page, 'wizard-next').last().click(); await page.waitForTimeout(2000); }
  say('veiviseren: tilbake på «Klar?» står avslaget', `${await refused()} ${await old()}`, '1 0'); await shot(page, '3-avslag-klar');
  await inForm(page, 'game_mode', 'stableford'); await save(); say('veiviseren: neste lagring går gjennom, og avslaget er borte', `${await refused()} ${await old()}`, '0 0'); say('veiviseren: spillerne står', await roster(id), 'kari, ola');
});

await walk(4, 'En planlagt runde: legg til, lagre, åpne igjen, fjern, lagre', async () => {
  const id = await game(`TEST-Spillerliste-${n}`, 'scheduled', ['kari', 'ola']); const page = await enter(who.kari.email); const part = `/games/${id}/rediger?del=spillere`;
  const save = async () => { await seen(page, 'save-changes').click(); await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2500); };
  await go(page, `/games/${id}/rediger`); await go(page, part); await add(page, 'per'); await save(); say('Per er lagt til', await roster(id), 'kari, ola, per');
  await go(page, '/profile'); await go(page, part); say('åpnet igjen: Per står i lista', await chip(page, 'per').count(), 1); await shot(page, '4-aapnet-igjen');
  await chip(page, 'per').click(); await page.waitForTimeout(600); await save(); say('Per er fjernet', await roster(id), 'kari, ola');
});

await walk(5, 'Noen melder seg på mens arrangøren har «Rediger spill» åpen', async () => {
  const id = await game(`TEST-Paamelding-${n}`, 'scheduled', ['kari', 'ola']); const page = await enter(who.kari.email); const edit = `/games/${id}/rediger`;
  const row = async () => (await seen(page, 'edit-row-spillere').innerText()).match(/\d+/)?.[0];
  await go(page, edit); say('oversikten sier antall spillere', await row(), 2);
  await go(page, '/profile'); await join(id, ['even']); await go(page, edit); say('etter en påmelding', await row(), 3); await shot(page, '5-oversikten');
  const part = `${edit}?del=navn-og-tid`; const name = page.locator('input[name="name"]:not([type="hidden"]):visible').first(); const typed = `TEST-Nytt navn-${n}`;
  await go(page, part); await name.fill(typed); await go(page, '/profile'); await join(id, ['nina']); await go(page, part);
  say('navnet som er skrevet, står når enda en melder seg på', await name.inputValue(), typed); await shot(page, '5-navnet');
  await seen(page, 'save-changes').click(); await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2000);
  say('navnet er lagret', must(await db.from('games').select('name').eq('id', id).single()).name, typed); say('de som meldte seg på, er fortsatt med', await roster(id), 'even, kari, nina, ola');
  // Per and Anne are ticked and not saved, a guest's name is typed, and then Per signs up on his own.
  const list = `${edit}?del=spillere`; const guest = () => seen(page, 'wizard-guest-add').locator('input').first();
  await go(page, '/profile'); await go(page, list); await add(page, 'per'); await add(page, 'anne');
  await page.locator('button:visible', { hasText: 'Legg til gjest' }).first().click(); await guest().fill('TEST-Gjest'); await go(page, '/profile'); await join(id, ['per']); await go(page, list);
  say('Per meldte seg på selv: Anne er fortsatt krysset av', await chip(page, 'anne').count(), 1); say('Per står i lista', await chip(page, 'per').count(), 1); say('navnet på gjesten står', await guest().inputValue().catch(() => 'borte'), 'TEST-Gjest'); await shot(page, '5-krysset-av');
  await seen(page, 'save-changes').click(); await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2000); say('lagret: alle er med', await roster(id), 'anne, even, kari, nina, ola, per');
  await go(page, '/profile'); await go(page, list); await chip(page, 'per').click(); await page.waitForTimeout(600); await seen(page, 'save-changes').click(); await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2000);
  say('Per kan fjernes etterpå', await roster(id), 'anne, even, kari, nina, ola');
});

await walk(6, 'Lag og kaptein i spillerlista til en cup', async () => {
  const cup = must(await db.from('tournaments').insert({ name: `TEST-Spillercup-${n}`, team_1_name: 'Furu', team_2_name: 'Gran', points_to_win: 2.5, status: 'draft', created_by: who.kari.id }).select('id').single()).id; console.log('  cup', cup);
  undo.push(async () => must(await db.from('tournaments').update({ status: 'finished' }).eq('id', cup).select('id').single()));
  must(await db.from('tournament_participants').insert([['kari', 1], ['ola', 2]].map(([k, team_number]) => ({ tournament_id: cup, user_id: who[k].id, team_number }))).select('user_id'));
  const page = await enter(who.kari.email); const path = `/admin/cup/${cup}/spillere`; const id = who.ola.id;
  await go(page, path); say('Ola er på lag', await seen(page, `cup-participants-team-${id}`).inputValue(), 2);
  await go(page, '/profile'); must(await db.from('tournament_participants').update({ team_number: 1, is_captain: true }).eq('tournament_id', cup).eq('user_id', id).select('user_id').single()); await go(page, path);
  say('flyttet av en annen og åpnet igjen: Ola er på lag', await seen(page, `cup-participants-team-${id}`).inputValue(), 1); say('og er kaptein', await seen(page, `cup-participants-captain-${id}`).isChecked(), true); await shot(page, '6-cupspillere');
});

await walk(7, 'Et forslag til en bane, godkjent i innboksen', async () => {
  const old = `TEST-Forslag-${n}`; const fresh = `${old}-ny`;
  const course = must(await db.from('courses').insert({ name: old, created_by: who.anne.id }).select('id, slug').single()); console.log('  bane', course.id);
  must(await db.from('course_holes').insert(Array.from({ length: 18 }, (_, i) => ({ course_id: course.id, hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1 }))).select('hole_number'));
  must(await db.from('tee_boxes').insert({ course_id: course.id, name: 'Gul', slope_mens: 113, course_rating_mens: 72, par_total_mens: 72 }).select('id').single());
  const named = (p) => p.locator('input[name="name"]:not([type="hidden"]):visible').first();
  const selma = await enter(who.selma.email); await go(selma, `/baner/${course.slug}/rett`); await named(selma).fill(fresh); await selma.locator('form button[type="submit"]:visible').last().click(); await selma.waitForURL(/status=proposed/, { timeout: 60000 });
  const page = await enter(who.anne.email); const edit = `/admin/courses/${course.id}/edit`;
  await go(page, edit); say('banen åpner på', await named(page).inputValue(), old);
  await go(page, '/innboks'); const approve = page.getByRole('button', { name: /^Godkjenn/ }).filter({ visible: true }); say('ett forslag venter', await approve.count(), 1); await approve.first().click(); await page.waitForTimeout(5000);
  say('forslaget er godkjent', must(await db.from('course_change_proposals').select('status').eq('course_id', course.id).single()).status, 'approved');
  await page.goBack(); await page.waitForURL((u) => u.pathname === edit, { timeout: 40000 }); await page.waitForTimeout(3000); say('tilbake på banen: navnet', await named(page).inputValue(), fresh); await shot(page, '7-banen');
  // The same again, but the proposal is approved from another device while the first one has the inbox open.
  const newest = `${old}-nyest`; await go(selma, `/baner/${course.slug}/rett`); await named(selma).fill(newest); await selma.locator('form button[type="submit"]:visible').last().click(); await selma.waitForURL(/status=proposed/, { timeout: 60000 });
  await go(page, '/profile'); await go(page, edit); say('banen åpner på', await named(page).inputValue(), fresh); await go(page, '/innboks'); await approve.first().waitFor({ timeout: 40000 });
  const other = await enter(who.anne.email); await go(other, '/innboks'); await other.getByRole('button', { name: /^Godkjenn/ }).filter({ visible: true }).first().click(); await other.waitForTimeout(5000);
  say('godkjent fra en annen telefon', must(await db.from('courses').select('name').eq('id', course.id).single()).name, newest);
  await approve.first().click(); await page.waitForTimeout(5000); await page.goBack(); await page.waitForURL((u) => u.pathname === edit, { timeout: 40000 }); await page.waitForTimeout(3000); say('alt avgjort, og tilbake på banen: navnet', await named(page).inputValue(), newest); await shot(page, '7-alt-avgjort');
});

await walk(8, 'Lagvelgeren etter «Foreslå laginndeling»', async () => {
  const four = ['kari', 'ola', 'per', 'selma']; const id = await game(`TEST-Lagvelger-${n}`, 'scheduled', four, { game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 } });
  const page = await enter(who.anne.email); await go(page, `/admin/games/${id}`);
  const picks = async () => (await Promise.all(four.map(async (k) => `${k} ${(await seen(page, `team-move-${who[k].id}`).locator('select').inputValue()) || 'uten lag'}`))).join(', ');
  say('før', await picks(), four.map((k) => `${k} uten lag`).join(', '));
  await seen(page, 'team-suggest').click(); await page.waitForTimeout(5000);
  const stored = must(await db.from('game_players').select('user_id, team_number').eq('game_id', id)); const team = (k) => stored.find((r) => r.user_id === who[k].id)?.team_number;
  say('alle har fått lag', four.every((k) => team(k) > 0), true); say('velgeren viser lagene som er lagret', await picks(), four.map((k) => `${k} ${team(k)}`).join(', ')); await shot(page, '8-lagvelger');
});

await walk(9, 'Tid og navn på en runde i en cup som er ferdig', async () => {
  const cup = must(await db.from('tournaments').insert({ name: `TEST-Ferdigcup-${n}`, team_1_name: 'Furu', team_2_name: 'Gran', points_to_win: 0.5, status: 'active', created_by: who.kari.id }).select('id').single()).id; console.log('  cup', cup);
  const id = must(await db.from('games').insert({ name: `TEST-Cuprunde-${n}`, course_id: t.course_id, tee_box_id: t.id, tournament_id: cup, game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 }, registration_mode: 'invite_only', registration_type: 'solo', status: 'scheduled', scheduled_tee_off_at: teeOff, created_by: who.kari.id }).select('id').single()).id; undo.push(() => finish(id));
  must(await db.from('game_players').insert([['kari', 1], ['ola', 2]].map(([k, team_number]) => ({ game_id: id, user_id: who[k].id, team_number, flight_number: 1, accepted_at: stamp() }))).select('user_id'));
  must(await db.from('tournaments').update({ status: 'finished' }).eq('id', cup).select('id').single());
  const page = await enter(who.kari.email); const part = `/games/${id}/rediger?del=navn-og-tid`; const name = page.locator('input[name="name"]:not([type="hidden"]):visible').first(); const typed = `TEST-Nytt cupnavn-${n}`;
  await go(page, part); await name.fill(typed); const time = page.locator('input[type="time"]:visible').first(); const first = await time.inputValue(); await time.fill('11:15'); await time.blur(); await page.waitForTimeout(600);
  await seen(page, 'save-changes').click(); await seen(page, 'game-form-error').waitFor({ timeout: 40000 }); await page.waitForTimeout(1500); console.log('  setningen:', (await seen(page, 'game-form-error').innerText()).trim());
  say('navnet står etter avslaget', await name.inputValue(), typed); await shot(page, '9-cuprunde');
  await time.fill(first); await time.blur(); await page.waitForTimeout(600); await seen(page, 'save-changes').click(); await page.waitForURL(/status=updated/, { timeout: 60000 }); await page.waitForTimeout(2000);
  say('tiden er satt tilbake: navnet er lagret', must(await db.from('games').select('name').eq('id', id).single()).name, typed);
});

note('avslag i veiviseren for et utkast, og lagringen der runden er lagret, men ikke spillerne');
for (const back of undo) await back().catch((e) => console.log('  ikke satt tilbake:', String(e.message).slice(0, 200)));
await browser.close();
end();
