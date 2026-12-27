// Old values in the app, part 2: the cup. Kari arranges two cups, and the database changes while she is away
// with the phone's Home button, as when somebody else arranges with her. One part per point in the PR text.
import { cast, check, db, deler, end, must, note, passordFor, telefon, til, wait } from './lib.mjs';
import { tee } from '../lib.mjs';
const { kari, ola, per, jon, nina, selma, tuva, anne } = await cast();
const iso = (days = 0) => new Date(Date.now() + days * 86400000).toISOString();
const t = await tee(); const place = { course_id: t.course_id, tee_box_id: t.id };
const stamp = Date.now();

const cup = async (name, values = {}) => must(await db.from('tournaments').insert({
  name, team_1_name: 'Furu', team_2_name: 'Gran', status: 'active', started_at: iso(-1), created_by: kari.id, planned_match_count: 4, ...values,
}).select('id').single()).id;
const setCup = async (id, values) => must(await db.from('tournaments').update(values).eq('id', id).select('id').single());
const getCup = async (id) => must(await db.from('tournaments').select('name, status, planned_match_count').eq('id', id).single());
const join = async (id, rows) => must(await db.from('tournament_participants').insert(rows.map(([u, team, captain = false]) => ({ tournament_id: id, user_id: u.id, team_number: team, is_captain: captain }))).select('user_id'));
const setTeam = async (id, u, team) => must(await db.from('tournament_participants').update({ team_number: team }).eq('tournament_id', id).eq('user_id', u.id).select('user_id').single());
const teamOf = async (id, u) => must(await db.from('tournament_participants').select('team_number').eq('tournament_id', id).eq('user_id', u.id).single()).team_number;

// Cup A is under way, with two matches that have not started. Kari, Ola and Per meet Jon and Nina.
const nameA = `TEST-Cup-A-${stamp}`;
const a = await cup(nameA);
await join(a, [[kari, 1], [ola, 1, true], [per, 1], [jon, 2, true], [nina, 2]]);
const match = async (label, one, two) => {
  const id = must(await db.from('games').insert({
    ...place, name: `TEST-${label}-${stamp}`, status: 'scheduled', scheduled_tee_off_at: iso(3), created_by: kari.id, tournament_id: a, tournament_match_label: label,
    game_mode: 'fourball_matchplay', mode_config: { kind: 'fourball_matchplay', team_size: 2, teams_count: 2 }, registration_mode: 'invite_only', registration_type: 'solo', hcp_allowance_pct: 100,
  }).select('id').single()).id;
  must(await db.from('game_players').insert([...one.map((u) => [u, 1]), ...two.map((u) => [u, 2])].map(([u, team]) => ({ game_id: id, user_id: u.id, team_number: team, flight_number: 1, course_handicap: 18, accepted_at: iso() }))).select('user_id'));
  return id;
};
const m1 = await match('Kamp 1', [ola, per], [jon, nina]);
const m2 = await match('Kamp 2', [ola, kari], [jon, nina]);
const award = async (kind, hole) => must(await db.from('tournament_side_awards').insert({ tournament_id: a, kind, hole_number: hole, points: 1 }).select('id').single()).id;
const w1 = await award('ctp', 3); const w2 = await award('ld', 7);
const setWinner = async (id, u) => must(await db.from('tournament_side_awards').update({ winner_user_id: u.id }).eq('id', id).select('id').single());
const winner = async (id) => must(await db.from('tournament_side_awards').select('winner_user_id').eq('id', id).single()).winner_user_id;
const who = (id) => ({ [ola.id]: 'Ola', [per.id]: 'Per' })[id] ?? String(id);

// Cup B is being set up. Home shows no drafts, so it is `active` while Kari finds her way to it.
const nameB = `TEST-Cup-B-${stamp}`;
const b = await cup(nameB);
await join(b, [[ola, 1, true], [per, 1], [jon, 2, true], [nina, 2]]);
must(await db.from('tournament_plans').insert({ tournament_id: b, course_id: t.course_id, tee_box_id: t.id, preset_id: 'tilpasset', custom_sessions: ['singles_matchplay'], strategy: 'handicap' }).select('id').single());
const session = must(await db.from('cup_lineup_sessions').insert({ tournament_id: b, session_index: 0, format: 'singles_matchplay', slot_count: 1, created_by: kari.id }).select('id').single()).id;

// A round Kari is not in. Its link opens a page on top of the one she has up.
const other = must(await db.from('games').insert({
  ...place, name: `TEST-Aapen-${stamp}`, status: 'scheduled', scheduled_tee_off_at: iso(4), created_by: anne.id, game_mode: 'stableford',
  mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'manual_approval', registration_type: 'solo',
}).select('id, short_id').single());

const phone = telefon();
const { now, node, find, press, valgt, sier, borte, part } = deler(phone);
const needsNet = 'Du trenger nett for å gjøre dette. Sjekk nettet og prøv igjen.';
/** From a fresh start to a cup. A draft gets its status back while the app is away, and the doors come. */
const toCup = async (id, draft = false) => {
  if (draft) await setCup(id, { status: 'active' });
  await phone.apne();
  await phone.tilHjem();
  await press(`home-cup-${id}`);
  await phone.vent('cup-screen', 40);
  if (!draft) return;
  await phone.bortOgTilbake(() => setCup(id, { status: 'draft' }));
  await phone.vent('cup-open-setup', 30);
};
const mode = async (id) => must(await db.from('games').select('mode_config').eq('id', id).single()).mode_config;

try {
  await phone.start();
  await phone.loggInn(kari.email, await passordFor(kari.id));

  await part('1-cup', async () => {
    await toCup(a);
    check('1 cupen: navnet fra basen', await sier('cup-name', nameA), nameA);
    phone.bilde('p1-cup-for');
    await phone.bortOgTilbake(() => setCup(a, { name: `${nameA}-ny` }));
    check('1 cupen: endret mens appen var borte, det nye navnet står', await sier('cup-name', `${nameA}-ny`), `${nameA}-ny`);
    phone.bilde('p1-cup-etter');
    await press('cup-open-manage');
    await phone.vent('cup-manage-name', 40);
    await phone.bortOgTilbake(() => setCup(a, { name: `${nameA}-to` }));
    check('1 «Styr cupen»: endret mens appen var borte, det nye navnet står', await sier('cup-manage-name', `${nameA}-to`), `${nameA}-to`);
    phone.bilde('p1-styr-cupen');
    await phone.tilbake();
    check('1 cupen lå under, og får fokus igjen: det nye navnet står', await sier('cup-name', `${nameA}-to`), `${nameA}-to`);
  });

  await part('4-trekk', async () => {
    await toCup(a);
    await press('cup-open-manage');
    await press(`cup-manage-withdraw-${ola.id}`);
    await phone.vent('cup-withdraw-screen', 40);
    const yes = (id) => `cup-withdraw-choice-yes-${id}`; const no = (id) => `cup-withdraw-choice-no-${id}`;
    await press(yes(m1));
    check('4 kamp 1: arrangøren velger at makkeren spiller alene', await valgt(yes(m1)), true);
    await find(no(m2));
    check('4 kamp 2: urørt, «nei» står fra basen', await valgt(no(m2)), true);
    phone.bilde('p4-for');
    await phone.lenke(`/pamelding/${other.short_id}`);
    await phone.vent('round-invite-screen', 40);
    must(await db.from('games').update({ mode_config: { ...(await mode(m2)), withdrawal_play_on: true } }).eq('id', m2).select('id').single());
    await phone.tilbake();
    await phone.vent('cup-withdraw-screen', 30);
    await find(yes(m2));
    check('4 en annen svarte «ja» i kamp 2: skjermen følger basen', await valgt(yes(m2)), true);
    await phone.topp(); await find(yes(m1));
    check('4 kamp 1: arrangørens eget valg står', await valgt(yes(m1)), true);
    phone.bilde('p4-etter-ny-henting');
    await phone.nett(false);
    await press('cup-withdraw-submit');
    await wait(2500); await phone.topp();
    check('4 uten nett: trekket feiler, og skjermen sier det', Boolean(await til(() => phone.tekstI('cup-withdraw-error'), Boolean, 40)), true);
    await find(yes(m1));
    check('4 rett etter feilen, uten nett: valget i kamp 1 står (kontroll)', await valgt(yes(m1)), true);
    await find(yes(m2));
    check('4 rett etter feilen, uten nett: kamp 2 er som før (kontroll)', await valgt(yes(m2)), true);
    phone.bilde('p4-etter-feil');
    // Offline nothing is read, so nothing could be drawn over the choice. The reading that can do it comes with
    // the network. The other match is changed first, so the screen itself shows that the reading arrived.
    await phone.nett(true);
    await phone.lenke(`/pamelding/${other.short_id}`);
    await phone.vent('round-invite-screen', 40);
    must(await db.from('games').update({ mode_config: { ...(await mode(m2)), withdrawal_play_on: false } }).eq('id', m2).select('id').single());
    await phone.tilbake();
    await phone.vent('cup-withdraw-screen', 30);
    await find(no(m2));
    check('4 lest på nytt med nett etter feilen: kamp 2 følger basen', await valgt(no(m2)), true);
    await phone.topp(); await find(yes(m1));
    check('4 lest på nytt med nett etter feilen: arrangørens valg i kamp 1 står', await valgt(yes(m1)), true);
    phone.bilde('p4-lest-etter-feil');
    await press('cup-withdraw-submit');
    check('4 med nett: trekket går, og «Styr cupen» står', Boolean(await phone.vent('cup-manage-screen', 60)), true);
    const row = must(await db.from('game_players').select('withdrawn_at').eq('game_id', m1).eq('user_id', ola.id).single());
    check('4 basen: trukket, «ja» i kamp 1 og «nei» i kamp 2', `${Boolean(row.withdrawn_at)} ${(await mode(m1)).withdrawal_play_on} ${(await mode(m2)).withdrawal_play_on}`, 'true true false');
  });

  await part('12-sidepoeng', async () => {
    await toCup(a);
    await press('cup-open-manage');
    await press('cup-manage-open-side-awards');
    await phone.vent('cup-side-awards-screen', 40);
    const line = 'En annen har endret sidepoenget, og valget ditt er ikke lagret. Gjør det på nytt hvis du vil bruke det.';
    const option = (id, u) => `side-award-option-${id}-${u.id}`;
    await press(option(w1, ola));
    check('12 Ola er valgt, ikke lagret', await valgt(option(w1, ola)), true);
    await setWinner(w1, per);
    await press(`side-award-register-${w1}`);
    await til(() => phone.ser(`side-award-error-${w1}`), Boolean, 25);
    await find(`side-award-error-${w1}`);
    check('12 «Registrer» stopper og sier hvorfor, ordrett', await now(`side-award-error-${w1}`), line);
    phone.bilde('p12-beskjeden');
    await phone.topp(); await find(option(w1, per));
    check('12 det nye fra basen står valgt', await valgt(option(w1, per)), true);
    phone.bilde('p12-det-nye');
    check('12 basen: den andres vinner står', who(await winner(w1)), 'Per');
    await press(option(w1, ola));
    await press(`side-award-register-${w1}`);
    check('12 valgt på nytt: lagret', Boolean(await til(() => phone.ser(`side-award-saved-${w1}`), Boolean, 30)), true);
    check('12 basen: valget er lagret', who(await winner(w1)), 'Ola');
    await press(option(w2, per));
    await phone.bortOgTilbake(() => setWinner(w2, ola));
    await wait(4000);
    check('12 endret mens appen var borte: valget som ikke er lagret, står', await valgt(option(w2, per)), true);
    await press(`side-award-register-${w2}`);
    await til(() => phone.ser(`side-award-error-${w2}`), Boolean, 25);
    await find(`side-award-error-${w2}`);
    check('12 «Registrer» stopper også da, ordrett', await now(`side-award-error-${w2}`), line);
    phone.bilde('p12-valg-som-ikke-er-lagret');
    check('12 basen: den andres vinner står fortsatt', who(await winner(w2)), 'Ola');
  });

  await part('3-avslutt', async () => {
    for (const id of [w1, w2]) await setWinner(id, ola);
    await toCup(a);
    await press('cup-open-manage');
    await press('cup-manage-open-finish');
    await phone.vent('cup-finish-name', 40);
    await phone.bortOgTilbake(() => setCup(a, { name: `${nameA}-tre` }));
    check('3 endret mens appen var borte: det nye navnet står', await sier('cup-finish-name', `${nameA}-tre`), `${nameA}-tre`);
    await find('cup-finish-submit');
    check('3 med nett: «Avslutt» kan trykkes', await til(() => node('cup-finish-submit')?.enabled, Boolean, 15), true);
    await phone.nett(false);
    await phone.bortOgTilbake();
    await wait(12000);
    await find('cup-finish-submit');
    check('3 våknet uten nett: «Avslutt» kan fortsatt trykkes', node('cup-finish-submit')?.enabled, true);
    await phone.topp();
    check('3 våknet uten nett: ingen linje om gamle tall', `${phone.ser('cup-finish-name')} ${phone.ser('cup-finish-stale')}`, 'true false');
    phone.bilde('p3-uten-nett');
    await phone.nett(true);
    await press('cup-finish-submit');
    const done = await til(() => getCup(a), (c) => c.status === 'finished', 60);
    check('3 trykket går når nettet er tilbake: cupen er avsluttet i basen', done.status, 'finished');
    check('3 skjermen: cupen står med kvitteringen', Boolean(await phone.vent('cup-notice', 40)), true);
    phone.bilde('p3-avsluttet');
  });

  await part('2-spillerliste', async () => {
    await toCup(b, true);
    await press('cup-open-players');
    await phone.vent('cup-participants-screen', 40);
    check('1 cupens spillerliste: fire spillere', /\b4\b/.test(await now('cup-players-count')), true);
    await phone.bortOgTilbake(() => join(b, [[selma, null]]));
    check('1 cupens spillerliste: Selma kom til mens appen var borte', Boolean(await til(() => phone.ser(`cup-player-${selma.id}`), Boolean, 25)), true);
    phone.bilde('p1-spillerlista');

    // The sheet for a player.
    await press(`cup-player-${per.id}`);
    await phone.vent('cup-player-sheet');
    await phone.trykk('cup-player-team-2');
    check('2 arket: Gran er valgt', await valgt('cup-player-team-2'), true);
    await phone.nett(false);
    await phone.bortOgTilbake();
    await wait(8000);
    check('2 arket uten nett: valget står når appen er tilbake', await valgt('cup-player-team-2'), true);
    await phone.trykk('cup-player-save');
    check('2 arket uten nett: lagringen feiler, og arket sier det', Boolean(await til(() => phone.tekstI('cup-player-error'), Boolean, 40)), true);
    check('2 arket: valget står etter feilen', await valgt('cup-player-team-2'), true);
    phone.bilde('p2-arket-etter-feil');
    check('2 arket: basen er urørt', await teamOf(b, per), 1);
    await phone.nett(true);
    await til(() => node('cup-player-save')?.enabled, Boolean, 20);
    check('2 arket: valget står når nettet er tilbake', await valgt('cup-player-team-2'), true);
    await phone.trykk('cup-player-save');
    check('2 arket med nett: laget er lagret i basen', await til(() => teamOf(b, per), (n) => n === 2, 40), 2);
    await setTeam(b, per, 1);

    // The guest.
    const guests = async () => must(await db.from('tournament_participants').select('users!tournament_participants_user_id_fkey(name, is_guest)').eq('tournament_id', b)).filter((r) => r.users?.is_guest).map((r) => r.users.name).join(',');
    await borte('cup-player-sheet', 'cup-participants-screen');
    await find('cup-guest-name');
    await phone.skriv('cup-guest-name', 'Gjesten'); await phone.tilbake();
    await find('cup-guest-hcp');
    await phone.skriv('cup-guest-hcp', '12'); await phone.tilbake();
    const typed = async () => { await find('cup-guest-name'); return `${await now('cup-guest-name')} ${await now('cup-guest-hcp')}`; };
    check('2 gjesten er skrevet', await typed(), 'Gjesten 12');
    await phone.nett(false);
    await phone.bortOgTilbake();
    await wait(8000);
    await phone.tastaturNed();
    check('2 gjesten uten nett: teksten står når appen er tilbake', await typed(), 'Gjesten 12');
    await press('cup-guest-submit');
    await til(() => phone.ser('cup-guest-locked') || phone.ser('cup-guest-error'), Boolean, 40);
    check('2 gjesten uten nett: teksten står etter feilen', await typed(), 'Gjesten 12');
    await find('cup-guest-retry');
    // The box has no margin of its own, so the line is looked for on the screen, right above the box's button.
    const why = 'Hent lista på nytt først.';
    const lines = () => { const all = phone.nodes().filter((n) => n.seen); return { box: all.find((n) => n.id === 'cup-guest-locked'), button: all.find((n) => n.id === 'cup-guest-retry'), line: all.find((n) => n.text === why) }; };
    const { box, button, line } = await til(lines, (l) => Boolean(l.box && l.button && l.line), 25);
    const at = (n) => (n ? `${n.x1},${n.y1},${n.x2},${n.y2}` : 'ikke lest');
    console.log(`  boksen ${at(box)} · setningen ${at(line)} · knappen ${at(button)}`);
    check('2 skjemaet sier at lista må hentes først, rett over «Prøv igjen»', Boolean(line && button && line.y2 <= button.y1 && button.y1 - line.y2 < 60), true);
    await find('cup-guest-submit');
    check('2 «Legg til gjest» er låst', node('cup-guest-submit')?.enabled, false);
    phone.bilde('p2-gjest-laast');
    await press('cup-guest-retry');
    await wait(6000);
    await find('cup-guest-submit');
    check('2 «Prøv igjen» finnes, og skjemaet er fortsatt låst uten nett (kontroll: sier ikke at knappen virker)', node('cup-guest-submit')?.enabled, false);
    await phone.nett(true);
    const alone = Boolean(await til(() => node('cup-guest-submit')?.enabled, Boolean, 15));
    if (!alone) await press('cup-guest-retry');
    console.log(`  «Prøv igjen» med nett: ${alone ? 'trengtes ikke, appen hentet lista selv da nettet kom' : 'måtte trykkes'}`);
    await find('cup-guest-submit');
    check('2 lista er hentet: «Legg til gjest» er åpen igjen', await til(() => node('cup-guest-submit')?.enabled, Boolean, 25), true);
    check('2 lista er hentet: teksten står', await typed(), 'Gjesten 12');
    check('2 basen har ingen gjest ennå', await guests(), '');
    phone.bilde('p2-gjest-aapen');
    await press('cup-guest-submit');
    check('2 gjesten står i basen én gang', await til(guests, Boolean, 40), 'Gjesten');
    await wait(1500); phone.bilde('p2-gjest-lagt-til');
  });

  await part('5-fordel', async () => {
    await toCup(b, true);
    await press('cup-open-generate');
    await phone.vent('cup-generate-screen', 40);
    const at = (u, side) => `cup-generate-assign-${u.id}-${side}`;
    const on = async (u, side) => { await phone.topp(); await find(at(u, side)); return valgt(at(u, side)); };
    check('5 før: Per står på Furu', await on(per, 'team1'), true);
    await press(at(ola, 'team2'));
    check('5 arrangøren flytter Ola til Gran', await valgt(at(ola, 'team2')), true);
    phone.bilde('p5-for');
    await phone.bortOgTilbake(() => setTeam(b, per, 2));
    check('5 en annen flyttet Per: skjermen følger basen', await on(per, 'team2'), true);
    check('5 Ola står der arrangøren satte hen', await on(ola, 'team2'), true);
    phone.bilde('p5-etter');
    await phone.bortOgTilbake(() => setTeam(b, per, 1));
    check('5 Per er flyttet tilbake i basen: skjermen følger', await on(per, 'team1'), true);
    await press('cup-generate-next');
    await til(() => phone.tekstI('cup-generate-progress'), Boolean, 20);
    const proposal = () => phone.nodes().filter((n) => n.seen && n.text && !n.app?.includes('systemui')).map((n) => n.text).join('|');
    await wait(1500);
    const first = proposal();
    phone.bilde('p5-forslaget');
    await phone.bortOgTilbake(() => join(b, [[tuva, 1]]));
    await wait(6000);
    check('5 forslaget står på skjermen', first.includes('Steg 2 av 2'), true);
    check('5 forslaget: det samme når appen er tilbake (kontroll, appen henter ikke her)', proposal() === first && first !== '', true);
  });

  await part('6-uttaket', async () => {
    await setCup(b, { planned_match_count: 4 });
    await toCup(b, true);
    await press('cup-open-lineup');
    await phone.vent('cup-lineup-screen', 40);
    const field = 'cup-lineup-planned-input'; const error = 'cup-lineup-planned-error';
    const line = 'En annen har endret antallet, og tallet ditt er ikke lagret. Skriv det på nytt hvis du vil bruke det.';
    const write = async (n) => { await find(field); await phone.tom(field); await phone.skriv(field, n); await phone.tilbake(); };
    const planned = async () => (await getCup(b)).planned_match_count;
    await find(field);
    check('6 feltet viser 4', await sier(field, '4'), '4');
    await write('6');
    check('6 arrangøren har skrevet 6', await now(field), '6');
    await setCup(b, { planned_match_count: 8 });
    phone.bilde('p6-for');
    await press('cup-lineup-planned-save');
    await til(() => phone.ser(error), Boolean, 25);
    check('6 første trykk: skjermen sier fra, ordrett', await now(error), line);
    check('6 første trykk: feltet viser det nye tallet', await sier(field, '8'), '8');
    phone.bilde('p6-beskjeden');
    check('6 første trykk: ingenting er lagret', await planned(), 8);
    await write('6');
    await press('cup-lineup-planned-save');
    check('6 skrevet på nytt: lagret i basen', await til(planned, (n) => n === 6, 30), 6);
    await wait(2000);
    await write('10');
    await phone.nett(false);
    await press('cup-lineup-planned-save');
    check('6 uten nett: skjermen sier det (kontroll)', await til(() => phone.tekstI(error), Boolean, 40), needsNet);
    phone.bilde('p6-uten-nett');
    await phone.nett(true);
    await wait(5000);
    check('6 uten nett: ingenting er lagret (kontroll)', await planned(), 6);
  });

  await part('10-slett-okten', async () => {
    await toCup(b, true);
    await press('cup-open-lineup');
    await phone.vent('cup-lineup-screen', 40);
    await press('cup-lineup-delete-0');
    await phone.vent('cup-delete-session-submit', 40);
    const del = 'cup-delete-session-submit'; const cancel = 'cup-delete-session-cancel'; const error = 'cup-delete-session-error';
    const line = 'Antallet lag som har levert, er endret. Se over før du sletter økten.';
    const box = (id) => { const n = node(id); return n ? `${n.x1},${n.y1},${n.x2},${n.y2}` : 'borte'; };
    await til(() => node(del)?.enabled, Boolean, 25);
    await wait(1000);
    const before = { del: box(del), cancel: box(cancel) };
    check('10 «Slett økten?»: ingen beskjed ennå', phone.ser(error), false);
    phone.bilde('p10-slett-for');
    await phone.bortOgTilbake(async () => must(await db.from('cup_lineup_sessions').update({ team_1_submitted_at: iso(), team_1_submitted_by: ola.id }).eq('id', session).select('id').single()));
    check('10 et lag leverte mens appen var borte: beskjeden, ordrett', await sier(error, line), line);
    check('10 teksten over knappene er den nye', await now('cup-delete-session-delivered'), 'Ett lag har levert. Uttaket blir borte.');
    phone.bilde('p10-slett-etter');
    check('10 «Slett økten» har ikke flyttet seg', box(del), before.del);
    check('10 «Avbryt» har ikke flyttet seg', box(cancel), before.cancel);
    const [e, c] = [node(error), node(cancel)];
    check('10 beskjeden står under knappene', Boolean(e && c && e.y1 >= c.y2), true);
    await phone.nett(false);
    await phone.trykk(del);
    check('10 uten nett: linja om nett står', await sier(error, needsNet, 40), needsNet);
    phone.bilde('p10-slett-uten-nett');
    await phone.nett(true);
    await phone.bortOgTilbake();
    check('10 lest på nytt med nett: linja er borte', await borte(error, del), true);
    phone.bilde('p10-slett-linja-borte');
    const left = async () => must(await db.from('cup_lineup_sessions').select('id').eq('id', session)).length;
    check('10 økten finnes fortsatt i basen', await left(), 1);
    await til(() => node(del)?.enabled, Boolean, 20);
    await phone.trykk(del);
    check('10 «Slett økten» etterpå: økten er borte i basen', await til(left, (n) => n === 0, 40), 0);
  });

  await part('7-oppsettet', async () => {
    await toCup(b, true);
    await press('cup-open-setup');
    await phone.vent('create-cup-plan', 40);
    await press('create-cup-next');
    await phone.vent('create-cup-awards', 40);
    phone.bilde('p7-for');
    await phone.bortOgTilbake(() => setCup(b, { status: 'active' }));
    check('7 en annen startet cupen: skjermen sier at oppsettet er låst', Boolean(await phone.vent('create-cup-locked', 30)), true);
    phone.bilde('p7-laast');
    await phone.tilbake();
    check('7 ett trykk på tilbake: ute av oppsettet, i cupen', Boolean(await phone.vent('cup-screen', 20)), true);
    phone.bilde('p7-ute');
  });

  console.log('«Kontroll» betyr at steget også er grønt på koden før rettelsen');
  note('(bare kontroll, eller ikke noe steg) en lesing som feiler mens lagringen virker (6), «Prøv igjen» i gjesteskjemaet med nett (2, se linja over), og sidepoeng der antallet greentreff skrives inn per lag (12)');
  note('VoiceOver (15), å våkne akkurat mens «Avslutt» sendes (3), en henting som kommer etter «Neste» (5), og cup-starten endret mens oppsettet lagres (13): på Android er tidsvelgeren et eget vindu');
} finally {
  phone.siste();
  must(await db.from('games').update({ status: 'finished', ended_at: iso() }).in('id', [m1, m2, other.id]).select('id'));
  must(await db.from('tournaments').update({ status: 'finished', finished_at: iso() }).in('id', [a, b]).select('id'));
  console.log('Cupene og rundene er avsluttet');
}
end();
