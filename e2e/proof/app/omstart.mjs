// The app went away once, right after it was emptied and started for another player (#3044, run 4).
// First: does the phone tell why an app ends? The app is made to crash, and is stopped from outside.
// Then the same restart thirty times, from the league page. It stops the first time the app goes away.
import { cast, check, db, end, must, passordFor, telefon, til, wait } from './lib.mjs';
const { tuva, jon, anne } = await cast();
const ROUNDS = 30;
const iso = (days = 0) => new Date(Date.now() + days * 86400000).toISOString();
const name = 'TEST-Omstart-app';
const league = must(await db.from('leagues').insert({
  name, season_start: iso(-30).slice(0, 10), season_end: iso(-1).slice(0, 10), format: 'stroke', scoring: 'net', standings_model: 'total',
  course_scope: 'multi_course', status: 'finished', finished_at: iso(), created_by: anne.id,
}).select('id').single()).id;
must(await db.from('league_players').insert([tuva, jon].map((u) => ({ league_id: league, user_id: u.id }))).select('user_id'));
// The questionnaire is closed, so it never opens by itself, and its page leads to the league.
must(await db.from('league_surveys').insert({ league_id: league, question_set: 'league-v1', opened_at: iso(-2), closes_at: iso(-1) }).select('league_id').single());
must(await db.from('notifications').insert([tuva, jon].map((u) => ({ user_id: u.id, kind: 'league_survey', payload: { league_id: league, league_name: name, closes_at: iso(-1), reminder: false } }))).select('id'));
const people = [];
for (const u of [tuva, jon]) people.push({ ...u, password: await passordFor(u.id) });

const phone = telefon('emulator-5554', '', { stopWhenGone: true });
const APP = 'no.tornygolf.dev';
const attempt = (read) => { try { return read(); } catch (e) { return e.message; } };
/** Ends the app with a signal, as itself, and gives back what the phone wrote about it. */
const stopWith = async (signal) => {
  await phone.start();
  await phone.vent('login-heading', 180);
  const pid = phone.shell(`pidof ${APP}`).trim();
  phone.shell(`run-as ${APP} kill -${signal} ${pid}`);
  const told = await til(() => attempt(phone.exits), (text) => text.includes(`pid=${pid}`), 20);
  const at = told.indexOf(`pid=${pid}`);
  const lines = at < 0 ? told.slice(0, 300) : told.slice(Math.max(0, at - 120), at + 400);
  console.log(`  ${lines.split('\n').map((l) => l.trim()).filter(Boolean).join(' | ')}`);
  return { pid, lines };
};
let round = 0;
try {
  const crash = await stopWith(11);
  check('Android oppgir krasj i maskinkoden som grunn', /CRASH\(NATIVE\)/.test(crash.lines), true);
  check('krasjrapporten (tombstone) finnes', await til(() => attempt(phone.tombstones).includes(`pid: ${crash.pid}`), Boolean, 20), true);
  check('krasjen står i loggens krasjdel', attempt(() => phone.shell('logcat -d -b crash')).includes(`pid: ${crash.pid}`), true);
  const stopped = await stopWith(9);
  check('Android oppgir en annen grunn når appen stoppes utenfra', /SIGNALED/.test(stopped.lines), true);

  const started = Date.now();
  for (round = 1; round <= ROUNDS; round++) {
    const who = people[round % 2]; const from = Date.now();
    await phone.start();
    await phone.loggInn(who.email, who.password);
    await phone.trykk('open-inbox');
    await phone.vent('inbox-screen');
    await phone.trykk({ text: name });
    await phone.rull('survey-to-league');
    await phone.trykk('survey-to-league');
    await til(() => !phone.ser('survey-to-league') && phone.tekst().includes(name), Boolean);
    await wait(1500);
    console.log(`  omstart ${round} av ${ROUNDS}: appen sto hele veien (${Math.round((Date.now() - from) / 1000)} s)`);
  }
  check('omstarter der appen sto hele veien', round - 1, ROUNDS);
  console.log(`  ${Math.round((Date.now() - started) / 60000)} minutter`);
} catch (e) {
  check(`stoppet i omstart ${round} av ${ROUNDS}`, e.message, 'ingen stopp');
} finally {
  phone.siste();
}
end();
