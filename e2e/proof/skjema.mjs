// The questionnaire that opens by itself once (#3044, part 2). One finished league with three players:
// one says «Ikke nå» and answers later, one is in the middle of a round, one opens it on their own.
import { cast, check, chromium, db, end, finish, isLocal, login, must, note, out, tee } from './lib.mjs';
const day = 86400000; const now = Date.now(); const base = process.env.BASE;
const iso = (at) => new Date(at).toISOString();
const who = await cast(); const t = await tee();
const poll = async (read, done, ms = 15000) => {
  for (const until = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 500))) {
    const got = await read();
    if (done(got) || Date.now() > until) return got;
  }
};

// Two questionnaires never open within a day, and one waits while a round is under way. Only players
// with neither can show anything, so a second run on the same database takes other players.
const isFree = async (u) => {
  const told = must(await db.from('notifications').select('payload').eq('user_id', u.id).eq('kind', 'league_survey'));
  const playing = must(await db.from('game_players').select('game_id, games!inner(status)').eq('user_id', u.id).is('submitted_at', null).is('withdrawn_at', null).eq('games.status', 'active'));
  return playing.length === 0 && told.every(({ payload: p }) => (p.shown_at ? now - Date.parse(p.shown_at) > day : Date.parse(p.closes_at) <= now));
};
const free = [];
for (const key of ['tuva', 'jon', 'even', 'selma', 'aksel', 'nina']) if (free.length < 3 && (await isFree(who[key]))) free.push(who[key]);
if (free.length < 3) throw new Error(`Bare ${free.length} spillere uten skjema det siste døgnet og uten runde i gang. Prøven trenger 3.`);
const [notNow, playing, alone] = free;

const leagueName = `TEST-Skjema-${now}`;
const league = must(await db.from('leagues').insert({
  name: leagueName, season_start: iso(now - 30 * day).slice(0, 10), season_end: iso(now - day).slice(0, 10),
  format: 'stroke', scoring: 'net', standings_model: 'total', course_scope: 'single_course_single_tee', course_id: t.course_id, tee_box_id: t.id,
  status: 'finished', finished_at: iso(now), created_by: who.anne.id,
}).select('id').single()).id;
must(await db.from('league_players').insert(free.map((u) => ({ league_id: league, user_id: u.id }))).select('user_id'));
const round = must(await db.from('games').insert({
  name: `TEST-Skjema-runde-${now}`, course_id: t.course_id, tee_box_id: t.id, game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay' },
  registration_mode: 'invite_only', registration_type: 'solo', status: 'active', started_at: iso(now - 3600000), created_by: who.anne.id,
}).select('id').single()).id;
must(await db.from('game_players').insert({ game_id: round, user_id: playing.id, flight_number: 1, course_handicap: 18, accepted_at: iso(now) }).select('user_id'));

const form = `/liga/${league}/sporreskjema`;
const notice = async (u) => must(await db.from('notifications').select('read_at, payload').eq('user_id', u.id).eq('kind', 'league_survey').eq('payload->>league_id', league).single());
const browser = await chromium.launch();
try {
  if (isLocal) {
    const admin = await login(browser, base, who.anne.email, `/admin/liga/${league}/sporreskjema`);
    await admin.getByTestId('survey-send').click({ timeout: 60000 });
    await admin.getByTestId('survey-outcome').waitFor({ timeout: 60000 });
    await admin.screenshot({ path: `${out}/1-sendt.png` });
    await admin.context().close();
  } else {
    // The button also sends mail, and the shared database is not the place for that.
    note('utsendingen fra adminsiden: varslene er lagt rett i basen');
    const closes_at = iso(now + 14 * day);
    must(await db.from('league_surveys').insert({ league_id: league, question_set: 'league-v1', opened_at: iso(now), closes_at }).select('league_id').single());
    must(await db.from('notifications').insert(free.map((u) => ({ user_id: u.id, kind: 'league_survey', payload: { league_id: league, league_name: leagueName, closes_at, reminder: false } }))).select('id'));
  }
  const told = must(await db.from('notifications').select('user_id').eq('kind', 'league_survey').eq('payload->>league_id', league));
  check('spillere som fikk varselet', told.length, 3);

  /** Where the player stands a while after home came up: `skjemaet` or the path. */
  const afterHome = async (page, ms = 6000) => {
    await page.goto('/', { timeout: 60000 });
    await page.waitForURL((u) => u.pathname.endsWith('/sporreskjema'), { timeout: ms }).catch(() => {});
    const { pathname } = new URL(page.url());
    return pathname.endsWith(form) ? 'skjemaet' : pathname;
  };

  // 1. Opens by itself, «Ikke nå», and never again. Then from the league page, all the way to the receipt.
  const a = await login(browser, base, notNow.email, '/');
  await a.waitForURL((u) => u.pathname.endsWith('/sporreskjema'), { timeout: 30000 }).catch(() => {});
  check('skjemaet åpnet seg selv fra Hjem', new URL(a.url()).pathname.endsWith(form), true);
  await a.getByTestId('survey-form').waitFor({ timeout: 30000 });
  check('«Ikke nå» står der', await a.getByTestId('survey-not-now').innerText(), 'Ikke nå');
  check('linja under sier hvor skjemaet ligger', (await a.getByTestId('survey-not-now-hint').innerText()).includes('innboksen i Tørny'), true);
  check('siden er ikke bredere enn skjermen', await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await a.waitForTimeout(1000);
  await a.screenshot({ path: `${out}/2-apnet-seg-selv.png`, fullPage: true });
  check('basen husker at det har vært åpent', Boolean((await notice(notNow)).payload.shown_at), true);
  await a.getByTestId('survey-not-now').click();
  await a.waitForURL((u) => !u.pathname.endsWith('/sporreskjema'), { timeout: 30000 });
  check('«Ikke nå» går til Hjem', new URL(a.url()).pathname, '/');
  check('Hjem en gang til: skjemaet kommer ikke igjen', await afterHome(a), '/');
  check('varselet er fortsatt ulest', (await notice(notNow)).read_at, null);

  await a.goto(`/liga/${league}`, { timeout: 60000 });
  await a.getByTestId('liga-survey-card').getByRole('link').click();
  await a.getByTestId('survey-form').waitFor({ timeout: 30000 });
  check('åpnet fra ligasiden: ingen «Ikke nå»', await a.getByTestId('survey-not-now').count(), 0);
  await a.getByRole('radio', { name: '5', exact: true }).click();
  for (let n = 2; n <= 12; n++) {
    await a.getByTestId('survey-forward').click();
    await a.getByText(`Spørsmål ${n} av 12`, { exact: true }).waitFor({ timeout: 10000 });
  }
  // A press right after the last question came up does not send.
  await a.waitForTimeout(1000);
  await a.getByTestId('survey-forward').click();
  await a.getByTestId('survey-receipt').waitFor({ timeout: 30000 });
  check('kvitteringen', (await a.getByTestId('survey-receipt').innerText()).includes('Takk for svarene!'), true);
  await a.screenshot({ path: `${out}/3-kvittering.png` });
  check('ett svar i basen', must(await db.from('league_survey_receipts').select('user_id').eq('league_id', league)).map((r) => r.user_id).join(), notNow.id);
  check('varselet er lest når spilleren har svart', Boolean((await poll(() => notice(notNow), (n) => n.read_at)).read_at), true);
  await a.context().close();

  // 2. A round is under way: it waits. When the round is over it comes, also to a player who left home too soon.
  const b = await login(browser, base, playing.email, '/');
  await b.waitForTimeout(6000);
  check('runde i gang: Hjem står', new URL(b.url()).pathname, '/');
  check('runde i gang: åpningen er ikke brukt', Boolean((await notice(playing)).payload.shown_at), false);
  await finish(round);
  // Over: home asks, and the player goes on before the answer is there. Nothing opens over the next page.
  let asked; let letGo;
  const question = new Promise((r) => { asked = r; }); const gate = new Promise((r) => { letGo = r; });
  await b.route((u) => u.pathname === '/', async (route) => {
    if (route.request().method() !== 'POST' || !route.request().postData()?.includes(league)) return route.fallback();
    const response = await route.fetch();
    asked(true);
    await gate;
    return route.fulfill({ response });
  });
  await b.goto('/', { timeout: 60000 });
  check('runden er ferdig: Hjem spør om å åpne skjemaet', await Promise.race([question, b.waitForTimeout(30000).then(() => false)]), true);
  await b.locator('nav a[href="/innboks"]').click();
  await b.waitForURL((u) => u.pathname === '/innboks', { timeout: 30000 });
  letGo();
  await b.waitForTimeout(3000);
  check('svaret kom etter at spilleren gikk videre: innboksen står', new URL(b.url()).pathname, '/innboks');
  await b.goBack();
  await b.waitForURL((u) => u.pathname.endsWith('/sporreskjema'), { timeout: 15000 }).catch(() => {});
  check('tilbake på Hjem: skjemaet åpner seg', new URL(b.url()).pathname.endsWith(form), true);
  await b.context().close();

  // 3. The player opened it on their own first: it does not open by itself afterwards.
  const c = await login(browser, base, alone.email, form);
  await c.getByTestId('survey-form').waitFor({ timeout: 30000 });
  check('åpnet selv: basen husker det', Boolean((await poll(() => notice(alone), (n) => n.payload.shown_at)).payload.shown_at), true);
  check('åpnet selv: Hjem står etterpå', await afterHome(c), '/');
} finally {
  await browser.close();
  must(await db.from('games').update({ status: 'finished', ended_at: iso(Date.now()) }).eq('id', round).neq('status', 'finished').select('id'));
  must(await db.from('league_surveys').update({ closes_at: iso(Date.now()) }).eq('league_id', league).select('league_id'));
  console.log('skjemaet er stengt, og runden er avsluttet');
}
end();
