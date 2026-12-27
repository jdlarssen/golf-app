// The keyboard is up, and the player presses a button or a row ONCE. Every press here goes through `ett`: it checks
// that the keyboard is up and that the button is active and stands above it, and it never presses a second time.
import { cast, check, db, deler, end, must, note, passordFor, telefon, til, wait } from './lib.mjs';
import { tee } from '../lib.mjs';
const { kari, ola, per, anne, selma, aksel, tuva, nina, jon, even } = await cast();
const everyone = [kari, ola, per, anne, selma, aksel, tuva, nina, jon, even];
const iso = (days = 0) => new Date(Date.now() + days * 86400000).toISOString();
const stamp = Date.now();
const t = await tee(); const place = { course_id: t.course_id, tee_box_id: t.id };
const stableford = { game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' }, registration_mode: 'invite_only', registration_type: 'solo' };
const profile = async () => must(await db.from('users').select('hcp_index, nickname, handicap_updated_at').eq('id', kari.id).single());
const setProfile = async (values) => must(await db.from('users').update(values).eq('id', kari.id).select('id').single());
const before = await profile();
const game = async (label, values, players) => {
  const id = must(await db.from('games').insert({ ...stableford, ...place, name: `TEST-${label}-${stamp}`, status: 'active', started_at: iso(-0.1), created_by: kari.id, ...values }).select('id').single()).id;
  must(await db.from('game_players').insert(players.map((u) => ({ game_id: id, user_id: u.id, flight_number: 1, course_handicap: 18, accepted_at: iso() }))).select('user_id'));
  return id;
};
const league = async (label) => {
  const id = must(await db.from('leagues').insert({
    name: `TEST-${label}-${stamp}`, season_start: iso(-10).slice(0, 10), season_end: iso(30).slice(0, 10), format: 'stableford', scoring: 'net', standings_model: 'total',
    course_scope: 'multi_course', is_simulator: true, status: 'active', started_at: iso(-10), created_by: anne.id,
  }).select('id').single()).id;
  must(await db.from('league_players').insert(everyone.map((u) => ({ league_id: id, user_id: u.id }))).select('user_id'));
  const round = must(await db.from('league_rounds').insert({ league_id: id, sequence: 1, label: 'Runde 1', ...place, opens_at: iso(-2), closes_at: iso(5), original_closes_at: iso(5) }).select('id').single()).id;
  return { id, round };
};

// A cup that has not started, with Ola and Per in it. Home shows no drafts, so it is `active` until Kari has found it.
const cup = must(await db.from('tournaments').insert({ name: `TEST-Cup-${stamp}`, team_1_name: 'Furu', team_2_name: 'Gran', status: 'active', started_at: iso(-1), created_by: kari.id, planned_match_count: 4 }).select('id').single()).id;
must(await db.from('tournament_participants').insert([[ola, 1, true], [per, 2, true]].map(([u, team, captain]) => ({ tournament_id: cup, user_id: u.id, team_number: team, is_captain: captain }))).select('user_id'));
const setCup = async (status) => must(await db.from('tournaments').update({ status }).eq('id', cup).select('id').single());
const inCup = async (u) => must(await db.from('tournament_participants').select('user_id').eq('tournament_id', cup).eq('user_id', u.id)).length;
// A round with closest to the pin on hole 7.
const pin = await game('pinnen', { side_tournament_enabled: true, side_ctp_count: 1, side_ctp_holes: [7] }, [kari, ola, per]);
const claim = async () => must(await db.from('game_side_claims').select('winner_user_id, distance_m').eq('game_id', pin).eq('hole_number', 7).maybeSingle());
const names = { [kari.id]: 'Kari', [ola.id]: 'Ola', [per.id]: 'Per' };
const said = (c) => (c ? `${names[c.winner_user_id] ?? 'ingen'} ${c.distance_m === null ? 'uten' : Number(c.distance_m)}` : 'ingen rad');
// League A has a round Kari has not started. In league B her card is full and not handed in.
const a = await league('Liga-A'); const b = await league('Liga-B');
const card = await game('kortet', { league_round_id: b.round, require_peer_approval: true, created_by: anne.id }, [kari]);
must(await db.from('scores').insert(Array.from({ length: 18 }, (_, i) => ({ game_id: card, user_id: kari.id, hole_number: i + 1, strokes: 5, entered_by: kari.id, client_updated_at: iso() }))).select('id'));
const handedIn = async () => Boolean(must(await db.from('game_players').select('submitted_at').eq('game_id', card).eq('user_id', kari.id).single()).submitted_at);
const planned = await game('planlagt', { status: 'scheduled', started_at: null, scheduled_tee_off_at: iso(2) }, [kari]);
const reports = async () => must(await db.from('content_reports').select('id, note').eq('reporter_id', kari.id).eq('target_user_id', ola.id));

const phone = telefon();
const { now, node, find, press, valgt, sier, part } = deler(phone);
const home = async () => { await phone.apne(); await phone.tilHjem(); };
const up = () => /mInputShown=true/.test(phone.shell('dumpsys input_method | grep mInputShown || true'));
/** The upper edge of the keyboard, or null. */
const edge = () => {
  const lines = phone.shell("dumpsys window | grep -iE 'type=(ime|ITYPE_IME)' || true").split('\n');
  for (const line of lines) {
    const m = /[fF]rame=\[(\d+),\s*(\d+)\]\[(\d+),\s*(\d+)\]/.exec(line);
    if (m && /visible=true/i.test(line) && Number(m[4]) > Number(m[2])) return Number(m[2]);
  }
  return null;
};
let printed = false;
const top = async () => {
  const y = await til(edge, (n) => n !== null, 6);
  if (y === null && !printed) { printed = true; console.log(`  tastaturet, slik telefonen sier det: ${phone.shell("dumpsys window | grep -i 'ime' | head -20 || true").slice(0, 1500)}`); }
  return y;
};
/** The lower edge of the part that scrolls: the keyboard, or the bar that stands fixed above it. */
const floor = (y) => Math.min(y ?? 2400, ...['round-done-bar', 'round-start-confirm'].map((id) => node(id)?.y1 ?? 2400));
/** Moves the page until the target stands clear of the fixed bars, with no keyboard up. */
const clear = async (id) => {
  if (!(await find(id, 0.5))) throw new Error(`${id} did not come into view`);
  for (let i = 0; i < 6 && !(node(id)?.y2 < 1300); i++) { phone.shell('input swipe 540 1200 540 900 500'); await wait(900); }
};
/** Types without putting the keyboard away. */
const write = async (id, text) => { await phone.skriv(id, text); check(`${id}: tastaturet er oppe`, await til(up, Boolean, 10), true); };
/** Presses once with the keyboard up. Scrolls first when the button is behind the keyboard, by a swipe above it. */
const ett = async (what, id) => {
  let y = await top(); let n = null;
  for (let i = 0; i < 6; i++) {
    n = await til(() => node(id), Boolean, 3);
    if (n && y !== null && n.y2 <= floor(y)) break;
    phone.shell(`input swipe 540 ${Math.round(floor(y) * 0.8)} 540 ${Math.round(floor(y) * 0.45)} 500`);
    await wait(900);
  }
  y = await top();
  const ready = `tastaturet ${up() ? 'oppe' : 'nede'}, knappen ${n?.enabled ? 'aktiv' : 'ikke aktiv'}, ${n && y !== null && n.y2 <= floor(y) ? 'over tastaturet' : `ikke over (${n?.y2} mot ${floor(y)})`}`;
  check(`${what}: før trykket`, ready, 'tastaturet oppe, knappen aktiv, over tastaturet');
  if (!n) throw new Error(`${id} is not on the screen`);
  phone.bilde(`${what.split(' ')[0]}-for-${id.slice(0, 30)}`);
  phone.shell(`input tap ${Math.round(n.x)} ${Math.round(n.y)}`);
};
const down = (seconds = 8) => til(up, (shown) => !shown, seconds).then((shown) => !shown);

try {
  await setProfile({ hcp_index: 18, nickname: null, handicap_updated_at: iso() });
  await phone.start();
  phone.shell('settings put secure show_ime_with_hard_keyboard 1');
  await phone.loggInn(kari.email, await passordFor(kari.id));

  await part('1-profil', async () => {
    await phone.trykk('open-profile');
    await press('profile-edit-entry');
    await phone.vent('edit-profile-nickname', 40);
    await write('edit-profile-nickname', 'Kalle');
    await ett('1 «Lagre»', 'edit-profile-save');
    check('1 kallenavnet er i basen etter ett trykk', await til(async () => (await profile()).nickname, (n) => n === 'Kalle', 12), 'Kalle');
    await wait(1500); phone.bilde('p1-etter');
  });

  await part('2-cupen', async () => {
    await home();
    await press(`home-cup-${cup}`);
    await phone.vent('cup-screen', 40);
    await phone.bortOgTilbake(() => setCup('draft'));
    await phone.vent('cup-open-setup', 30);
    await press('cup-open-players');
    await phone.vent('cup-participants-screen', 40);
    await find('cup-players-search');
    await write('cup-players-search', 'Nina');
    await ett('2 «Legg til»', `cup-candidate-add-${nina.id}`);
    check('2 Nina er i cupen etter ett trykk', await til(() => inCup(nina), (n) => n === 1, 12), 1);
    await wait(1500); phone.bilde('p2-lagt-til');
    await phone.tastaturNed();
    await phone.topp(2); await find('cup-players-search');
    await write('cup-players-search', 'Even');
    // The enrolled players stand above the search. The page is moved, not the keyboard.
    for (let i = 0; i < 5 && !(node(`cup-player-${ola.id}`)?.y1 > 300); i++) { phone.shell('input swipe 540 500 540 1000 500'); await wait(900); }
    await ett('2 en påmeldt spiller', `cup-player-${ola.id}`);
    check('2 arket er oppe etter ett trykk', Boolean(await til(() => phone.ser('cup-player-sheet'), Boolean, 8)), true);
    check('2 tastaturet står ikke foran arket', await down(4), true);
    check('2 «Lagre» i arket er synlig', phone.ser('cup-player-save'), true);
    phone.bilde('p2-arket');
  });

  await part('3-rapport', async () => {
    await home();
    await phone.trykk('open-profile');
    await press('profile-friends');
    await phone.vent('friends-screen', 40);
    await press(`friends-open-${ola.id}`);
    await press('friend-page-moderation');
    await phone.vent('moderation-sheet', 20);
    if (await til(() => phone.ser('moderation-choose-report'), Boolean, 4)) await phone.trykk('moderation-choose-report');
    await phone.trykk('moderation-reason-other');
    const was = (await reports()).length;
    await write('moderation-note', 'Proven');
    await ett('3 «Send»', 'moderation-send');
    check('3 rapporten er i basen etter ett trykk, én gang', (await til(reports, (r) => r.length > was, 12)).length - was, 1);
    await wait(1500); phone.bilde('p3-etter');
  });

  const id = 'side-contest-closest_to_pin';
  await part('4-pinnen', async () => {
    await home();
    await phone.lenke(`/runde/${pin}/holes/7`);
    await phone.vent('hole-screen', 40);
    if (!(await find(id, 0.5))) throw new Error('the contest row did not come');
    await phone.trykk(id);
    await phone.vent(`${id}-sheet-done`, 20);
    await phone.trykk(`${id}-line-${ola.id}`);
    check('4 Ola er valgt i basen', said(await til(claim, Boolean, 15)), 'Ola uten');
    const field = `${id}-distance-input`;
    await phone.vent(field, 10);
    await phone.tom(field); await write(field, '2.4');
    await ett('4 «+»', `${id}-distance-plus`);
    check('4 «2.4» og «+»: basen har 2,9 etter ett trykk', said(await til(claim, (c) => Number(c?.distance_m) === 2.9, 8)), 'Ola 2.9');
    check('4 feltet viser 2,9', await sier(field, '2,9', 8), '2,9');
    phone.bilde('p4-pluss');
    await phone.tom(field); await write(field, '3.1');
    await ett('4 «Ferdig»', `${id}-sheet-done`);
    check('4 «3.1» og «Ferdig»: arket er borte etter ett trykk', await til(() => { const all = phone.nodes(); return all.some((n) => n.seen && n.id === 'hole-screen') && !all.some((n) => n.seen && n.id === `${id}-sheet-done`); }, Boolean, 8), true);
    check('4 «3.1» og «Ferdig»: basen har 3,1', said(await til(claim, (c) => Number(c?.distance_m) === 3.1, 8)), 'Ola 3.1');
    phone.bilde('p4-ferdig');
    await phone.tastaturNed();
    if (!phone.ser(`${id}-sheet-done`)) { await find(id, 0.5); await phone.trykk(id); }
    await phone.vent(field, 20);
    await phone.tom(field); await write(field, '4.2');
    await ett('4 en annen vinner', `${id}-line-${per.id}`);
    check('4 «4.2» og Per: Per vant, uten avstand', said(await til(claim, (c) => c?.winner_user_id === per.id, 8)), 'Per uten');
    await wait(5000);
    check('4 det samme 5 sekunder etterpå', said(await claim()), 'Per uten');
    phone.bilde('p4-ny-vinner');
  });

  await part('5-levering', async () => {
    await home();
    await phone.lenke(`/runde/${card}/submit`);
    await phone.vent('scorecard-screen', 40);
    await clear('marker-search');
    await write('marker-search', 'Nina');
    await ett('5 markøren', `marker-option-${nina.id}`);
    check('5 Nina er valgt etter ett trykk', await valgt(`marker-option-${nina.id}`, 8), true);
    // The next press needs the keyboard, whether or not it went with the choice.
    if (!up()) { await clear('marker-search'); await phone.trykk('marker-search'); await til(up, Boolean, 10); }
    await ett('5 «Lever»', 'submit-scorecard');
    check('5 «Lever» én gang: tastaturet er borte', await down(), true);
    await wait(5000);
    check('5 «Lever» én gang: kortet er ikke levert', await handedIn(), false);
    phone.bilde('p5-ett-trykk');
    await find('submit-scorecard', 0.5);
    await phone.trykk('submit-scorecard');
    // The app may ask once before it hands in. That is as before, and it is said here.
    const asked = await til(() => phone.nodes().find((n) => n.seen && n.id === 'android:id/button1'), Boolean, 4);
    if (asked) { console.log(`  spørsmål før levering: ${phone.tekst().split('\n').slice(0, 4).join(' | ')}`); phone.shell(`input tap ${asked.x} ${asked.y}`); }
    check('5 neste trykk: kortet er levert', await til(handedIn, Boolean, 30), true);
    await wait(1500); phone.bilde('p5-levert');
  });

  await part('6-resten', async () => {
    await setProfile({ hcp_index: 18, handicap_updated_at: iso(-40) });
    await home();
    await phone.lenke(`/runde/${planned}`);
    await phone.vent('hcp-card-body', 40);
    await press('hcp-card-update');
    await phone.vent('hcp-sheet-type', 20);
    await phone.trykk('hcp-sheet-type');
    await phone.vent('hcp-sheet-field');
    check('6 handicaparket: tastaturet er oppe', await til(up, Boolean, 10), true);
    phone.shell(`input keyevent 123 ${'67 '.repeat(8)}`); phone.shell("input text '14'"); await wait(600);
    const sheet = node('hcp-sheet');
    console.log(`  arket begynner på ${sheet?.y1}`);
    phone.shell(`input tap 540 ${Math.round(Math.max(200, (sheet?.y1 ?? 600) / 2))}`);
    check('6 bakteppet: tastaturet er borte', await down(), true);
    await wait(1200);
    check('6 bakteppet: arket står', phone.ser('hcp-sheet'), true);
    check('6 bakteppet: tallet som er skrevet, står', await sier('hcp-sheet-number', '14,0', 8), '14,0');
    check('6 basen: handicapet er ikke lagret', (await profile()).hcp_index, 18);
    phone.bilde('p6-handicaparket');

    await home();
    await press(`home-league-${a.id}`);
    await press('league-play-round');
    await phone.vent('round-start-screen', 40);
    await clear('round-start-search');
    await write('round-start-search', 'Selma');
    await ett('6 en spiller i Start ligarunden', `round-start-player-${selma.id}`);
    check('6 Selma er valgt etter ett trykk', await valgt(`round-start-player-${selma.id}`, 8), true);
    check('6 tastaturet er borte', await down(4), true);
    check('6 «Start runden» er synlig', Boolean(await til(() => node('round-start-submit'), Boolean, 8)), true);
    // The button opens when the player has said that the simulator is set, as before.
    await phone.trykk('round-start-confirm');
    check('6 «Start runden» er aktiv etter avkrysningen', Boolean(await til(() => node('round-start-submit')?.enabled, Boolean, 8)), true);
    phone.bilde('p6-start-runden');
  });

  note('iPhone (tastaturet virker på en annen måte der), VoiceOver og TalkBack, og «Send invitasjon» og gjesteresultatet: de er bare prøvd i enhetstester');
} finally {
  phone.siste();
  await setProfile(before);
  must(await db.from('games').update({ status: 'finished', ended_at: iso() }).in('id', [pin, card, planned]).select('id'));
  must(await db.from('tournaments').update({ status: 'finished', finished_at: iso() }).eq('id', cup).select('id'));
  must(await db.from('leagues').update({ status: 'finished', finished_at: iso() }).in('id', [a.id, b.id]).select('id'));
  console.log('Kari er satt tilbake, og cupen, rundene og ligaene er avsluttet');
}
end();
