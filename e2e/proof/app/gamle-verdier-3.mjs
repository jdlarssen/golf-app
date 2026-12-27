// Old values in the app, part 2: everything but the cup. Friends, league, new round, profile, the marker's card, the
// handicap card and its sheet, and a team the organiser says no to. The database changes while Kari is away.
import { cast, check, db, deler, end, must, note, passordFor, telefon, til, wait } from './lib.mjs';
import { tee } from '../lib.mjs';
const { kari, per, anne, even, nina } = await cast();
const iso = (days = 0) => new Date(Date.now() + days * 86400000).toISOString();
const stamp = Date.now();
const t = await tee(); const place = { course_id: t.course_id, tee_box_id: t.id };
const stableford = { game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo' };

const profile = async () => must(await db.from('users').select('hcp_index, nickname, handicap_updated_at').eq('id', kari.id).single());
const setProfile = async (values) => must(await db.from('users').update(values).eq('id', kari.id).select('id').single());
const before = await profile();
/** Kari has asked Even, or Even has said yes. Kari has played no round with Even, and they share no club. */
const friends = async (yes) => must(await db.from('friendships').update({ status: yes ? 'accepted' : 'pending', responded_at: yes ? iso() : null }).eq('requester_id', kari.id).eq('addressee_id', even.id).select('id').single());

// Per has delivered 18 fives in a simulator league, and Kari is his marker.
const leagueName = `TEST-Liga-${stamp}`;
const league = must(await db.from('leagues').insert({
  name: leagueName, season_start: iso(-10).slice(0, 10), season_end: iso(30).slice(0, 10), format: 'stableford', scoring: 'net', standings_model: 'total',
  course_scope: 'multi_course', is_simulator: true, status: 'active', started_at: iso(-10), created_by: anne.id,
}).select('id').single()).id;
must(await db.from('league_players').insert([kari, per].map((u) => ({ league_id: league, user_id: u.id }))).select('user_id'));
const round = must(await db.from('league_rounds').insert({
  league_id: league, sequence: 1, label: 'Runde 1', ...place, opens_at: iso(-2), closes_at: iso(5), original_closes_at: iso(5),
}).select('id').single()).id;
const flight = must(await db.from('games').insert({ ...stableford, ...place, name: `TEST-flight-${stamp}`, league_round_id: round, status: 'active', started_at: iso(-1), created_by: anne.id }).select('id').single()).id;
must(await db.from('game_players').insert({ game_id: flight, user_id: per.id, flight_number: 1, course_handicap: 18, accepted_at: iso(-1) }).select('user_id').single());
must(await db.from('scores').insert(Array.from({ length: 18 }, (_, i) => ({ game_id: flight, user_id: per.id, hole_number: i + 1, strokes: 5, entered_by: per.id, client_updated_at: iso(-1) }))).select('id'));
must(await db.from('game_players').update({ submitted_at: iso(), submitted_by_user_id: per.id, marker_user_id: kari.id }).eq('game_id', flight).eq('user_id', per.id).select('user_id').single());

// A round Kari arranges, and one where Anne takes teams of two and says yes or no to each.
const planned = must(await db.from('games').insert({ ...stableford, ...place, name: `TEST-planlagt-${stamp}`, status: 'scheduled', scheduled_tee_off_at: iso(2), created_by: kari.id }).select('id').single()).id;
must(await db.from('game_players').insert({ game_id: planned, user_id: kari.id, flight_number: 1, accepted_at: iso() }).select('user_id').single());
const teams = must(await db.from('games').insert({
  ...place, name: `TEST-lag-${stamp}`, status: 'scheduled', scheduled_tee_off_at: iso(4), created_by: anne.id, game_mode: 'texas_scramble',
  mode_config: { kind: 'texas_scramble', team_size: 2, teams_count: 4 }, registration_mode: 'manual_approval', registration_type: 'team',
}).select('id, short_id').single());

const phone = telefon();
const { now, node, find, press, valgt, sier, borte, part } = deler(phone);
const home = async () => { await phone.apne(); await phone.tilHjem(); };
/** The list for adding players, searched for Even, with the keyboard put away. */
const searchEven = async (field) => { await find(field); await phone.skriv(field, 'Even'); await phone.tilbake(); await wait(1000); };

try {
  await setProfile({ hcp_index: 18, nickname: null });
  await friends(false);
  await phone.start();
  await phone.loggInn(kari.email, await passordFor(kari.id));

  await part('1-venner', async () => {
    await phone.trykk('open-profile');
    await press('profile-friends');
    await phone.vent('friends-screen', 40);
    await find(`friends-withdraw-${even.id}`);
    check('1 vennelista: Even har ikke svart', phone.ser(`friends-withdraw-${even.id}`), true);
    phone.bilde('p1-venner-for');
    await phone.bortOgTilbake(() => friends(true));
    check('1 vennelista: Even sa ja mens appen var borte, og venter ikke lenger', await borte(`friends-withdraw-${even.id}`, 'friends-screen'), true);
    await phone.topp();
    check('1 vennelista: Even står blant vennene', await find(`friends-open-${even.id}`), true);
    phone.bilde('p1-venner-etter');
  });

  await part('1-liga', async () => {
    await home();
    await press(`home-league-${league}`);
    check('1 ligaen: navnet fra basen', await sier('league-name', leagueName), leagueName);
    await phone.bortOgTilbake(async () => must(await db.from('leagues').update({ name: `${leagueName}-ny` }).eq('id', league).select('id').single()));
    check('1 ligaen: endret mens appen var borte, det nye navnet står', await sier('league-name', `${leagueName}-ny`), `${leagueName}-ny`);
    phone.bilde('p1-liga');
  });

  await part('8-legg-til', async () => {
    await friends(false);
    await home();
    await phone.lenke(`/runde/${planned}`);
    await phone.vent('game-home-screen', 40);
    const row = `organiser-candidate-${even.id}`;
    await press('organiser-add-toggle');
    // The list may open below the edge of the screen.
    if (!(await find('organiser-candidate-search'))) throw new Error('the list to add a player from did not open');
    await searchEven('organiser-candidate-search');
    check('8 «Legg til spiller»: Even er ikke i lista', phone.ser(row), false);
    phone.bilde('p8-legg-til-for');
    await friends(true);
    await press('organiser-add-toggle');
    await borte('organiser-candidate-search', 'game-home-screen');
    await press('organiser-add-toggle');
    if (!(await find('organiser-candidate-search'))) throw new Error('the list to add a player from did not open again');
    check('8 «Legg til spiller» åpnet igjen: Even er i lista', await til(() => phone.ser(row), Boolean, 25) || await find(row), true);
    phone.bilde('p8-legg-til-etter');
  });

  await part('8-nytt-spill', async () => {
    await friends(false);
    await home();
    await press('home-create-game');
    await phone.vent('create-type-kompis', 40);
    await phone.trykk('create-type-kompis');
    await phone.vent('create-step-format', 40);
    if (!(await find('create-format-stableford'))) { await press('create-format-see-all'); await wait(800); }
    await press('create-format-stableford');
    await press('create-next');
    await phone.vent('create-step-course', 40);
    if (await find(`create-recent-${t.course_id}`)) await phone.trykk(`create-recent-${t.course_id}`);
    else { await press('create-course-search'); await phone.tilbake(); await press(`create-course-${t.course_id}`); }
    await wait(1000);
    if (await find(`create-tee-${t.id}`)) await phone.trykk(`create-tee-${t.id}`);
    phone.bilde('p8-bane-og-tid');
    await press('create-next');
    await phone.vent('create-player-search', 40);
    await searchEven('create-player-search');
    check('8 «Nytt spill»: Even er ikke i lista', `${Boolean(phone.tekstI('create-players-no-match'))} ${phone.ser(`create-player-${even.id}`)}`, 'true false');
    phone.bilde('p8-nytt-spill-for');
    await phone.bortOgTilbake(() => friends(true));
    check('8 «Nytt spill»: Even sa ja mens appen var borte, og er i lista', await til(() => phone.ser(`create-player-${even.id}`), Boolean, 25), true);
    phone.bilde('p8-nytt-spill-etter');
    await phone.trykk(`create-player-${even.id}`);
    check('8 «Nytt spill»: Even er valgt', await valgt(`create-player-${even.id}`), true);
    await phone.bortOgTilbake(() => friends(false));
    await wait(6000);
    check('8 «Nytt spill»: ikke lenger i basens liste, men Even står og er valgt', await valgt(`create-player-${even.id}`), true);
    phone.bilde('p8-nytt-spill-staar');
  });
  await friends(true);

  await part('9-rediger', async () => {
    await home();
    await phone.trykk('open-profile');
    await press('profile-edit-entry');
    await phone.vent('edit-profile-nickname', 40);
    await phone.skriv('edit-profile-nickname', 'Kalle'); await phone.tilbake();
    await phone.nett(false);
    await press('edit-profile-save');
    const text = await til(() => phone.tekstI('edit-profile-error'), Boolean, 40);
    check('9 uten nett: linja om nett står', /nett/i.test(text), true);
    console.log(`  linja: ${text}`);
    phone.bilde('p9-uten-nett');
    // As if the save had arrived, and only the answer was lost.
    await setProfile({ nickname: 'Kalle' });
    await phone.nett(true);
    await phone.bortOgTilbake();
    check('9 lest på nytt: linja er borte', await borte('edit-profile-error', 'edit-profile-save'), true);
    check('9 det som er skrevet, står', await now('edit-profile-nickname'), 'Kalle');
    phone.bilde('p9-linja-borte');
  });

  await part('14-profil', async () => {
    for (const n of [17, 16, 18]) await setProfile({ hcp_index: n });
    await home();
    await phone.trykk('open-profile');
    await phone.vent('profile-screen', 40);
    const shows = () => `${phone.tekst().toLowerCase().includes('prøveklubben')} ${phone.ser('profile-hcp-curve')}`;
    check('14 med nett: klubben og kurven står', await til(shows, (s) => s === 'true true', 25), 'true true');
    phone.bilde('p14-med-nett');
    await phone.nett(false);
    await phone.bortOgTilbake();
    await wait(12000);
    check('14 uten nett, bort og tilbake: klubben og kurven står (kontroll)', await til(shows, (s) => s === 'true true', 5), 'true true');
    phone.bilde('p14-uten-nett');
    await phone.nett(true);
  });

  await part('10-kortet', async () => {
    await home();
    await press(`marker-queue-${flight}-${per.id}`);
    await phone.vent('marker-screen', 40);
    const line = 'Kortet er endret. Se gjennom det, og trykk «Godkjenn» igjen.';
    const total = (n) => til(() => phone.tekstI('marker-card').includes(n), Boolean, 20);
    check('10 kortet viser 90 slag', await total('90'), true);
    await find('marker-approve');
    check('10 ingen beskjed ennå', phone.ser('marker-action-error'), false);
    phone.bilde('p10-kort-for');
    await phone.bortOgTilbake(async () => must(await db.from('scores').update({ strokes: 7, client_updated_at: iso() }).eq('game_id', flight).eq('user_id', per.id).eq('hole_number', 1).select('id').single()));
    await til(() => phone.ser('marker-action-error'), Boolean, 25);
    await find('marker-action-error');
    check('10 et slag endret mens appen var borte: beskjeden, ordrett', await sier('marker-action-error', line), line);
    phone.bilde('p10-kort-beskjeden');
    await phone.topp();
    check('10 kortet viser 92 slag', await total('92'), true);
    const card = async () => must(await db.from('game_players').select('approved_at').eq('game_id', flight).eq('user_id', per.id).single()).approved_at;
    check('10 basen: ikke godkjent', await card(), null);
    await phone.nett(false);
    await press('marker-approve');
    const off = 'Du er uten nett. Prøv igjen når nettet er tilbake.';
    await til(() => phone.tekst().includes(off), Boolean, 40);
    await find('marker-action-error');
    check('10 uten nett: linja om nett står', await now('marker-action-error'), off);
    phone.bilde('p10-kort-uten-nett');
    await phone.nett(true);
    await phone.bortOgTilbake();
    check('10 lest på nytt med nett: linja er borte', await borte('marker-action-error', 'marker-approve'), true);
    phone.bilde('p10-kort-linja-borte');
    check('10 basen: fortsatt ikke godkjent', await card(), null);
  });

  await part('11-ja-stemmer', async () => {
    await setProfile({ hcp_index: 18, handicap_updated_at: iso(-40) });
    await home();
    await phone.lenke(`/runde/${planned}`);
    await phone.vent('hcp-card-body', 40);
    check('11 kortet spør om 18', await til(() => phone.tekstI('hcp-card-body').includes('Handicapet ditt er 18'), Boolean, 20), true);
    phone.bilde('p11-for');
    await setProfile({ hcp_index: 15, handicap_updated_at: iso() });
    const stored = (await profile()).handicap_updated_at;
    // The box carries its line for the screen reader too, so the words inside it are read twice. The box alone is read.
    const receipt = () => node('hcp-receipt')?.text ?? '';
    await press('hcp-card-confirm');
    check('11 tallet er endret et annet sted: det nye står der kortet sto, ordrett', await til(receipt, (s) => s === 'Handicapet ditt er nå 15,0.', 30), 'Handicapet ditt er nå 15,0.');
    phone.bilde('p11-det-nye-tallet');
    await wait(2000);
    const after = await profile();
    check('11 basen: tallet og tidspunktet er de samme som før trykket', `${after.hcp_index} ${after.handicap_updated_at === stored}`, '15 true');
  });

  await part('16-arket', async () => {
    await setProfile({ hcp_index: 18, handicap_updated_at: iso(-40) });
    await home();
    await phone.lenke(`/runde/${planned}`);
    await phone.vent('hcp-card-body', 40);
    await press('hcp-card-update');
    await phone.vent('hcp-ruler-scroll', 20);
    const number = () => now('hcp-sheet-number');
    check('16 arket viser 18,0', await sier('hcp-sheet-number', '18,0'), '18,0');
    const r = node('hcp-ruler-scroll');
    phone.shell(`input swipe ${r.x + 150} ${r.y} ${r.x - 150} ${r.y} 900`);
    await wait(2500);
    const mine = await number();
    check('16 linjalen er dratt: et annet tall står', mine !== '18,0' && /^\d+,\d$/.test(mine), true);
    console.log(`  dratt til ${mine}`);
    phone.bilde('p16-dratt');
    await phone.bortOgTilbake(() => setProfile({ hcp_index: 13 }));
    await wait(5000);
    check('16 endret i basen mens arket var oppe: spillerens tall står (kontroll)', await number(), mine);
    phone.bilde('p16-spillerens-tall-staar');
    const write = async (n) => {
      await phone.trykk('hcp-sheet-type');
      await phone.vent('hcp-sheet-field');
      phone.shell(`input keyevent 123 ${'67 '.repeat(8)}`);
      phone.shell(`input text '${n}'`);
      await wait(600);
      await phone.tilbake();
    };
    await write('13');
    check('16 tilbake på tallet i basen', await sier('hcp-sheet-number', '13,0'), '13,0');
    await phone.bortOgTilbake(() => setProfile({ hcp_index: 11 }));
    check('16 endret i basen igjen: arket følger', await sier('hcp-sheet-number', '11,0'), '11,0');
    phone.bilde('p16-arket-folger');
    check('16 basen: ingenting er lagret fra arket', (await profile()).hcp_index, 11);
  });

  await part('laget', async () => {
    await home();
    await phone.lenke(`/pamelding/${teams.short_id}`);
    await phone.vent('team-form', 40);
    await find('team-form-search');
    await phone.skriv('team-form-search', 'Nina'); await phone.tilbake();
    await press(`team-form-friend-${nina.id}`);
    await wait(1500);
    await phone.trykk('team-form-submit');
    check('laget: «Laget er sendt til arrangøren» står', await til(() => phone.tekstI('team-sent-title'), Boolean, 40), 'Laget er sendt til arrangøren');
    phone.bilde('laget-sendt');
    await phone.trykk('team-sent-see-team');
    await phone.vent('team-page-title', 40);
    const rows = must(await db.from('game_registration_requests').update({ status: 'rejected', decided_at: iso(), decided_by_user_id: anne.id }).eq('game_id', teams.id).select('id'));
    check('laget: arrangøren sier nei til begge', rows.length, 2);
    await phone.tilbake();
    check('laget: etter nei står lagskjemaet, og beskjeden er borte', await borte('team-sent', 'team-form', 30), true);
    phone.bilde('laget-etter-nei');
  });

  console.log('«Kontroll» betyr at steget også er grønt på koden før rettelsen');
  note('(bare kontroll, eller ikke noe steg) klubben eller kurven som ikke kan leses mens resten kan (14), og at linjalen ikke byttes mens spilleren drar den (16, første halvdel)');
  note('VoiceOver (15), en endring i basen akkurat mens fingeren ligger på linjalen (16), et eldre svar som kommer etter et nyere (1), og et tall som er dratt, ikke skrevet, tilbake til det lagrede (16)');
} finally {
  phone.siste();
  await setProfile(before);
  await friends(true);
  must(await db.from('games').update({ status: 'finished', ended_at: iso() }).in('id', [flight, planned, teams.id]).select('id'));
  must(await db.from('leagues').update({ status: 'finished', finished_at: iso() }).eq('id', league).select('id').single());
  console.log('Kari og vennskapet er satt tilbake, og rundene og ligaen er avsluttet');
}
end();
