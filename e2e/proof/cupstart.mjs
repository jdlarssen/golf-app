// A cup round that cannot start: the organiser is told once, also when the sweep runs twice.
//
// What it does to the base:
// - Makes one cup, one round card and one match on that card, with two players. Neither the card nor the match has a tee, so neither can start.
// - Calls the start sweep twice. The sweep takes EVERY round in the base that should have started. If there is such a round that is not ours,
//   the proof stops before the call, so nobody else's round is started and nobody else is told.
// - Leaves one notice in Kari's inbox. Kari is stamped as here now, so no push goes out. This notice never goes by e-mail.
// - Ends its own cup, card and match when it is done. Deletes nothing.
//
// Needs CRON_SECRET, the same value as the site in BASE has. It is sent to BASE only and never printed.
import { cast, check, chromium, db, end, login, must, note, out, tee } from './lib.mjs';

const now = () => new Date().toISOString();
const secret = process.env.CRON_SECRET;
const who = await cast(); const t = await tee(); const { kari, ola, selma } = who;
const name = `TEST-Cupstart-${Date.now()}`;
let cup; let card; let match; let browser;

/** Rounds the sweep would take that are not ours. The same limits as the route, with a minute to spare. */
const strangers = async () => {
  const due = must(await db.from('games').select('id').eq('status', 'scheduled').lte('scheduled_tee_off_at', new Date(Date.now() + 60e3).toISOString()).gte('scheduled_tee_off_at', new Date(Date.now() - 7 * 24 * 3600e3 - 60e3).toISOString()));
  return due.filter((g) => g.id !== card && g.id !== match).length;
};
const sweep = async () => {
  const others = await strangers();
  if (others > 0) throw new Error(`${others} andre runder i basen venter på start. Sveipen ble ikke kalt.`);
  must(await db.from('users').update({ last_seen_at: now() }).eq('id', kari.id).select('id').single());
  const res = await fetch(new URL('/api/cron/start-scheduled-games', process.env.BASE), { method: 'POST', headers: { authorization: `Bearer ${secret}` }, redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (res.status !== 200) throw new Error(`sveipen svarte ${res.status}`);
  return res.json();
};
const notices = async () => {
  const both = await Promise.all([card, match].map(async (id) => must(await db.from('notifications').select('id, user_id, kind, payload').contains('payload', { game_id: id }))));
  return both.flat();
};
const label = (id) => (id === card ? 'rundekortet' : id === match ? 'matchen' : 'en annen runde');
const reasons = (answer) => answer.blocked.map((b) => `${label(b.id)}: ${b.reason}`).sort().join(', ');
const statuses = async () => must(await db.from('games').select('id, status').in('id', [card, match])).map((g) => `${label(g.id)}: ${g.status}`).sort().join(', ');

try {
  if (!secret) throw new Error('CRON_SECRET mangler. Sveipen ble ikke kalt.');
  if (await strangers() > 0) throw new Error('Andre runder i basen venter på start. Ingenting ble laget, og sveipen ble ikke kalt.');

  cup = must(await db.from('tournaments').insert({ name, team_1_name: 'Furu', team_2_name: 'Gran', status: 'active', started_at: now(), created_by: kari.id }).select('id').single()).id;
  const round = {
    course_id: t.course_id, tee_box_id: null, tournament_id: cup, registration_mode: 'invite_only', registration_type: 'solo', hcp_allowance_pct: 100,
    status: 'scheduled', scheduled_tee_off_at: new Date(Date.now() - 60e3).toISOString(), created_by: kari.id,
  };
  card = must(await db.from('games').insert({ ...round, name: `${name}-kort`, is_round_card: true, tournament_match_label: 'Gruppe 1', game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay', team_size: 1 } }).select('id').single()).id;
  match = must(await db.from('games').insert({ ...round, name: `${name}-match`, source_game_id: card, tournament_match_label: 'Match 1', game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1, allowance_pct: 100 } }).select('id').single()).id;
  must(await db.from('game_players').insert([card, match].flatMap((game_id) => [ola, selma].map((u, i) => ({ game_id, user_id: u.id, team_number: i + 1, flight_number: 1, course_handicap: 18, tee_gender: 'mens', accepted_at: now() })))).select('user_id'));

  const stopped = 'matchen: tee_missing, rundekortet: tee_missing';
  console.log('\n1. Første sveip');
  check('sveipen tok begge, og ingen av dem kunne starte', reasons(await sweep()), stopped);
  const first = await notices();
  check('det finnes ett varsel, og det er til Kari om rundekortet', first.map((n) => `${n.kind}, ${n.user_id === kari.id ? 'Kari' : 'en annen'}, ${label(n.payload.game_id)}, ${n.payload.reason}`).join(' | '), 'auto_start_blocked, Kari, rundekortet, tee_missing');

  console.log('\n2. Andre sveip');
  check('sveipen tok begge en gang til', reasons(await sweep()), stopped);
  const second = await notices();
  check('ingen nye varsler', second.map((n) => n.id).sort().join(), first.map((n) => n.id).sort().join()); check('fortsatt ett varsel', second.length, 1);
  check('begge venter fortsatt på start', await statuses(), 'matchen: scheduled, rundekortet: scheduled');

  console.log('\n3. Innboksen til Kari');
  browser = await chromium.launch();
  const page = await login(browser, process.env.BASE, kari.email, '/innboks'); page.setDefaultTimeout(30000);
  const rows = page.locator('[data-testid=inbox-action-row], [data-testid=inbox-row]').filter({ hasText: name });
  await rows.first().waitFor().catch(() => {});
  check('innboksen viser én linje om cuprunden', await rows.count(), 1);
  check('linja sier hvilken runde og hvorfor', ((await rows.first().textContent({ timeout: 5000 }).catch(() => null)) ?? 'ingen linje').includes(`${name}-kort: spillet mangler tee`), true);
  await page.screenshot({ path: `${out}/1-innboks.png`, fullPage: true });

  note('rekkefølgen når runder starter: spillerne varsles før arrangøren. Enhetstester dekker den.');
} catch (e) {
  const text = String(e?.message ?? e).split('\n').slice(0, 2).join(' ');
  check('skriptet kom i mål', (secret ? text.replaceAll(secret, '<nøkkel>') : text).slice(0, 300), 'ja');
} finally {
  await browser?.close();
  // The cup first: a match in a cup that has ended is never started or told about again.
  if (cup) must(await db.from('tournaments').update({ status: 'finished', finished_at: now() }).eq('id', cup).select('id').single());
  const mine = [match, card].filter(Boolean);
  if (mine.length > 0) check('våre runder er avsluttet', must(await db.from('games').update({ status: 'finished', ended_at: now() }).in('id', mine).neq('status', 'finished').select('id')).length, mine.length);
}
end();
