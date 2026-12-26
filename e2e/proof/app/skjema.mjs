// The questionnaire in the app (#3044, part 2). Tuva: it opens by itself once, «Ikke nå», back from the
// inbox, twelve questions, no network when the answers are sent, then the receipt. Jon: it waits while a
// round is under way and comes when the round is over; then the same form dark, large and small.
import { cast, check, db, end, finish, must, note, passordFor, runde, telefon, til, wait } from './lib.mjs';
const who = await cast();
const { tuva, jon, anne } = who;
const iso = (days = 0) => new Date(Date.now() + days * 86400000).toISOString();
const name = 'TEST-Skjema-app';
const league = must(await db.from('leagues').insert({
  name, season_start: iso(-30).slice(0, 10), season_end: iso(-1).slice(0, 10), format: 'stroke', scoring: 'net', standings_model: 'total',
  course_scope: 'multi_course', status: 'finished', finished_at: iso(), created_by: anne.id,
}).select('id').single()).id;
must(await db.from('league_players').insert([tuva, jon].map((u) => ({ league_id: league, user_id: u.id }))).select('user_id'));
note('utsendingen fra adminsiden: varslene er lagt rett i basen (nettleserprøven trykker på knappen)');
const closes_at = iso(14);
must(await db.from('league_surveys').insert({ league_id: league, question_set: 'league-v1', opened_at: iso(), closes_at }).select('league_id').single());
must(await db.from('notifications').insert([tuva, jon].map((u) => ({ user_id: u.id, kind: 'league_survey', payload: { league_id: league, league_name: name, closes_at, reminder: false } }))).select('id'));
const round = await runde('App-skjema', [jon], anne);

const notice = async (u) => must(await db.from('notifications').select('read_at, payload').eq('user_id', u.id).eq('kind', 'league_survey').eq('payload->>league_id', league).single());
const answered = async () => must(await db.from('league_survey_receipts').select('user_id').eq('league_id', league)).map((r) => r.user_id).join();
const phone = telefon();
const at = (n) => til(() => phone.tekstI('survey-progress'), (text) => text === `Spørsmål ${n} av 12`, 15);
const press = async (id) => { await phone.rull(id); await phone.trykk(id); };
const fromInbox = async () => {
  await phone.trykk('open-inbox');
  await phone.vent('inbox-screen');
  await phone.trykk({ text: name });
  await phone.vent('survey-form');
};
try {
  // 1. Opens by itself, «Ikke nå», and not again.
  await phone.start();
  await phone.loggInn(tuva.email, await passordFor(tuva.id), ['survey-form']);
  await phone.vent('survey-form', 30);
  check('skjemaet åpnet seg selv fra Hjem', await at(1), 'Spørsmål 1 av 12');
  await wait(1000);
  phone.bilde('1-apnet-seg-selv');
  check('«Ikke nå» står der', await phone.rull('survey-not-now'), true);
  check('linja under sier hvor skjemaet ligger', (await phone.rull('survey-not-now-hint')) && phone.tekstI('survey-not-now-hint').includes('innboksen i Tørny'), true);
  check('basen husker at det har vært åpent', Boolean((await notice(tuva)).payload.shown_at), true);
  await press('survey-not-now');
  await phone.vent('home-date');
  check('«Ikke nå» går til Hjem', phone.ser('survey-form'), false);
  await phone.apne();
  await phone.tilHjem('', ['survey-form']);
  await wait(8000);
  check('appen åpnet en gang til: Hjem står', phone.ser('home-date') && !phone.ser('survey-form'), true);
  check('varselet er fortsatt ulest', (await notice(tuva)).read_at, null);

  // 2. From the inbox, through the twelve questions.
  await fromInbox();
  check('åpnet fra innboksen: ingen «Ikke nå»', await phone.rull('survey-not-now', 3), false);
  await press('survey-forward');
  await phone.vent('survey-error');
  check('uten svar på det første: skjemaet blir stående', await at(1), 'Spørsmål 1 av 12');
  phone.bilde('2-maa-besvares');
  await press('survey-option-5');
  await press('survey-forward');
  await at(2);
  await phone.skriv('survey-text', 'Kampene-var-fine');
  phone.bilde('3-tekst');
  await press('survey-forward');
  check('spørsmål 3', await at(3), 'Spørsmål 3 av 12');
  await phone.tilbake();
  check('tilbakeknappen på telefonen går ett spørsmål tilbake', await at(2), 'Spørsmål 2 av 12');
  check('teksten står der fortsatt', phone.tekstI('survey-text').includes('Kampene-var-fine'), true);
  for (let n = 3; n <= 12; n++) {
    await press('survey-forward');
    if ((await at(n)) !== `Spørsmål ${n} av 12`) throw new Error(`Question ${n} did not come`);
    if (n === 11) { await press('survey-option-10'); phone.bilde('4-skala-til-10'); }
  }
  await press('survey-option-android');

  // 3. No network when the answers are sent: they stay, and nothing is stored. Then with network.
  await phone.nett(false);
  await press('survey-forward');
  await phone.vent('survey-error', 40);
  check('uten nett: skjermen sier fra', phone.tekstI('survey-error'), 'Vi fikk ikke bekreftet at svarene ble lagret. Prøv igjen.');
  check('uten nett: spørsmålet står', await at(12), 'Spørsmål 12 av 12');
  phone.bilde('5-uten-nett');
  check('uten nett: ingen svar i basen', await answered(), '');
  await phone.nett(true);
  await wait(3000);
  await press('survey-forward');
  await phone.vent('survey-receipt', 40);
  phone.bilde('6-kvittering');
  check('kvitteringen', phone.tekst().includes('Takk for svarene!'), true);
  check('ett svar i basen', await answered(), tuva.id);
  const [row, ...more] = must(await db.from('league_survey_answers').select('answers').eq('league_id', league));
  check('svarene er de som ble gitt', [row.answers.league_satisfaction, row.answers.league_best, row.answers.recommend, row.answers.platform, more.length].join(), '5,Kampene-var-fine,10,android,0');
  check('varselet er lest', Boolean((await til(() => notice(tuva), (n) => n.read_at)).read_at), true);
  await phone.trykk('survey-to-league');
  check('«Til ligaen» går til ligaen', await til(() => !phone.ser('survey-receipt') && phone.tekst().includes(name), Boolean), true);
  await wait(1500);
  check('ligasiden spør ikke en gang til', phone.ser('league-survey-card'), false);
  phone.bilde('7-ligasiden');

  // 4. A round is under way: it waits. When the round is over, it comes.
  await phone.start();
  await phone.loggInn(jon.email, await passordFor(jon.id), ['survey-form']);
  await wait(8000);
  check('runde i gang: Hjem står', phone.ser('home-date') && !phone.ser('survey-form'), true);
  check('runde i gang: åpningen er ikke brukt', Boolean((await notice(jon)).payload.shown_at), false);
  await finish(round);
  await phone.apne();
  await phone.tilHjem('', ['survey-form']);
  await phone.vent('survey-form', 30);
  check('runden er ferdig: skjemaet åpner seg', await at(1), 'Spørsmål 1 av 12');

  // 5. The first two questions as other phones show them.
  for (const [kind, how] of [['8-morkt', { mork: true }], ['9-stor-skrift', { skrift: 2 }], ['10-liten-skjerm', { liten: true }]]) {
    await phone.skjerm(how);
    await phone.apne();
    await phone.tilHjem();
    await fromInbox();
    await wait(1000);
    phone.bilde(`${kind}-1`);
    await press('survey-option-4');
    phone.bilde(`${kind}-2`);
    check(`${kind}: «Neste» kan rulles opp over telefonens knapper`, await phone.rull('survey-forward'), true);
    phone.bilde(`${kind}-3-neste`);
    await press('survey-forward');
    check(`${kind}: spørsmål 2 kommer`, await at(2), 'Spørsmål 2 av 12');
    await phone.rull('survey-forward');
    phone.bilde(`${kind}-4`);
  }
} finally {
  phone.siste();
  must(await db.from('games').update({ status: 'finished', ended_at: iso() }).eq('id', round).neq('status', 'finished').select('id'));
  must(await db.from('league_surveys').update({ closes_at: iso() }).eq('league_id', league).select('league_id'));
  console.log('skjemaet er stengt, og runden er avsluttet');
}
end();
