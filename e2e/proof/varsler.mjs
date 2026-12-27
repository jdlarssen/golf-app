// A shot is told once per round, in the browser. Ola makes an eagle, Anne ends the round, opens it again and ends it again:
// nobody hears about the eagle a second time. Then a corrected card gives Ola a new eagle: only that one is told.
// Makes one round and ends it. The shots are eagles only: a hole-in-one or an albatross would tell every user in the base.
// The round has five strokes, too few for a written report, and everyone is stamped as here now, so no mail and no push goes out.
import { cast, check, chromium, db, end, finish, login, must, note, out, tee } from './lib.mjs';

const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const poll = async (read, ok = Boolean, ms = 40000) => { const from = Date.now(); for (;;) { const v = await read(); if (ok(v) || Date.now() - from > ms) return v; await sleep(400); } };

const who = await cast(); const t = await tee(); const { anne, ola, selma, tuva } = who;
const long = must(await db.from('course_holes').select('hole_number, par_mens').eq('course_id', t.course_id).gte('par_mens', 4).order('hole_number')).slice(0, 4);
if (long.length < 4) throw new Error('banen har for få hull med par 4 eller mer');
const [a, b, c, d] = long;

const pair = `and(requester_id.eq.${ola.id},addressee_id.eq.${tuva.id}),and(requester_id.eq.${tuva.id},addressee_id.eq.${ola.id})`;
const bond = must(await db.from('friendships').select('id, status').or(pair));
if (bond.length === 0) must(await db.from('friendships').insert({ requester_id: tuva.id, addressee_id: ola.id, status: 'accepted', responded_at: now() }).select('id'));
else if (bond[0].status !== 'accepted') throw new Error(`Ola og Tuva er ikke venner i basen: ${bond[0].status}`);
const friends = must(await db.from('friendships').select('requester_id, addressee_id').eq('status', 'accepted').or(`requester_id.eq.${ola.id},addressee_id.eq.${ola.id}`)).map((f) => (f.requester_id === ola.id ? f.addressee_id : f.requester_id));
const outside = [...new Set(friends)].filter((id) => id !== selma.id && id !== ola.id).sort();
/** Everyone who can get a notice was here just now, so it stays in the inbox. */
const here = async () => must(await db.from('users').update({ last_seen_at: now() }).in('id', [...new Set([anne.id, ola.id, selma.id, ...outside])]).select('id'));

let game; let browser;
try {
  game = must(await db.from('games').insert({
    name: `TEST-Varsler-${Date.now()}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
    registration_mode: 'invite_only', registration_type: 'solo', require_peer_approval: false, status: 'scheduled', created_by: anne.id,
  }).select('id').single()).id;
  must(await db.from('game_players').insert([ola, selma].map((u) => ({ game_id: game, user_id: u.id, flight_number: 1, course_handicap: 18, tee_gender: 'mens', accepted_at: now() }))).select('user_id'));
  must(await db.from('games').update({ status: 'active', started_at: now() }).eq('id', game).select('id').single());
  const stroke = (u, h, strokes) => ({ game_id: game, user_id: u.id, hole_number: h.hole_number, strokes, entered_by: u.id, client_updated_at: now(), updated_at: now() });
  must(await db.from('scores').insert([stroke(ola, a, a.par_mens - 2), stroke(ola, b, b.par_mens + 1), stroke(ola, c, c.par_mens + 1), stroke(selma, a, a.par_mens + 1), stroke(selma, d, d.par_mens + 1)]).select('id'));
  must(await db.from('game_players').update({ submitted_at: now() }).eq('game_id', game).select('user_id'));

  const rows = async (kind) => must(await db.from('notifications').select('id, user_id, payload').eq('kind', kind).contains('payload', { game_id: game }).order('created_at'));
  const own = () => rows('achievement_unlocked'); const theirs = () => rows('friend_achievement');
  const ids = (list) => list.map((r) => r.id).sort().join();
  const to = (list) => list.map((r) => r.user_id).sort().join();
  const ownHoles = (list) => list.map((r) => r.payload.moments.map((m) => `${m.kind} ${(m.hole_numbers ?? []).join('+')}`).join(', ')).join(' | ');
  const friendHoles = (list) => [...new Set(list.map((r) => r.payload.moments.map((m) => `${m.kind} ${m.hole_number}`).join(', ')))].join(' | ');
  const state = async () => must(await db.from('games').select('status, finish_pipeline_at').eq('id', game).single());

  browser = await chromium.launch();
  const page = await login(browser, process.env.BASE, anne.email, '/profile'); page.setDefaultTimeout(30000); page.on('dialog', (dialog) => dialog.accept());
  const go = async (path) => { await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); };
  /** Ends the round with the button. «Runden er ferdig» goes to both players after the notices about shots, so it says that those are done. */
  const endRound = async (time) => {
    await here(); const before = (await rows('game_finished')).length;
    await go(`/games/${game}/avslutt`); await page.getByTestId('end-game-finish').click();
    check(`${time}: runden er avsluttet`, (await poll(state, (s) => s.status === 'finished')).status, 'finished');
    check(`${time}: begge spillerne har fått vite at runden er ferdig`, (await poll(() => rows('game_finished'), (r) => r.length >= before + 2)).length - before, 2);
    await sleep(4000); // A notice too many would come right behind.
  };
  const openAgain = async (time) => {
    await here(); await go(`/admin/games/${game}`); await page.getByTestId('reopen-game').click();
    const s = await poll(state, (v) => v.status === 'active');
    check(`${time}: runden er åpnet igjen`, `${s.status}, ${s.finish_pipeline_at}`, 'active, null');
  };

  console.log('\n1. Runden avsluttes med en eagle');
  await endRound('første gang');
  const own1 = await own(); const theirs1 = await theirs();
  check('Ola får ett varsel om eaglen', `${own1.length}, ${ownHoles(own1)}, ${to(own1) === ola.id}`, `1, eagle ${a.hole_number}, true`);
  check('hver venn utenfor runden får ett', to(theirs1), outside.join()); check('vennene hører om det samme hullet', friendHoles(theirs1), `eagle ${a.hole_number}`);
  await page.screenshot({ path: `${out}/1-avsluttet.png`, fullPage: true });

  console.log('\n2. Runden åpnes og avsluttes på nytt, uten endringer');
  await openAgain('andre gang'); await endRound('andre gang');
  check('Ola får ikke et nytt varsel', ids(await own()), ids(own1)); check('ingen venn får et nytt varsel', ids(await theirs()), ids(theirs1));
  await page.screenshot({ path: `${out}/2-avsluttet-igjen.png`, fullPage: true });

  // Without this, silence could also mean that nothing was sent at all.
  console.log('\n3. En rettelse gir Ola en eagle til');
  await openAgain('tredje gang');
  must(await db.from('scores').update({ strokes: b.par_mens - 2, client_updated_at: now() }).eq('game_id', game).eq('user_id', ola.id).eq('hole_number', b.hole_number).select('id').single());
  await endRound('tredje gang');
  const fresh = (list, old) => list.filter((r) => !old.some((o) => o.id === r.id));
  const own3 = fresh(await own(), own1); const theirs3 = fresh(await theirs(), theirs1);
  check('Ola får ett varsel, bare om den nye', `${own3.length}, ${ownHoles(own3)}`, `1, eagle ${b.hole_number}`);
  check('hver venn får ett til', to(theirs3), outside.join()); check('vennene hører bare om den nye', friendHoles(theirs3), `eagle ${b.hole_number}`);
  check('ingen varsel til alle på Tørny', (await rows('rare_shot_shared')).length, 0);

  note('hole-in-one og albatross: de varsler alle brukere i basen. Enhetstester dekker dem.');
  note('rekkefølgen når runder starter. Enhetstester dekker den. Cuprunden som ikke starter, har sitt eget skript: cupstart.mjs.');
} catch (e) {
  check('skriptet kom i mål', String(e?.message ?? e).split('\n').slice(0, 2).join(' ').slice(0, 300), 'ja');
} finally {
  await browser?.close();
  if (game && must(await db.from('games').select('status').eq('id', game).single()).status !== 'finished') await finish(game);
}
end();
