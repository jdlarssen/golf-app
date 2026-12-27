// The app never saves an old value over a newer one (PR #3237). Kari has a screen up while the database changes
// behind it, as when she uses another phone. Edit profile, the marker's card, and «Ja, stemmer».
import { cast, check, db, end, must, note, passordFor, telefon, til, wait } from './lib.mjs';
import { tee } from '../lib.mjs';
const { kari, per, anne } = await cast();
const iso = (days = 0) => new Date(Date.now() + days * 86400000).toISOString();
const stableford = { game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo' };
const t = await tee(); const place = { course_id: t.course_id, tee_box_id: t.id, created_by: anne.id };

const profile = async () => must(await db.from('users').select('hcp_index, nickname, handicap_updated_at').eq('id', kari.id).single());
const setProfile = async (values) => must(await db.from('users').update(values).eq('id', kari.id).select('id').single());
const before = await profile();

// Per has delivered 18 fives in a simulator league. Kari is his marker, and is not in the flight.
const name = 'TEST-Gamle-verdier';
const league = must(await db.from('leagues').insert({
  name, season_start: iso(-10).slice(0, 10), season_end: iso(30).slice(0, 10), format: 'stableford', scoring: 'net', standings_model: 'total',
  course_scope: 'multi_course', is_simulator: true, status: 'active', started_at: iso(-10), created_by: anne.id,
}).select('id').single()).id;
must(await db.from('league_players').insert([kari, per].map((u) => ({ league_id: league, user_id: u.id }))).select('user_id'));
const round = must(await db.from('league_rounds').insert({
  league_id: league, sequence: 1, label: 'Runde 1', course_id: t.course_id, tee_box_id: t.id, opens_at: iso(-2), closes_at: iso(5), original_closes_at: iso(5),
}).select('id').single()).id;
const flight = must(await db.from('games').insert({ ...stableford, ...place, name: `${name}-flight`, league_round_id: round, status: 'active', started_at: iso(-1) }).select('id').single()).id;
must(await db.from('game_players').insert({ game_id: flight, user_id: per.id, flight_number: 1, course_handicap: 18, accepted_at: iso(-1) }).select('user_id').single());
must(await db.from('scores').insert(Array.from({ length: 18 }, (_, i) => ({ game_id: flight, user_id: per.id, hole_number: i + 1, strokes: 5, entered_by: per.id, client_updated_at: iso(-1) }))).select('id'));
must(await db.from('game_players').update({ submitted_at: iso(), submitted_by_user_id: per.id, marker_user_id: kari.id }).eq('game_id', flight).eq('user_id', per.id).select('user_id').single());
const card = async () => must(await db.from('game_players').select('approved_at, approved_by_user_id').eq('game_id', flight).eq('user_id', per.id).single());
const strokes = async () => must(await db.from('scores').select('strokes').eq('game_id', flight).eq('user_id', per.id).eq('hole_number', 1).single()).strokes;

// A planned round, for «Ja, stemmer».
const planned = must(await db.from('games').insert({ ...stableford, ...place, name: `${name}-planlagt`, status: 'scheduled', scheduled_tee_off_at: iso(2) }).select('id').single()).id;
must(await db.from('game_players').insert({ game_id: planned, user_id: kari.id, flight_number: 1, accepted_at: iso() }).select('user_id').single());

const phone = telefon();
const press = async (id) => { if (!(await phone.rull(id))) throw new Error(`${id} did not come into view`); await phone.trykk(id); };
/** One part. A part that stops is a red point, and the next one is still tried. */
const part = async (title, run) => {
  try { await run(); } catch (e) { check(`${title}: kjørte til slutt`, e.message, true); phone.bilde(`stopp-${title}`); }
};
try {
  await setProfile({ hcp_index: 18, nickname: null });
  await phone.start();
  await phone.loggInn(kari.email, await passordFor(kari.id));

  await part('A', async () => {
    const field = (want) => til(() => phone.tekstI('edit-profile-hcp'), (text) => text === want, 20);
    const edit = async () => { await phone.trykk('profile-edit-entry'); await phone.vent('edit-profile-hcp'); };
    await phone.trykk('open-profile');
    await phone.vent('profile-screen');
    await edit();
    check('A skjermen er oppe med handicapet fra basen', await field('18'), '18');
    phone.bilde('a1-for');
    await setProfile({ hcp_index: 14 });
    await wait(3000);
    check('A endret i basen: skjermen viser fortsatt det gamle', phone.tekstI('edit-profile-hcp'), '18');
    await phone.tilbake();
    await edit();
    check('A ut av skjermen og tilbake: det nye tallet', await field('14'), '14');
    phone.bilde('a2-ut-og-tilbake');
    await setProfile({ hcp_index: 12 });
    await phone.bortOgTilbake();
    check('A bort med Hjem-knappen og tilbake: skjermen står, med det nye tallet', await field('12'), '12');
    phone.bilde('a3-appen-bort-og-tilbake');
    await setProfile({ hcp_index: 9 });
    await wait(3000);
    check('A endret en gang til, uten å gå ut: skjermen viser det gamle', phone.tekstI('edit-profile-hcp'), '12');
    await phone.skriv('edit-profile-nickname', 'Kalle');
    phone.bilde('a4-for-lagring');
    await press('edit-profile-save');
    await phone.vent('profile-updated-banner', 40);
    await wait(1500);
    phone.bilde('a5-lagret');
    const saved = await profile();
    check('A lagret et annet felt: kallenavnet er i basen', saved.nickname, 'Kalle');
    check('A lagret et annet felt: basen har det nye handicapet', saved.hcp_index, 9);
  });

  await phone.apne();
  await phone.tilHjem();
  await part('B', async () => {
    await press(`marker-queue-${flight}-${per.id}`);
    await phone.vent('marker-screen');
    check('B «Godkjenn» står der', await phone.rull('marker-approve'), true);
    const shows = (total) => til(() => phone.tekstI('marker-card').includes(total), Boolean, 15);
    check('B kortet viser 90 slag', await shows('90'), true);
    phone.bilde('b1-for');
    must(await db.from('scores').update({ strokes: 7, client_updated_at: iso() }).eq('game_id', flight).eq('user_id', per.id).eq('hole_number', 1).select('id').single());
    await wait(3000);
    check('B slaget er endret i basen: kortet viser fortsatt 90', phone.tekstI('marker-card').includes('90'), true);
    await phone.trykk('marker-approve');
    const line = 'Kortet er endret. Se gjennom det, og trykk «Godkjenn» igjen.';
    await til(() => phone.tekst().includes(line), Boolean, 20);
    await phone.rull('marker-action-error');
    check('B første trykk: skjermen sier fra', phone.tekstI('marker-action-error'), line);
    check('B første trykk: kortet viser 92 slag', await shows('92'), true);
    phone.bilde('b2-kortet-er-endret');
    await wait(3000);
    check('B første trykk: ingen godkjenning i basen', (await card()).approved_at, null);
    await press('marker-approve');
    check('B andre trykk: skjermen sier godkjent', Boolean(await phone.vent('marker-state-approved', 40)), true);
    phone.bilde('b3-godkjent');
    const now = await til(card, (c) => c.approved_at, 20);
    check('B andre trykk: godkjenningen er i basen', Boolean(now.approved_at), true);
    check('B godkjent av markøren', now.approved_by_user_id === kari.id, true);
    check('B slaget i basen er det rettede', await strokes(), 7);
  });

  await setProfile({ hcp_index: 18, handicap_updated_at: iso(-40) });
  const old = (await profile()).handicap_updated_at;
  await phone.apne();
  await phone.tilHjem();
  await part('C', async () => {
    await press(`home-ticket-${planned}`);
    await phone.vent('hcp-card-body', 40);
    const says = (n) => til(() => phone.tekstI('hcp-card-body').includes(`Handicapet ditt er ${n}`), Boolean, 20);
    check('C kortet spør om 18', await says(18), true);
    phone.bilde('c1-for');
    await setProfile({ hcp_index: 15 });
    await press('hcp-card-confirm');
    check('C «Ja, stemmer» etter en endring i basen: kortet spør om 15', await says(15), true);
    phone.bilde('c2-det-nye-tallet');
    await wait(2000);
    const first = await profile();
    check('C første trykk: ingenting er lagret', `${first.hcp_index} ${first.handicap_updated_at === old}`, '15 true');
    await press('hcp-card-confirm');
    check('C andre trykk: kortet går bort', await til(() => !phone.ser('hcp-card'), Boolean, 30), true);
    phone.bilde('c3-bekreftet');
    const second = await til(profile, (p) => p.handicap_updated_at !== old, 20);
    check('C andre trykk: basen har 15, bekreftet nå', `${second.hcp_index} ${second.handicap_updated_at !== old}`, '15 true');
  });
  note('handicaparket («Oppdater»), sidepoeng og cup-oppsettet, og lagring uten nett');
} finally {
  phone.siste();
  await setProfile(before);
  must(await db.from('games').update({ status: 'finished', ended_at: iso() }).in('id', [flight, planned]).select('id'));
  must(await db.from('leagues').update({ status: 'finished', finished_at: iso() }).eq('id', league).select('id').single());
  console.log('Kari er satt tilbake, og rundene og ligaen er avsluttet');
}
end();
