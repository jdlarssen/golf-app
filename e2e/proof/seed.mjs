// What the proofs need in an empty local database, on top of .github/scripts/seed-e2e.mjs
// (which must have run: it makes the first course). Run it as often as you like: it
// makes only what is missing. It stops on every other database.
//   - the ten players in lib.mjs. Anne is admin. Nobody has answered the question about AI.
//   - Anne and Kari are friends with everyone. Nobody else is.
//   - «Skogbanen»: a second course, with two tees rated for men and women.
//   - «Prøveklubben»: Anne owns it, Kari is admin, Ola and Per are members.
//   - «Onsdagsrunden»: a finished stableford round Kari made, with Kari and Ola.
import { CAST, db, isLocal, must } from './lib.mjs';
if (!isLocal) throw new Error('seed.mjs writes to a local database only (127.0.0.1).');

const NAMES = { anne: 'Anne Berg', kari: 'Kari Lie', ola: 'Ola Moe', per: 'Per Vik', selma: 'Selma', aksel: 'Aksel', tuva: 'Tuva', nina: 'Nina', jon: 'Jon', even: 'Even' };
const now = new Date().toISOString();
const one = (what, rows, count = 1) => { if (rows.length !== count) throw new Error(`${what}: ${rows.length} rows, expected ${count}`); return rows[0]; };

const id = {};
for (const [key, email] of Object.entries(CAST)) {
  const found = must(await db.from('users').select('id').ilike('email', email))[0]?.id;
  // The row in `users` comes from the trigger on auth.users.
  id[key] = found ?? must(await db.auth.admin.createUser({ email, email_confirm: true })).user.id;
  const profile = { name: NAMES[key], nickname: null, hcp_index: 18, handicap_updated_at: now, profile_completed_at: now, gender: 'mens', is_admin: key === 'anne' };
  if (!found) one(key, must(await db.from('users').update(profile).eq('id', id[key]).select('id')));
}

const all = Object.keys(id);
const pairs = [...all.filter((k) => k !== 'anne').map((k) => ['anne', k]), ...all.filter((k) => !['anne', 'kari'].includes(k)).map((k) => ['kari', k])];
if (must(await db.from('friendships').select('id').eq('requester_id', id.anne)).length === 0) {
  one('friends', must(await db.from('friendships').insert(pairs.map(([a, b]) => ({ requester_id: id[a], addressee_id: id[b], status: 'accepted', responded_at: now }))).select('id')), pairs.length);
}

if (must(await db.from('courses').select('id').eq('name', 'Skogbanen')).length === 0) {
  const course = must(await db.from('courses').insert({ name: 'Skogbanen', created_by: id.anne }).select('id').single()).id;
  const holes = Array.from({ length: 18 }, (_, i) => ({ course_id: course, hole_number: i + 1, stroke_index: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4 }));
  one('holes', must(await db.from('course_holes').insert(holes).select('hole_number')), 18);
  const rated = (name, mens, ladies) => ({ course_id: course, name, slope_mens: mens, course_rating_mens: 71, par_total_mens: 72, slope_ladies: ladies, course_rating_ladies: 73, par_total_ladies: 72 });
  one('tees', must(await db.from('tee_boxes').insert([rated('Gul', 128, 132), rated('Rød', 119, 124)]).select('id')), 2);
}

if (must(await db.from('groups').select('id').eq('name', 'Prøveklubben')).length === 0) {
  const club = must(await db.from('groups').insert({ name: 'Prøveklubben', created_by: id.anne }).select('id').single()).id;
  const members = [['anne', 'owner'], ['kari', 'admin'], ['ola', 'member'], ['per', 'member']].map(([k, role]) => ({ group_id: club, user_id: id[k], role }));
  one('club members', must(await db.from('group_members').insert(members).select('user_id')), members.length);
}

if (must(await db.from('games').select('id').eq('name', 'Onsdagsrunden')).length === 0) {
  const course = must(await db.from('courses').select('id').neq('name', 'Skogbanen').order('created_at').limit(1).single()).id;
  const tee = must(await db.from('tee_boxes').select('id').eq('course_id', course).limit(1).single()).id;
  const played = new Date(Date.now() - 3 * 86400000);
  const game = must(await db.from('games').insert({
    name: 'Onsdagsrunden', course_id: course, tee_box_id: tee, game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
    registration_mode: 'invite_only', registration_type: 'solo', status: 'finished', created_by: id.kari,
    started_at: played.toISOString(), ended_at: new Date(played.getTime() + 4 * 3600000).toISOString(),
  }).select('id').single()).id;
  const pair = [id.kari, id.ola];
  one('players', must(await db.from('game_players').insert(pair.map((user_id) => ({ game_id: game, user_id, flight_number: 1, course_handicap: 18, accepted_at: now, submitted_at: now, approved_at: now }))).select('user_id')), 2);
  const scores = pair.flatMap((user_id, p) => Array.from({ length: 18 }, (_, i) => ({ game_id: game, user_id, hole_number: i + 1, strokes: 5 + ((i + p) % 2), entered_by: user_id, client_updated_at: now })));
  one('scores', must(await db.from('scores').insert(scores).select('id')), 36);
}
console.log('Testdataene er klare: 10 spillere, 2 baner, 1 klubb og 1 ferdig runde.');
