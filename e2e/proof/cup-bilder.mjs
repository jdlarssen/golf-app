// Pictures of every page a cup round changes on the website, in light and dark. Each picture is a point: the sentence that is
// new must be on the page. Two cups of its own. States the site cannot reach alone are written to the database, so it runs on
// a local database only. No scoring link is opened or shown: its address is a key.
import { createClient } from '@supabase/supabase-js';
import { cast, check, chromium, db, end, finish, isLocal, login, must, note, out, tee } from './lib.mjs';
const BASE = process.env.BASE; const now = () => new Date().toISOString();
const poll = async (read, ms = 40000) => { const from = Date.now(); for (;;) { const v = await read(); if (v || Date.now() - from > ms) return v; await new Promise((r) => setTimeout(r, 600)); } };

if (!isLocal) note('bildene av cupen: skriptet skriver tilstander rett i basen, og det gjør det bare på en lokal base');
else {
  const who = await cast(); const t = await tee(); const { anne, kari, ola, per, selma, tuva, nina, jon } = who;
  const team1 = [kari, ola], team2 = [per, selma], four = [...team1, ...team2]; const cups = [];
  const otp = must(await db.auth.admin.generateLink({ type: 'magiclink', email: kari.email })).properties.email_otp;
  const app = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const token = must(await app.auth.verifyOtp({ type: 'email', email: kari.email, token: otp })).session.access_token;
  const api = async (method, path, body) => {
    const r = await fetch(BASE + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000) });
    const text = await r.text(); if (!r.ok) throw new Error(`${method} ${path.replace(/[0-9a-f-]{36}/g, '…')} ga ${r.status}: ${text.slice(0, 200)}`);
    return JSON.parse(text);
  };
  const gamesOf = async (cup) => must(await db.from('games').select('id, short_id, game_mode, status, is_round_card').eq('tournament_id', cup));

  /** Greensome on 1-9, best ball and two singles on 10-18: one card and four matches. */
  async function makeCup(name) {
    const cup = (await api('POST', '/api/cup', { name, team1Name: 'Furu', team2Name: 'Gran', winPoints: '', tiePoints: '' })).id; cups.push(cup);
    await api('PUT', `/api/cup/${cup}/plan`, { courseId: t.course_id, teeBoxId: t.id, teeOffAt: new Date(Date.now() + 86400e3).toISOString(), presetId: 'splittet-cup-dag', customSessions: null, strategy: 'handicap', bestBallAllowancePct: null });
    for (const u of four) {
      await api('POST', `/api/cup/${cup}/participants`, { userId: u.id });
      await api('POST', `/api/cup/${cup}/participants/${u.id}/role`, { teamNumber: team1.includes(u) ? 1 : 2, isCaptain: false, groupNumber: 1 });
    }
    const back = { from: 10, to: 18 }; const sides = (a, b) => ({ side1: a.map((u) => u.id), side2: b.map((u) => u.id) });
    const match = (key, type, holes, allowancePct) => ({ id: key, type, holes, winPoints: 1, tiePoints: 0.5, allowancePct });
    await api('POST', `/api/cup/${cup}/generate`, { replaces: [], setup: {
      teamBall: [{ from: 1, to: 9, format: 'greensome_matchplay' }],
      matches: [match('greensome', 'greensome_matchplay', { from: 1, to: 9 }, 100), match('best-ball', 'fourball_matchplay', back, 90), match('singel-1', 'singles_matchplay', back, 100), match('singel-2', 'singles_matchplay', back, 100)],
      groups: [{ players: four.map((u) => ({ userId: u.id, team: team1.includes(u) ? 1 : 2 })), sides: { greensome: sides(team1, team2), 'best-ball': sides(team1, team2), 'singel-1': sides([kari], [per]), 'singel-2': sides([ola], [selma]) } }],
    } });
    const made = await gamesOf(cup); const card = made.find((g) => g.is_round_card); const singles = made.filter((g) => g.game_mode === 'singles_matchplay');
    if (!card || made.length !== 5 || singles.length !== 2) throw new Error('runden mangler');
    return { cup, card, singles };
  }

  const browser = await chromium.launch(); let nr = 0;
  /** Opens the page, waits for the sentence, and takes the same page in light and in dark. A page that fails stops nothing. */
  const pic = async (page, name, path, sentence, before) => {
    const file = `${String((nr += 1)).padStart(2, '0')}-${name}`;
    try {
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.locator('main').first().waitFor({ timeout: 45000 }); await page.waitForTimeout(1500);
      if (before) await before(page);
      const hit = page.getByText(sentence).first(); await hit.waitFor({ timeout: 20000 }).catch(() => {});
      check(`${file}: «${sentence instanceof RegExp ? sentence.source : sentence}»`, await hit.isVisible().catch(() => false), true);
      for (const [scheme, word] of [['light', 'lyst'], ['dark', 'moerkt']]) {
        await page.emulateMedia({ colorScheme: scheme });
        // A window as tall as the page keeps the bottom bar off the middle of a long page.
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({ width: 390, height: Math.max(844, height) }); await page.waitForTimeout(500);
        await page.screenshot({ path: `${out}/${file}-${word}.png` });
      }
      await page.setViewportSize({ width: 390, height: 844 });
    } catch (e) { check(file, `stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`, 'bilde'); }
  };

  try {
    // 1. Before the start.
    const { cup, card, singles } = await makeCup('Romjulscupen'); const spare = singles[1];
    const org = await login(browser, BASE, kari.email, '/profile'); const admin = await login(browser, BASE, anne.email, '/profile'); const guest = await login(browser, BASE, jon.email, '/profile');
    org.on('dialog', (d) => void d.accept());
    await pic(org, 'cup-spillerne-runden-laget', `/admin/cup/${cup}/spillere`, 'Matchene er laget.');
    await pic(org, 'spillerlista-paa-runden', `/games/${card.id}/spillere`, 'Spillere bytter du der du styrer cupen');
    await pic(admin, 'adminsiden-til-runden', `/admin/games/${card.id}`, 'Spillerne settes i cupen');
    await pic(guest, 'paamelding-stengt', `/signup/${card.short_id}`, 'arrangøren velger spillerne der');
    must(await db.from('game_registration_requests').insert({ game_id: card.id, user_id: nina.id, status: 'pending' }).select('id'));
    await pic(org, 'forespoersel-kan-bare-avslaas', `/admin/games/${card.id}/signups`, 'Avslå …');
    await pic(org, 'avslaa-dialogen', `/admin/games/${card.id}/signups`, /^Avslå påmeldingen fra/, (p) => p.getByRole('button', { name: 'Avslå …' }).first().click());
    must(await db.from('game_players').insert({ game_id: card.id, user_id: tuva.id, accepted_at: now() }).select('user_id'));
    await pic(admin, 'start-stoppet-spiller-uten-match', `/admin/games/${card.id}`, 'Åpne spillerlista');
    await pic(org, 'spillsiden-start-stoppet', `/games/${card.id}`, 'Noen på runden er ikke med i noen av matchene');
    must(await db.from('game_players').delete().eq('game_id', card.id).eq('user_id', tuva.id).select('user_id'));
    await api('POST', `/api/cup/${cup}/scoring-links`, { gameId: card.id });
    await pic(org, 'slett-runden', `/games/${card.id}/slett`, 'Føringslenken til gruppa');
    await pic(admin, 'slett-runden-admin', `/admin/games/${card.id}/slett`, 'Føringslenken til gruppa');
    await pic(guest, 'hjem-invitert-til-cuprunde', '/?invite_notice=cup_round', 'Runden du ble invitert til, hører til en cup');

    // 2. The round is played. One single never started.
    await api('POST', `/api/cup/${cup}/start`); await org.goto(`/games/${card.id}`, { timeout: 60000 }); await org.getByTestId('start-scheduled-game').first().click();
    check('kortet og matchene er i gang', Boolean(await poll(async () => (await gamesOf(cup)).every((g) => g.status === 'active'))), true);
    await pic(org, 'spillsiden-i-gang', `/games/${card.id}`, 'Resultatet kommer når cupen avsluttes');
    await pic(org, 'avslutt-ikke-alle-levert', `/games/${card.id}/avslutt`, 'De 4 matchene på runden avsluttes samtidig');
    // This page is only for a round with side prizes.
    const prizes = async (on) => must(await db.from('games').update({ side_tournament_enabled: on, side_ld_count: on ? 1 : 0 }).eq('id', card.id).select('id').single());
    await prizes(true);
    await pic(admin, 'avslutt-ikke-alle-levert-admin', `/admin/games/${card.id}/avslutt`, 'De 4 matchene på runden avsluttes samtidig');
    await prizes(false);
    await pic(admin, 'avslutt-likevel-admin', `/admin/games/${card.id}/avslutt-likevel`, 'Resten låses. Resultatet kommer når cupen avsluttes.');
    must(await db.from('games').update({ status: 'scheduled', started_at: null }).eq('id', spare.id).select('id').single());
    await pic(org, 'avslutt-en-match-startet-aldri', `/games/${card.id}/avslutt`, 'startet aldri og gir ingen poeng');
    await pic(admin, 'matchen-som-ble-igjen', `/admin/games/${spare.id}`, 'Runden startet uten denne matchen');
    await pic(org, 'avslutt-cupen-en-match-ikke-startet', `/admin/cup/${cup}`, 'Ikke startet ennå');
    must(await db.from('games').update({ status: 'active', started_at: now() }).eq('id', spare.id).select('id').single());

    // 3. Everybody has delivered, and the round is finished.
    must(await db.from('scores').insert(four.flatMap((u) => Array.from({ length: 18 }, (_, i) => ({ game_id: card.id, user_id: u.id, hole_number: i + 1, strokes: team1.includes(u) ? 4 : 6, entered_by: u.id, client_updated_at: now() }))).filter((r) => r.hole_number > 9 || [...team1].sort((a, b) => (a.id < b.id ? -1 : 1))[0].id === r.user_id || [...team2].sort((a, b) => (a.id < b.id ? -1 : 1))[0].id === r.user_id)).select('id'));
    must(await db.from('game_players').update({ submitted_at: now() }).eq('game_id', card.id).is('submitted_at', null).select('user_id'));
    await pic(org, 'avslutt-alle-har-levert', `/games/${card.id}/avslutt`, 'Avslutter du nå, låses runden');
    await pic(admin, 'adminsiden-alle-har-levert', `/admin/games/${card.id}`, 'Runden kan avsluttes. Resultatet kommer når cupen avsluttes.');
    for (const g of await gamesOf(cup)) await finish(g.id);
    await pic(admin, 'runden-er-avsluttet', `/admin/games/${card.id}?status=finished`, 'Runden er avsluttet. Resultatet kommer når cupen avsluttes.');
    await pic(admin, 'ferdig-match-gjenaapnes-paa-runden', `/admin/games/${singles[0].id}`, 'Gjenåpne runden, så åpnes matchen også');

    // 4. A withdrawal in a cup made on the website, where the two singles read the best ball round.
    const web = must(await db.from('tournaments').insert({ name: 'Nyttårscupen', team_1_name: 'Furu', team_2_name: 'Gran', points_to_win: 2.5, status: 'draft', created_by: kari.id }).select('id').single()).id; cups.push(web);
    const id = (testid) => org.getByTestId(testid); const open = async (path, testid) => { await org.goto(path, { waitUntil: 'domcontentloaded', timeout: 60000 }); await id(testid).first().waitFor({ timeout: 45000 }); await org.waitForTimeout(1500); };
    const leaves = (part) => org.waitForURL((u) => !u.pathname.endsWith(part), { timeout: 40000 });
    await open(`/admin/cup/${web}/oppsett`, 'cup-plan-course'); await id('cup-plan-course').selectOption(t.course_id); await id('cup-plan-tee').selectOption(t.id);
    await id('cup-plan-preset-splittet-cup-dag').check(); await id('cup-plan-strategy-handicap').check(); await id('cup-plan-save').click(); await leaves('/oppsett');
    await org.goto(`/admin/cup/${web}/spillere`, { waitUntil: 'domcontentloaded', timeout: 60000 }); await org.waitForTimeout(2500);
    for (const u of four) { await id(`cup-participants-add-${u.id}`).click(); await id(`cup-participants-remove-${u.id}`).waitFor({ timeout: 40000 }); }
    await open(`/admin/cup/${web}/generer`, 'cup-wizard-step1');
    for (const u of four) await id(`cup-wizard-assign-${u.id}-team${team1.includes(u) ? 1 : 2}`).click();
    await id('cup-wizard-next').click(); await id('cup-wizard-step2-bundle').waitFor(); await id('cup-wizard-generate').click(); await leaves('/generer');
    await api('POST', `/api/cup/${web}/start`);
    await pic(org, 'trekk-runden-deles-av-tre-matcher', `/admin/cup/${web}/trekk/${selma.id}`, 'Når den andre singelen i gruppa har startet');
    await api('POST', `/api/cup/${web}/withdraw`, { userId: selma.id }); const ball = (await gamesOf(web)).find((g) => g.game_mode === 'best_ball'); await finish(ball.id);
    await pic(org, 'angre-trekk-etter-avgjort-match', `/admin/cup/${web}/trekk/${selma.id}`, 'Avgjort, spilles ikke');
  } catch (e) {
    check('skriptet gikk til slutten', `stoppet: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`, 'ja');
  } finally {
    await browser.close();
    for (const cup of cups) {
      for (const g of (await gamesOf(cup)).sort((a, b) => Number(a.is_round_card) - Number(b.is_round_card))) if (g.status !== 'finished') await finish(g.id);
      must(await db.from('tournaments').update({ status: 'finished', finished_at: now() }).eq('id', cup).neq('status', 'finished').select('id'));
    }
  }
}
end();
