// Requests to join a round, in the browser (#3192). Kari asks, takes it back, asks again, gets a seat, withdraws and is turned
// down. A captain who must sort out the team first. A teammate who answers too late. A start while two requests wait.
// Per is the organiser and no admin. Makes its own four rounds and ends them. A key or a session is never printed.
import { createClient } from '@supabase/supabase-js';
import { cast, check, chromium, db, end, finish, login, must, note, out, tee } from './lib.mjs';

const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const poll = async (read, ok = Boolean, ms = 20000) => { const from = Date.now(); for (;;) { const v = await read(); if (ok(v) || Date.now() - from > ms) return v; await sleep(400); } };
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const T = 'game_registration_requests';

const who = await cast(); const t = await tee(); const { kari, ola, per, selma } = who;
const run = `TEST-Foresporsel-${Date.now()}`; const games = [];
const stableford = { game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_type: 'solo' };
const texas = { game_mode: 'texas_scramble', mode_config: { kind: 'texas_scramble', team_size: 2, teams_count: 2, team_handicap_pct: 25 }, registration_type: 'team' };
const round = async (name, format) => {
  const g = must(await db.from('games').insert({ name: `${run}-${name}`, course_id: t.course_id, tee_box_id: t.id, registration_mode: 'manual_approval', status: 'scheduled', created_by: per.id, ...format }).select('id, short_id').single());
  games.push(g.id); return g;
};
const seat = async (g, ...users) => must(await db.from('game_players').insert(users.map((u) => ({ game_id: g.id, user_id: u.id, accepted_at: now() }))).select('user_id'));
/** A team as the form makes it: the captain's request, and an invitation to one teammate. */
const team = async (g) => {
  const c = must(await db.from(T).insert({ game_id: g.id, user_id: kari.id, status: 'pending', is_team_captain: true, team_name: 'Lag Prøve' }).select('id').single()).id;
  must(await db.from(T).insert({ game_id: g.id, user_id: ola.id, status: 'pending', team_request_id: c }).select('id').single());
};
const request = async (g, u) => must(await db.from(T).select('id, status, decided_at, decided_by_user_id, is_team_captain').eq('game_id', g.id).eq('user_id', u.id).maybeSingle());
const status = async (g, u) => (await request(g, u))?.status ?? 'ingen';
const waits = (g, u, want) => poll(() => status(g, u), (s) => s === want);
const seats = async (g, u) => must(await db.from('game_players').select('user_id').eq('game_id', g.id).eq('user_id', u.id)).length;
const told = async (g, kind) => must(await db.from('notifications').select('user_id').eq('kind', kind).contains('payload', { game_id: g.id })).map((n) => Object.keys(who).find((k) => who[k].id === n.user_id) ?? 'en annen').sort().join(', ');
/** A session as the app has it, for the two things the site has no button for. */
const app = async (u) => {
  const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const token = must(await db.auth.admin.generateLink({ type: 'magiclink', email: u.email })).properties.email_otp;
  return { db: c, session: must(await c.auth.verifyOtp({ email: u.email, token, type: 'email' })).session.access_token };
};

const browser = await chromium.launch(); const pages = {};
const go = async (u, path) => { const p = pages[u.id]; await p.goto(path, { waitUntil: 'domcontentloaded', timeout: 60000 }); await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); return p; };
const shot = (p, name) => p.screenshot({ path: `${out}/${name}.png`, fullPage: true });
/** The text is on the page, whole and visible. */
const sees = async (p, what, text) => { const ok = await p.getByText(text, { exact: true }).first().waitFor({ timeout: 20000 }).then(() => true, () => false); return check(what, ok ? text : `ikke der. Siden: ${flat(await p.locator('main').first().innerText()).slice(0, 400)}`, text); };
const count = (p, id) => p.getByTestId(id).count();
const ask = async (g) => { const p = await go(kari, `/signup/${g.short_id}`); await p.getByRole('button', { name: 'Send forespørsel', exact: true }).click(); return p; };
const withdraw = async (p) => { await p.getByTestId('withdraw-submit').click(); await p.waitForURL((u) => !u.pathname.endsWith('/trekk-fra'), { timeout: 30000 }); };
const answered = (p, word) => p.waitForURL((u) => u.searchParams.get('status') === word, { timeout: 30000 });
const approve = async (g) => { const p = await go(per, `/admin/games/${g.id}/signups`); await p.getByTestId('approve-request').first().click(); await answered(p, 'approved'); return p; };
/** The buttons say «Avslå» in the collected branch and «Avvis» on main. */
const reject = async (g) => { const p = await go(per, `/admin/games/${g.id}/signups`); await p.getByRole('button', { name: /^(Avslå|Avvis) …$/ }).first().click(); await p.getByRole('dialog').getByRole('button', { name: /^(Avslå påmeldingen|Avvis påmelding)$/ }).click(); await answered(p, 'rejected'); return p; };
/** One story. If it stops, the others still run. */
const story = async (name, f) => {
  console.log(`\n${name}`);
  try { await f(); } catch (e) {
    for (const [i, p] of Object.values(pages).entries()) await shot(p, `stopp-${name.slice(0, 1)}-${i + 1}`).catch(() => {});
    check(`${name}: kom i mål`, String(e?.message ?? e).split('\n').slice(0, 2).join(' ').slice(0, 300), 'ja');
  }
};

try {
  for (const u of [kari, per, ola]) pages[u.id] = await login(browser, process.env.BASE, u.email, '/profile');
  for (const p of Object.values(pages)) { p.setDefaultTimeout(30000); p.on('dialog', (d) => d.accept()); }

  await story('1. Kari ber om plass, trekker seg, ber på nytt og får avslag', async () => {
    const g = await round('alene', stableford);
    let p = await ask(g); await p.getByTestId('request-sent-banner').or(p.getByTestId('request-pending')).first().waitFor();
    check('ber om plass', await waits(g, kari, 'pending'), 'pending'); const first = await request(g, kari);
    p = await go(kari, `/signup/${g.short_id}`); check('siden sier at forespørselen er sendt', await count(p, 'request-pending'), 1);

    // The site has no button for this one. The app does it here.
    const phone = await app(kari);
    const res = await fetch(new URL(`/api/pamelding/${g.short_id}`, process.env.BASE), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${phone.session}` }, body: JSON.stringify({ intent: 'cancel' }), signal: AbortSignal.timeout(25000) });
    check('trekker forespørselen i appen', `${res.status} ${(await res.json()).status}`, '200 cancelled'); check('forespørselen er trukket', await status(g, kari), 'withdrawn');
    p = await go(per, `/admin/games/${g.id}/signups`); check('arrangøren har ingen å svare på', await count(p, 'approve-request'), 0);
    await ask(g); check('ber på nytt', await waits(g, kari, 'pending'), 'pending'); const again = await request(g, kari);
    check('det er den samme forespørselen, uten gammelt svar', [again.id === first.id, again.decided_at, again.decided_by_user_id].join(), [true, null, null].join());

    await approve(g); check('arrangøren godkjenner', await waits(g, kari, 'approved'), 'approved'); check('Kari har plass', await poll(() => seats(g, kari)), 1);
    p = await go(kari, `/games/${g.id}/trekk-fra`); await sees(p, 'avmeldingen sier at forespørselen slettes', 'Eventuell forespørsel om å bli med slettes også'); await sees(p, 'avmeldingen lover ny påmelding', 'Hvis du ombestemmer deg, kan du melde deg på igjen så lenge påmelding fortsatt er åpen.'); await shot(p, '1-trekk-fra');
    await withdraw(p); check('Kari har trukket seg', await poll(() => seats(g, kari), (n) => n === 0), 0); check('forespørselen er slettet', await waits(g, kari, 'ingen'), 'ingen');
    await ask(g); check('ber om plass igjen', await waits(g, kari, 'pending'), 'pending');

    await reject(g); check('arrangøren avslår', await waits(g, kari, 'rejected'), 'rejected'); check('avslaget varsles én gang, til Kari', await poll(() => told(g, 'registration_rejected')), 'kari');
    p = await ask(g); await sees(p, 'Kari ber på nytt etter avslaget', 'Arrangøren har sagt nei til forespørselen din.'); await shot(p, '2-avslag-staar');
    check('avslaget står', await status(g, kari), 'rejected'); check('Kari har ikke plass', await seats(g, kari), 0);
    const desk = await app(per); const { error } = await desk.db.from(T).update({ status: 'pending' }).eq('id', (await request(g, kari)).id).select('id');
    check('databasen holder avslaget også for arrangøren', error?.message.includes('already_decided') ?? false, true); check('avslaget står fortsatt', await status(g, kari), 'rejected');
  });

  await story('2. En kaptein må ordne laget før avmelding', async () => {
    const g = await round('lag', texas); await team(g);
    let p = await go(ola, `/signup/${g.short_id}/team`); await p.getByTestId('team-accept').click(); check('lagkameraten sier ja', await waits(g, ola, 'approved'), 'approved');
    await approve(g); check('begge har plass', await poll(async () => `${await seats(g, kari)}, ${await seats(g, ola)}`, (v) => v === '1, 1'), '1, 1');
    p = await go(kari, `/games/${g.id}/trekk-fra`);
    await sees(p, 'siden sier hva som er mulig', 'Du er kaptein, og noen på laget har takket ja. På lagsiden kan du gi kapteinsrollen til en av dem som har plass i runden, eller fjerne dem fra laget. Da kan du trekke deg.');
    check('ingen «Trekk meg fra spillet» ennå', await count(p, 'withdraw-submit'), 0); check('lenken til lagsiden', await count(p, 'captain-has-team-link'), 1); await shot(p, '3-kaptein-med-lag');

    must(await db.from('games').update({ signups_closed_at: now() }).eq('id', g.id).select('id').single()); p = await go(kari, `/games/${g.id}/trekk-fra`);
    await sees(p, 'stengt påmelding: arrangøren må hjelpe', 'Du er kaptein, og noen på laget har takket ja. Laget kan ikke endres nå, så arrangøren må ta deg ut av runden.');
    check('stengt påmelding: ingen lenke og ingen knapp', `${await count(p, 'captain-has-team-link')}, ${await count(p, 'withdraw-submit')}`, '0, 0'); await shot(p, '4-kaptein-stengt');
    must(await db.from('games').update({ signups_closed_at: null }).eq('id', g.id).select('id').single());

    p = await go(kari, `/games/${g.id}/trekk-fra`); await p.getByTestId('captain-has-team-link').click(); await p.getByTestId('team-row-menu').first().click();
    check('valgene for en lagkamerat med plass', (await p.getByRole('menuitem').allInnerTexts()).map(flat).join(', '), 'Gi kapteinsrollen, Fjern fra laget'); await shot(p, '5-lagsiden');
    await p.getByTestId('team-menu-transfer').click(); await p.getByTestId('team-confirm-button').click();
    check('Ola er kaptein', (await poll(() => request(g, ola), (r) => r.is_team_captain)).is_team_captain, true);
    p = await go(kari, `/games/${g.id}/trekk-fra`); check('nå kan Kari trekke seg', await count(p, 'withdraw-submit'), 1); await withdraw(p);
    check('Kari er ute', await poll(() => seats(g, kari), (n) => n === 0), 0); check('Ola har fortsatt plass', await seats(g, ola), 1);
  });

  await story('3. Lagkameraten svarer på en invitasjon som alt er avgjort', async () => {
    const g = await round('sent-svar', texas); await team(g);
    const p = await go(ola, `/signup/${g.short_id}/team`); await p.getByTestId('team-accept').waitFor(); await sees(p, 'Ola har siden åpen', 'Du har ikke svart ennå');
    await reject(g); check('arrangøren avslår laget', `${await waits(g, kari, 'rejected')}, ${await waits(g, ola, 'rejected')}`, 'rejected, rejected');
    await p.getByTestId('team-accept').click(); await sees(p, 'siden sier fra', 'Invitasjonen er alt avgjort. Siden viser hvordan det står nå.');
    check('knappen er borte', await poll(() => count(p, 'team-accept'), (n) => n === 0), 0); check('avslaget står', await status(g, ola), 'rejected'); check('ingen har plass', await seats(g, ola) + await seats(g, kari), 0); await shot(p, '6-alt-avgjort');
    const c = await go(kari, `/signup/${g.short_id}/team`); await sees(c, 'kapteinen ser at laget er avslått', 'Laget er ikke påmeldt');
    check('kapteinen kan ikke endre laget', [await count(c, 'team-pick-friend'), await count(c, 'team-swap'), await count(c, 'team-row-menu')].join(), '0,0,0'); await shot(c, '7-laget-avslaatt');
  });

  await story('4. Runden starter mens to forespørsler venter', async () => {
    const g = await round('start', stableford); await seat(g, per, selma);
    must(await db.from(T).insert([kari, selma].map((u) => ({ game_id: g.id, user_id: u.id, status: 'pending' }))).select('id'));
    const p = await go(per, `/games/${g.id}`); await p.getByTestId('start-scheduled-game').first().click();
    check('runden er i gang', await poll(async () => must(await db.from('games').select('status').eq('id', g.id).single()).status, (s) => s === 'active'), 'active');
    check('begge forespørslene er lukket', `${await waits(g, kari, 'rejected')}, ${await waits(g, selma, 'rejected')}`, 'rejected, rejected');
    check('ingen står som den som svarte', [(await request(g, kari)).decided_by_user_id, (await request(g, selma)).decided_by_user_id].join(), [null, null].join());
    // The notices go out after the start. A second one would come right behind the first.
    await poll(() => told(g, 'registration_expired')); await sleep(3000);
    check('ett varsel, til den som ventet uten plass', await told(g, 'registration_expired'), 'kari'); check('den som har plass, er fortsatt med', await seats(g, selma), 1);
    const k = await go(kari, `/signup/${g.short_id}`); check('siden tar ikke imot flere', await k.getByRole('button', { name: 'Send forespørsel', exact: true }).count(), 0); await shot(k, '8-startet');
  });
  note('minicup som starter mens arrangøren godkjenner: formatet er ikke slått på i basen. Enhetstester dekker det.');
  note('forespørsler i klubb (ny forespørsel etter 7 dager), gjester, venteliste og skjermene i appen');
} catch (e) {
  check('skriptet kom i mål', String(e?.message ?? e).split('\n').slice(0, 2).join(' ').slice(0, 300), 'ja');
} finally {
  await browser.close();
  for (const id of games) await finish(id);
}
end();
