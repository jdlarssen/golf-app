// Seeds the local Supabase the e2e job in ci.yml runs against: two players and
// one course. Everything else (games, cups, leagues, invitations) the specs make
// themselves. ONLY for a database on this machine; it stops on any other host.
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
if (!URL.canParse(url) || new URL(url).hostname !== '127.0.0.1') {
  throw new Error('seed-e2e writes to a local database only (127.0.0.1).');
}
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

function must(what, { data, error }, count = 1) {
  if (error) throw new Error(`${what}: ${error.message}`);
  if (data.length !== count) throw new Error(`${what}: ${data.length} rows, expected ${count}`);
  return data;
}

// The API reads the schema again after the migrations; `slug` comes with one of them.
for (let attempt = 1; ; attempt += 1) {
  const { error } = await db.from('courses').select('slug').limit(1);
  if (!error) break;
  if (attempt === 60) throw new Error(`The API never answered: ${error.message}`);
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

// The row in `users` comes from the trigger on auth.users. A complete profile,
// or the login sends the player to /complete-profile. No nickname: the specs
// look for the whole name on the board.
async function player(email, name, isAdmin) {
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw new Error(`createUser ${name}: ${error.message}`);
  const now = new Date().toISOString();
  const profile = {
    name,
    nickname: null,
    hcp_index: 18,
    handicap_updated_at: now,
    profile_completed_at: now,
    gender: 'mens',
    is_admin: isAdmin,
  };
  must(`profile ${name}`, await db.from('users').update(profile).eq('id', data.user.id).select('id'));
  return data.user.id;
}

const adminId = await player(process.env.E2E_ADMIN_EMAIL, 'Anne Admin', true);
await player(process.env.E2E_PLAYER_EMAIL, 'Ola Kompis', false);

// Exactly one course: the specs take the first they find, and an admin must have
// made it for `next build` to give it a public page.
const [course] = must(
  'course',
  await db.from('courses').insert({ name: 'E2E-banen', created_by: adminId }).select('id'),
);
const holes = Array.from({ length: 18 }, (_, i) => ({
  course_id: course.id,
  hole_number: i + 1,
  stroke_index: i + 1,
  par_mens: 4,
  par_ladies: 4,
  par_juniors: 4,
}));
must('holes', await db.from('course_holes').insert(holes).select('hole_number'), 18);
const tee = { course_id: course.id, name: 'White', slope_mens: 113, course_rating_mens: 70, par_total_mens: 72 };
must('tee', await db.from('tee_boxes').insert(tee).select('id'));

// Read it back: a trigger or a rule may have changed what was written.
must('players', await db.from('users').select('id').not('profile_completed_at', 'is', null), 2);
must('courses with an address', await db.from('courses').select('id').not('slug', 'is', null));
console.log(`Seeded ${new URL(url).host}: 2 players, 1 course, 18 holes, 1 tee.`);
