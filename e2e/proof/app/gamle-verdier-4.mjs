// Old values in the app, part 2: what the screen shows while the app waits for the server. A call is held on its way
// (treg-tjener.mjs), so the player's sheet in a cup and the end of a match can be read in the middle of a tap.
import { cast, check, db, deler, end, hold, must, note, passordFor, telefon, til, wait } from './lib.mjs';
import { tee } from '../lib.mjs';
const { kari, ola, per, jon, nina } = await cast();
const iso = (days = 0) => new Date(Date.now() + days * 86400000).toISOString();
const t = await tee(); const place = { course_id: t.course_id, tee_box_id: t.id };
const stamp = Date.now();
const cup = async (name) => must(await db.from('tournaments').insert({
  name, team_1_name: 'Furu', team_2_name: 'Gran', status: 'active', started_at: iso(-1), created_by: kari.id, planned_match_count: 4,
}).select('id').single()).id;
const setCup = async (id, values) => must(await db.from('tournaments').update(values).eq('id', id).select('id').single());

// Cup C is a round of singles that is being set up, so its players stand in groups.
const c = await cup(`TEST-Cup-C-${stamp}`);
must(await db.from('tournament_participants').insert([[ola, 1, 1, true], [per, 1, 1, false], [jon, 2, 1, true], [nina, 2, 2, false]]
  .map(([u, team, group, captain]) => ({ tournament_id: c, user_id: u.id, team_number: team, group_number: group, is_captain: captain }))).select('user_id'));
must(await db.from('tournament_plans').insert({ tournament_id: c, course_id: t.course_id, tee_box_id: t.id, preset_id: 'singler', custom_sessions: ['singles_matchplay'], strategy: 'handicap' }).select('id').single());
const teamOf = async (u) => must(await db.from('tournament_participants').select('team_number').eq('tournament_id', c).eq('user_id', u.id).single()).team_number;

// Cup D is under way. Its match is played, and every card is delivered. One award counts greens in regulation.
const d = await cup(`TEST-Cup-D-${stamp}`);
const four = [[ola, 1], [per, 1], [jon, 2], [nina, 2]];
must(await db.from('tournament_participants').insert(four.map(([u, team]) => ({ tournament_id: d, user_id: u.id, team_number: team }))).select('user_id'));
const m = must(await db.from('games').insert({
  ...place, name: `TEST-Ferdig-${stamp}`, status: 'active', scheduled_tee_off_at: iso(-0.2), started_at: iso(-0.2), created_by: kari.id, tournament_id: d, tournament_match_label: 'Kamp 1', require_peer_approval: false,
  game_mode: 'fourball_matchplay', mode_config: { kind: 'fourball_matchplay', team_size: 2, teams_count: 2 }, registration_mode: 'invite_only', registration_type: 'solo', hcp_allowance_pct: 100,
}).select('id').single()).id;
must(await db.from('game_players').insert(four.map(([u, team]) => ({ game_id: m, user_id: u.id, team_number: team, flight_number: 1, course_handicap: 18, accepted_at: iso(-1) }))).select('user_id'));
must(await db.from('scores').insert(four.flatMap(([u, team]) => Array.from({ length: 18 }, (_, i) => ({ game_id: m, user_id: u.id, hole_number: i + 1, strokes: 4 + team, entered_by: u.id, client_updated_at: iso(-0.1) })))).select('id'));
for (const [u] of four) must(await db.from('game_players').update({ submitted_at: iso(), submitted_by_user_id: u.id }).eq('game_id', m).eq('user_id', u.id).select('user_id').single());
const gir = must(await db.from('tournament_side_awards').insert({ tournament_id: d, kind: 'gir', hole_number: 5, points: 1, gir_max_per_team: 4 }).select('id').single()).id;
const counts = async () => { const r = must(await db.from('tournament_side_awards').select('gir_team1_count, gir_team2_count').eq('id', gir).single()); return `${r.gir_team1_count} ${r.gir_team2_count}`; };

const phone = telefon();
const { now, node, find, press, valgt, sier, borte, part } = deler(phone);
const needsNet = 'Du trenger nett for å gjøre dette. Sjekk nettet og prøv igjen.';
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

/** The choices in the sheet, read in one go: each is open, locked or gone. */
const choices = { 'cup-player-team-1': 'Furu', 'cup-player-team-2': 'Gran', 'cup-player-team-0': 'Ikke valgt', 'cup-player-group': 'gruppefeltet', 'cup-player-captain': 'Kaptein', 'cup-player-remove': 'Fjern' };
const read = () => til(() => phone.nodes().filter((n) => n.seen), (all) => all.some((n) => n.id === 'cup-player-sheet'), 6);
const state = (all) => Object.entries(choices).map(([id, name]) => { const n = all.find((x) => x.id === id); return `${name} ${n ? (n.enabled ? 'åpen' : 'sperret') : 'borte'}`; }).join(', ');
const every = (word) => Object.values(choices).map((name) => `${name} ${word}`).join(', ');
const role = `/api/cup/${c}/participants/${per.id}/role`;
/** Per's sheet, from the list. The row opens when no save is under way. */
const toSheet = async () => {
  await find(`cup-player-${per.id}`);
  await til(() => node(`cup-player-${per.id}`)?.enabled, Boolean, 30);
  await phone.trykk(`cup-player-${per.id}`);
  await phone.vent('cup-player-sheet');
  await wait(600);
};
const toPlayers = async () => { await toCup(c, true); await press('cup-open-players'); await phone.vent('cup-participants-screen', 40); };

try {
  await phone.start();
  await phone.loggInn(kari.email, await passordFor(kari.id));

  await part('ark-lagrer', async () => {
    await toPlayers();
    await toSheet();
    check('ark 1 før «Lagre»: alle valgene er åpne', state(await read()), every('åpen'));
    phone.bilde('a1-arket-for');
    await phone.trykk('cup-player-team-2');
    check('ark 1 Gran er valgt', await valgt('cup-player-team-2'), true);
    // «Lagre» reads the list first and then saves. Each of the two is held for a few seconds.
    const list = await hold('GET', `/api/cup/${c}/participants`); const save = await hold('POST', role);
    try {
      await phone.trykk('cup-player-save');
      await list.caught();
      await wait(400);
      phone.bilde('a1-arket-sender');
      check('ark 1 mens «Lagre» sender: alle valgene er sperret', state(await read()), every('sperret'));
      await list.release();
      await save.caught();
      const remove = (await read()).find((n) => n.id === 'cup-player-remove');
      phone.shell(`input tap ${remove.x} ${remove.y}`);
      await wait(1200);
      const all = await read();
      check('ark 3 trykk på «Fjern» mens «Lagre» sender: arket står, og bekreftelsen er ikke åpnet', `${all.some((n) => n.id === 'cup-player-sheet')} ${all.some((n) => n.id.startsWith('cup-remove-'))}`, 'true false');
      phone.bilde('a3-etter-fjern');
      check('ark 3 basen: ikke lagret ennå', await teamOf(per), 1);
    } finally { await list.release(); await save.release(); }
    check('ark 3 lagringen går ferdig: Per står på Gran i basen', await til(() => teamOf(per), (n) => n === 2, 30), 2);
    check('ark 3 arket lukkes, og lista står', await borte('cup-player-sheet', 'cup-participants-screen'), true);
    check('ark 3 bekreftelsen kom ikke etterpå heller', phone.nodes().some((n) => n.id.startsWith('cup-remove-')), false);
  });

  await part('ark-lukkes', async () => {
    await toPlayers();
    const from = await teamOf(per); const to = from === 1 ? 2 : 1;
    await toSheet();
    await phone.trykk(`cup-player-team-${to}`);
    check('ark 4 det andre laget er valgt', await valgt(`cup-player-team-${to}`), true);
    const save = await hold('POST', role);
    try {
      await phone.trykk('cup-player-save');
      await save.caught();
      await phone.tilbake();
      check('ark 4 arket kan lukkes mens «Lagre» sender', await borte('cup-player-sheet', 'cup-participants-screen', 6), true);
      check('ark 4 basen: ikke lagret da arket ble lukket', await teamOf(per), from);
    } finally { await save.release(); }
    check('ark 4 lagringen går ferdig i basen', await til(() => teamOf(per), (n) => n === to, 30), to);
    await toSheet();
    check('ark 4 åpnet igjen: alle valgene er åpne', state(await read()), every('åpen'));
    check('ark 4 åpnet igjen: det nye laget er valgt', await valgt(`cup-player-team-${to}`), true);
    phone.bilde('a4-aapnet-igjen');
    // «Fjern» was locked above. Here the same button opens the question, so the tap itself is a real one.
    await phone.trykk('cup-player-remove');
    check('ark 3 «Fjern» når ingenting sendes: bekreftelsen åpnes', Boolean(await phone.vent('cup-remove-screen', 20)), true);
  });

  await part('ark-uten-nett', async () => {
    await toPlayers();
    const from = await teamOf(per); const to = from === 1 ? 2 : 1;
    await toSheet();
    await phone.trykk(`cup-player-team-${to}`);
    await valgt(`cup-player-team-${to}`);
    await phone.nett(false);
    await phone.trykk('cup-player-save');
    check('ark 5 uten nett: feilen står i arket', await sier('cup-player-error', needsNet, 40), needsNet);
    check('ark 5 uten nett: valgene er åpne igjen', state(await read()), every('åpen'));
    check('ark 5 uten nett: valget står', await valgt(`cup-player-team-${to}`), true);
    phone.bilde('a5-uten-nett');
    check('ark 5 basen er urørt', await teamOf(per), from);
    await phone.nett(true);
  });

  await part('ark-morkt', async () => {
    await phone.skjerm({ mork: true });
    await toPlayers();
    const to = (await teamOf(per)) === 1 ? 2 : 1;
    await toSheet();
    phone.bilde('a2-morkt-for');
    await phone.trykk(`cup-player-team-${to}`);
    await valgt(`cup-player-team-${to}`);
    const save = await hold('POST', role);
    try {
      await phone.trykk('cup-player-save');
      await save.caught();
      await wait(400);
      phone.bilde('a2-morkt-sender');
      const all = await read();
      check('ark 2 mørk drakt, mens «Lagre» sender: alle valgene er sperret', state(all), every('sperret'));
      // For whoever measures the words in the picture afterwards.
      for (const id of Object.keys(choices)) { const n = all.find((x) => x.id === id); if (n) console.log(`  MÅL ${choices[id]} ${n.x1},${n.y1},${n.x2},${n.y2}`); }
    } finally { await save.release(); }
    check('ark 2 lagringen går ferdig i basen', await til(() => teamOf(per), (n) => n === to, 30), to);
  });
  await phone.skjerm();

  await part('gir', async () => {
    await toCup(d);
    await press('cup-open-manage');
    await press('cup-manage-open-side-awards');
    await phone.vent('cup-side-awards-screen', 40);
    const [one, two] = [`gir-count-1-${gir}`, `gir-count-2-${gir}`]; const error = `side-award-error-${gir}`;
    const line = 'En annen har endret GIR-tallene. Tallet ditt kan være byttet ut, og ingenting er lagret ennå. Se over tallene, og trykk «Registrer» igjen.';
    await find(one); await phone.skriv(one, '3'); await phone.tastaturNed();
    await find(two); await phone.skriv(two, '1'); await phone.tastaturNed();
    check('12 GIR: 3 og 1 er skrevet, ikke lagret', `${await now(one)} ${await now(two)} · ${await counts()}`, '3 1 · null null');
    must(await db.from('tournament_side_awards').update({ gir_team1_count: 2 }).eq('id', gir).select('id').single());
    await press(`side-award-register-${gir}`);
    await til(() => phone.ser(error), Boolean, 25);
    await find(error);
    check('12 GIR: «Registrer» stopper og sier hvorfor, ordrett', await now(error), line);
    phone.bilde('p12-gir-beskjeden');
    check('12 GIR: bare tallet den andre endret, er byttet ut', `${await now(one)} ${await now(two)}`, '2 1');
    check('12 GIR basen: ingenting er lagret', await counts(), '2 null');
    await press(`side-award-register-${gir}`);
    check('12 GIR: neste trykk lagrer tallene på skjermen', await til(counts, (s) => s === '2 1', 30), '2 1');
  });

  await part('avslutt-kampen', async () => {
    await toCup(d);
    await press('cup-open-manage');
    await press('cup-manage-open-finish');
    await phone.vent('cup-finish-name', 40);
    await press(`cup-finish-open-match-${m}`);
    const button = 'cup-finish-match-submit';
    const screen = () => til(() => phone.nodes().filter((n) => n.seen), (all) => all.some((n) => n.id.startsWith('cup-finish-')), 5);
    // The button carries its words twice: on itself and on the line inside it.
    const label = (all) => { const box = all.find((n) => n.id === button); return box ? all.filter((n) => n.text && n.y1 >= box.y1 - 2 && n.y2 <= box.y2 + 2).map((n) => n.text)[0] : 'borte'; };
    await phone.vent(button, 20);
    await til(() => node(button)?.enabled, Boolean, 15);
    check('kamp 6 før: knappen', label(await screen()), 'Avslutt kampen');
    const at = node(button);
    phone.bilde('k6-for');
    // The phone wakes and reads the cup. That answer comes after the match is over and before the tap has its own answer.
    const woke = await hold('GET', `/api/cup/${d}/manage`); const tap = await hold('POST', `/api/cup/${d}/matches/${m}/finish`, 'after');
    const gone = (all) => all.some((n) => n.id === 'cup-finish-match-gone' || /ikke i gang lenger|Noen andre/.test(n.text));
    try {
      await phone.bortOgTilbake();
      await woke.caught();
      phone.shell(`input tap ${at.x} ${at.y}`);
      await tap.caught();
      phone.bilde('k6-sendt');
      await woke.release();
      await wait(1500);
      const all = await screen();
      phone.bilde('k6-underveis');
      check('kamp 6 kampen er borte fra lista mens trykket er underveis: knappen viser', label(all), 'Avslutter …');
      check('kamp 6 underveis: linja om at noen andre avsluttet den, vises ikke', gone(all), false);
    } finally { await woke.release(); await tap.release(); }
    check('kamp 6 etter svaret', await sier('cup-finish-match-done', 'Kampen er avsluttet.', 30), 'Kampen er avsluttet.');
    check('kamp 6 etter svaret: linja om at noen andre avsluttet den, vises ikke', gone(await screen()), false);
    phone.bilde('k6-etter');
    check('kamp 6 basen: kampen er avsluttet', must(await db.from('games').select('status').eq('id', m).single()).status, 'finished');
  });

  note('opplesing av beskjedene, og at to trykk rekker fram før skjermen er tegnet på nytt');
} finally {
  phone.siste();
  try { await phone.skjerm(); } catch (e) { console.log(`  ${e.message}`); }
  must(await db.from('games').update({ status: 'finished', ended_at: iso() }).eq('id', m).select('id'));
  must(await db.from('tournaments').update({ status: 'finished', finished_at: iso() }).in('id', [c, d]).select('id'));
  console.log('Cupene og kampen er avsluttet');
}
end();
