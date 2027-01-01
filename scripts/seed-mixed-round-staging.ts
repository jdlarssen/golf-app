/**
 * Rounds of Byttelag (#3209) on STAGING, one for each thing the screens must
 * show. The script refuses every database that is not staging.
 *
 * Needs migration 0284. Run from the root of the worktree, with Node 22:
 *
 *   npx tsx --env-file=.env.staging.local --tsconfig scripts/tsconfig.json \
 *     scripts/seed-mixed-round-staging.ts [--sett=B | --slett]
 *
 * Selma has made the rounds. Every run adds a new set. `--sett=B` names the rounds
 * «TEST 3209 B …», so two sets can stand side by side. `--slett` takes away all sets.
 * The four test users stay, on the login screen of Tørny Dev.
 *
 * Each round goes the way a real one does, because the guards in the database
 * stop everything else: planned, four seats, started, strokes. Withdraw and
 * finish in the app or on the web.
 */
import { spawnSync } from 'node:child_process';
import { getAdminClient } from '@/lib/supabase/admin';
import { buildMixedRoundConfig, MIXED_ROUND_READY_SETUPS, type MixedRoundPart } from '@/lib/games/mixedRound';
import { STAGING_SUPABASE_REF, supabaseTargetOf } from '@/lib/supabaseTarget';

const PREFIX = 'TEST 3209';
/** In seat order. */
const PLAYERS = ['Selma', 'Aksel', 'Tuva', 'Even'] as const;
const emailOf = (name: string) => `torny+dev-3209-${name.toLowerCase()}@example.test`;

type Round = {
  name: string;
  config: unknown;
  /** Who wins which hole, as seats. They have one stroke less than the others. */
  won: Record<number, number[]>;
  /** The last hole with a score: one number for everybody, or one per seat. */
  through: number | number[];
  hidden?: boolean;
  /** Seat and hole without a score. */
  missing?: [seat: number, hole: number][];
  /** Seats that have delivered their card. */
  delivered?: number[];
};

const bestBall = (from: number, to: number, pairing: '12-34' | '13-24', per: 'hole' | 'part', points = 1): MixedRoundPart => ({
  from,
  to,
  game: 'best_ball',
  pairing,
  per,
  points,
});
const allAgainstAll = (
  from: number,
  to: number,
  over: { per?: 'hole' | 'part'; tie?: 'none' | 'carry'; points?: number } = {},
): MixedRoundPart => ({ from, to, game: 'all', per: 'hole', tie: 'none', points: 1, ...over });
const nineNine = (per: 'hole' | 'part') =>
  buildMixedRoundConfig({ parts: [bestBall(1, 9, '12-34', per), bestBall(10, 18, '13-24', per)] });

/** The worked example in the contract: 6, 5, 4 and 3 after 12 holes, 8, 7, 6 and 5 at the end. */
const EXAMPLE: Round['won'] = Object.fromEntries([
  ...[1, 4, 7, 8].map((hole) => [hole, [1, 2]]),
  ...[3, 6].map((hole) => [hole, [3, 4]]),
  ...[10, 12, 15, 17].map((hole) => [hole, [1, 3]]),
  ...[11, 14, 16].map((hole) => [hole, [2, 4]]),
]);

const THREE_BY_SIX = MIXED_ROUND_READY_SETUPS.three_by_six;

const ROUNDS: Round[] = [
  { name: 'eksempelet, 12 hull', config: nineNine('hole'), won: EXAMPLE, through: 12 },
  { name: 'eksempelet, 18 hull', config: nineNine('hole'), won: EXAMPLE, through: 18 },
  { name: 'samlet del i gang', config: nineNine('part'), won: EXAMPLE, through: 12 },
  {
    name: 'halve poeng',
    config: buildMixedRoundConfig({
      parts: [
        { from: 1, to: 9, game: 'singles', pairing: '12-34', per: 'hole', tie: 'half', points: 1 },
        { from: 10, to: 18, game: 'all', per: 'hole', tie: 'half', points: 1 },
      ],
    }),
    won: { 1: [1], 2: [3], 4: [1, 4], 10: [1, 3], 11: [2] },
    through: 11,
  },
  { name: 'skjult stilling', config: nineNine('hole'), won: EXAMPLE, through: 12, hidden: true },
  // Even has no score on holes 7 and 8. Withdraw Even: the question names them.
  {
    name: 'trekk Even',
    config: THREE_BY_SIX,
    won: { 1: [1], 2: [4], 5: [4], 10: [1, 4] },
    through: 11,
    missing: [
      [4, 7],
      [4, 8],
    ],
  },
  { name: 'alle på 0', config: THREE_BY_SIX, won: {}, through: 18 },
  { name: 'delt førsteplass', config: nineNine('hole'), won: { 1: [1, 2], 2: [3, 4] }, through: 18 },
  {
    name: 'ukjent del',
    config: {
      ...THREE_BY_SIX,
      parts: THREE_BY_SIX.parts.map((part, i) => (i === 0 ? { ...part, game: 'foursomes' } : part)),
    },
    won: {},
    through: 0,
  },
  // Selma leads 3-2 on holes 1 to 6, and Tuva has no score on hole 5. Even has not delivered.
  {
    name: 'åpent hull, én ikke levert',
    config: buildMixedRoundConfig({ parts: [allAgainstAll(1, 6, { per: 'part', points: 5 }), allAgainstAll(7, 18)] }),
    won: { 1: [1], 2: [1], 3: [1], 4: [3], 6: [3] },
    through: 18,
    missing: [[3, 5]],
    delivered: [1, 2, 3],
  },
  // Selma and Aksel have won holes 1 to 9. Withdraw Even: the round ends after hole 3, and the sum is lost.
  {
    name: 'stopp, samlet sum',
    config: buildMixedRoundConfig({
      parts: [bestBall(1, 9, '12-34', 'part', 5), allAgainstAll(10, 18)],
      withdrawal: 'stop',
    }),
    won: { 1: [1], 2: [1], 3: [1], 4: [1], 5: [1] },
    through: [9, 9, 9, 3],
  },
  // Holes 10 to 18 give one sum, and nobody has played past hole 13. Selma lacks it on her own card.
  {
    name: 'midt i en del',
    config: buildMixedRoundConfig({ parts: [bestBall(1, 9, '12-34', 'hole'), bestBall(10, 18, '12-34', 'part', 3)] }),
    won: { 1: [1], 10: [1], 11: [3] },
    through: 13,
    missing: [[1, 13]],
    delivered: [2, 3, 4],
  },
  // Aksel wins hole 5 when Even is withdrawn, and nobody does otherwise.
  {
    name: 'trekk redder poengene',
    config: buildMixedRoundConfig({ parts: [allAgainstAll(1, 18)] }),
    won: { 1: [1], 5: [2] },
    through: 18,
    missing: [[4, 5]],
    delivered: [1, 2, 3],
  },
  // Holes 2 to 4 are level, and their points wait on hole 5, where Even has no score.
  {
    name: 'flyttede poeng',
    config: buildMixedRoundConfig({ parts: [allAgainstAll(1, 18, { tie: 'carry' })] }),
    won: { 1: [1] },
    through: 18,
    missing: [[4, 5]],
    delivered: [1, 2, 3, 4],
  },
  // Holes 11 and 12 are level, so hole 13 is worth 3 points. A hidden board must not say it.
  {
    name: 'skjult stilling, flyttede poeng',
    config: buildMixedRoundConfig({ parts: [allAgainstAll(1, 18, { tie: 'carry' })] }),
    won: { 1: [1], 10: [2] },
    through: 12,
    hidden: true,
  },
];

/** The holes a seat has a score on. */
function holesOf({ through, missing }: Round, seat: number): number[] {
  const last = typeof through === 'number' ? through : (through[seat - 1] ?? 0);
  return Array.from({ length: last }, (_, i) => i + 1).filter(
    (hole) => !missing?.some(([s, h]) => s === seat && h === hole),
  );
}

/** What the names of a set start with: «TEST 3209», or «TEST 3209 B» with `--sett=B`. */
function prefixFrom(args: string[]): string {
  const known = args.every((arg) => arg === '--slett' || /^--sett=[A-Z]$/.test(arg));
  if (!known || args.length > 1) throw new Error('Bruk ingen valg, --sett=B (én stor bokstav) eller --slett.');
  const set = args[0]?.startsWith('--sett=') ? args[0].slice('--sett='.length) : null;
  return set ? `${PREFIX} ${set}` : PREFIX;
}

type Admin = ReturnType<typeof getAdminClient>;

/** The rows of a call, or an error that says which step failed. Too few rows is a failure too. */
function rowsOf<T>(
  step: string,
  res: { data: T[] | null; error: { message: string } | null },
  count?: number,
): T[] {
  if (res.error) throw new Error(`${step}: ${res.error.message}`);
  const rows = res.data ?? [];
  if (count !== undefined && rows.length !== count) {
    throw new Error(`${step}: ${rows.length} rows, not ${count}`);
  }
  return rows;
}

async function findPlayers(admin: Admin): Promise<string[]> {
  const rows = rowsOf(
    'users',
    await admin.from('users').select('id, email').in('email', PLAYERS.map(emailOf)),
  );
  return PLAYERS.flatMap((name) => rows.find((row) => row.email === emailOf(name))?.id ?? []);
}

async function removeRounds(admin: Admin): Promise<void> {
  const [selma] = await findPlayers(admin);
  if (!selma) {
    console.log('Ingen testbrukere, så ingen runder å slette.');
    return;
  }
  const gone = rowsOf(
    'delete games',
    await admin.from('games').delete().eq('created_by', selma).like('name', `${PREFIX} %`).select('id'),
  );
  console.log(`Slettet ${gone.length} runder.`);
}

async function findCourse(admin: Admin) {
  const tees = rowsOf(
    'tee_boxes',
    await admin
      .from('tee_boxes')
      .select('id, course_id')
      .not('par_total_mens', 'is', null)
      .order('id')
      .limit(20),
  );
  for (const tee of tees) {
    const holes = rowsOf(
      'course_holes',
      await admin.from('course_holes').select('hole_number, par_mens').eq('course_id', tee.course_id),
    );
    if (holes.length === 18) {
      return { ...tee, parOf: new Map(holes.map((hole) => [hole.hole_number, hole.par_mens])) };
    }
  }
  throw new Error('Fant ingen bane med 18 hull.');
}

async function seedRound(
  admin: Admin,
  round: Round,
  players: string[],
  course: Awaited<ReturnType<typeof findCourse>>,
  name: string,
): Promise<string> {
  const now = new Date().toISOString();
  const [game] = rowsOf(
    'games',
    await admin
      .from('games')
      .insert({
        name,
        status: 'scheduled',
        game_mode: 'mixed_round',
        mode_config: round.config as never,
        course_id: course.course_id,
        tee_box_id: course.id,
        created_by: players[0],
        scheduled_tee_off_at: now,
        score_visibility: round.hidden ? 'reveal' : 'live',
      })
      .select('id'),
    1,
  );
  rowsOf(
    'game_players',
    await admin
      .from('game_players')
      .insert(
        players.map((user_id, i) => ({
          game_id: game.id,
          user_id,
          team_number: i + 1,
          flight_number: 1,
          // Nobody gets strokes, so the card alone decides who wins a hole.
          course_handicap: 0,
          raw_course_handicap: 0,
          full_course_handicap: 0,
          tee_gender: 'mens' as const,
          accepted_at: now,
        })),
      )
      .select('user_id'),
    PLAYERS.length,
  );
  rowsOf(
    'start',
    await admin.from('games').update({ status: 'active', started_at: now }).eq('id', game.id).select('id'),
    1,
  );
  const scores = players.flatMap((user_id, i) =>
    holesOf(round, i + 1).map((hole) => ({
      game_id: game.id,
      user_id,
      hole_number: hole,
      strokes: (course.parOf.get(hole) ?? 4) - (round.won[hole]?.includes(i + 1) ? 1 : 0),
      entered_by: user_id,
      client_updated_at: now,
    })),
  );
  if (scores.length > 0) {
    rowsOf('scores', await admin.from('scores').insert(scores).select('id'), scores.length);
  }
  // After the strokes: a delivered card takes no more of them.
  for (const user_id of players.filter((_, i) => round.delivered?.includes(i + 1))) {
    rowsOf(
      'delivered',
      await admin
        .from('game_players')
        .update({ submitted_at: now, submitted_by_user_id: user_id })
        .eq('game_id', game.id)
        .eq('user_id', user_id)
        .select('user_id'),
      1,
    );
  }
  return game.id;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const prefix = prefixFrom(args);
  // The target is checked before a client exists, and only staging passes.
  const target = supabaseTargetOf(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (target !== 'staging') {
    throw new Error(`Skriptet skriver bare til staging (${STAGING_SUPABASE_REF}). Adressen er: ${target}.`);
  }
  const admin = getAdminClient();
  if (args.includes('--slett')) return removeRounds(admin);

  for (const name of PLAYERS) {
    const user = ['add', '--email', emailOf(name), '--name', name, '--issue', '3209'];
    const res = spawnSync('node', ['scripts/dev-login-users.mjs', ...user], { encoding: 'utf8' });
    if (res.status !== 0) throw new Error(`dev-login-users add ${name}: ${res.stderr || res.stdout}`);
  }
  const players = await findPlayers(admin);
  if (players.length !== PLAYERS.length) {
    throw new Error(`users: ${players.length} rows, not ${PLAYERS.length}`);
  }
  const course = await findCourse(admin);

  for (const round of ROUNDS) {
    try {
      const name = `${prefix} ${round.name}`;
      console.log(`${await seedRound(admin, round, players, course, name)}  ${name}`);
    } catch (error) {
      // One refused round must not hide the others. The unknown part may be refused.
      process.exitCode = 1;
      console.error(`IKKE FERDIG  ${round.name}: ${error instanceof Error ? error.message : error}`);
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
