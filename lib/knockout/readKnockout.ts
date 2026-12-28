import 'server-only';
import { readInChunks } from '@/lib/notifications/inboxReads';
import { buildModeResultFromData, type GamePlayerRow } from '@/lib/scoring/buildModeResultFromData';
import type { GameModeConfig } from '@/lib/scoring/modes/types';
import { getAdminClient } from '@/lib/supabase/admin';
import { COURSE_HOLES_SELECT, SCORES_SELECT, type CourseHoleRow } from '@/lib/supabase/queryFragments';
import { displayNameForOthers } from '@/lib/users/displayName';
import type { BallSeats } from './bracket';
import type { KnockoutRound, KnockoutRound2For, KnockoutSize } from './setup';
import { buildKnockoutView, type KnockoutView } from './view';

// The one place that reads a whole knockout (#3199). The app's route, the web
// page and the server code for round 2 all ask here, so they agree on who meets
// whom.
//
// It reads with the service role, and does not ask who wants to know. A caller
// answers that before anything from here is sent on: the route for one knockout
// with `can_view_knockout` (0289), the two that change it with `organiserRefusal`.

const GAME_COLUMNS =
  'id, status, scheduled_tee_off_at, started_at, timezone, ended_at, game_mode, mode_config, course_id, hole_from, hole_to, source_game_id, hcp_allowance_pct, evening_reminder';

/** What round 2 needs from a ball besides the view: the row exactly as it was read. */
export type ReadBall = { gameId: string; round: KnockoutRound; ball: number } & GameRow;
type GameRow = Awaited<ReturnType<typeof readGames>>[number];

export type KnockoutRow = {
  id: string;
  name: string;
  created_by: string;
  size: number;
  tie: string;
  round2_for: string;
};

type ReadKnockout = { view: KnockoutView; knockout: KnockoutRow; balls: ReadBall[] };

/** `null` for one that does not exist. Throws when something cannot be read. */
export async function readKnockout(id: string): Promise<KnockoutView | null> {
  return (await readKnockoutWithRows(id))?.view ?? null;
}

export async function readKnockoutWithRows(id: string): Promise<ReadKnockout | null> {
  return (await readKnockouts([id]))[0] ?? null;
}

/**
 * Several at once, in the order of `ids`, without those that do not exist. All of
 * them are read together: one question per table, however many there are, until a
 * list is too long for one address (`readInChunks`).
 */
export async function readKnockouts(ids: readonly string[]): Promise<ReadKnockout[]> {
  const admin = getAdminClient();
  const [knockouts, links] = await Promise.all([
    readRows('knockouts', ids, (slice) =>
      admin.from('knockouts').select('id, name, created_by, size, tie, round2_for').in('id', slice),
    ),
    readRows('balls', ids, (slice) =>
      admin.from('knockout_balls').select('knockout_id, round_no, ball_no, game_id, places').in('knockout_id', slice),
    ),
  ]);
  const games = await readGamesWithCards(links.map((link) => link.game_id));
  const [holes, people] = await Promise.all([
    readRows(
      'holes',
      games.flatMap(({ game }) => game.course_id ?? []),
      (slice) =>
        admin.from('course_holes').select(`course_id, ${COURSE_HOLES_SELECT}`).in('course_id', slice).order('hole_number'),
      COURSES_AT_ONCE,
    ),
    readRows(
      'players',
      [
        ...knockouts.map((knockout) => knockout.created_by),
        ...games.flatMap(({ players }) => players.map((player) => player.user_id)),
        ...links.flatMap((link) => link.places ?? []),
      ],
      (slice) => admin.from('users').select('id, name, nickname, deleted_at').in('id', slice),
    ),
  ]);

  const gameOf = new Map(games.map((read) => [read.game.id, read]));
  const personOf = new Map(people.map((user) => [user.id, user]));
  const knockoutOf = new Map(knockouts.map((knockout) => [knockout.id, knockout]));

  return ids.flatMap((id) => {
    const knockout = knockoutOf.get(id);
    if (!knockout) return [];
    // A link without its game was deleted between the two reads, so the ball is gone.
    const balls = links.flatMap((link) => {
      const read = link.knockout_id === id && gameOf.get(link.game_id);
      return read ? [withResult(read, link, holes.filter((hole) => hole.course_id === read.game.course_id))] : [];
    });
    const userIds = balls.flatMap(({ input }) => [
      ...(input.result?.players.map((p) => p.userId) ?? []),
      ...(input.lockedOrder ?? []),
    ]);
    const known = [...new Set([knockout.created_by, ...userIds])].flatMap((userId) => personOf.get(userId) ?? []);
    const view = buildKnockoutView({
      id: knockout.id,
      name: knockout.name,
      createdBy: knockout.created_by,
      // The CHECKs on `knockouts` hold these two to the lists in setup.ts.
      size: knockout.size as KnockoutSize,
      round2For: knockout.round2_for as KnockoutRound2For,
      organiserGone: personOf.get(knockout.created_by)?.deleted_at !== null,
      balls: balls.map(({ input }) => input),
      players: Object.fromEntries(known.map((user) => [user.id, { name: displayNameForOthers({ ...user, email: null }) }])),
    });
    return { view, knockout, balls: balls.map(({ row }) => row) };
  });
}

/** 18 holes each, so one answer stays under the 1,000 rows the server gives. */
const COURSES_AT_ONCE = 50;

async function readRows<R>(what: string, ids: readonly string[], read: Parameters<typeof readInChunks<R>>[1], size?: number) {
  try {
    return await readInChunks(ids, read, size);
  } catch (error) {
    throw new Error(`readKnockout ${what}: ${(error as { message: string }).message}`, { cause: error });
  }
}

/**
 * The players and the strokes come inside their game. The 1,000 rows one answer
 * holds are then the games, and the strokes of a ball are at most 72.
 */
async function readGamesWithCards(ids: string[]) {
  const rows = await readRows('games', ids, (slice) =>
    getAdminClient()
      .from('games')
      .select(
        `${GAME_COLUMNS}, game_players(user_id, team_number, flight_number, course_handicap, raw_course_handicap, tee_gender, withdrawn_at, users!game_players_user_id_fkey(name, nickname)), scores(${SCORES_SELECT})`,
      )
      .in('id', slice)
      .order('id', { referencedTable: 'scores' })
      .overrideTypes<{ mode_config: GameModeConfig; game_players: GamePlayerRow[] }[]>(),
  );
  return rows.map(({ game_players, scores, ...game }) => ({ game, players: game_players, scores }));
}

/** The games as the engine and `link_knockout_round` need them. */
export async function readGames(ids: string[]) {
  if (ids.length === 0) return [];
  const { data, error } = await getAdminClient()
    .from('games')
    .select(GAME_COLUMNS)
    .in('id', ids)
    // The engine reads the setup itself, and plays no matches on a broken one.
    .overrideTypes<{ mode_config: GameModeConfig }[]>();
  if (error) throw new Error(`readKnockout games: ${error.message}`);
  return data;
}

type LinkRow = { round_no: number; ball_no: number; game_id: string; places: string[] | null };
type GameWithCards = Awaited<ReturnType<typeof readGamesWithCards>>[number];

function withResult({ game, players, scores }: GameWithCards, link: LinkRow, holes: CourseHoleRow[]) {
  // 0289 links no other format, no ball without a course, and none that borrows another game's strokes.
  const { course_id } = game;
  const result = course_id && buildModeResultFromData({ ...game, course_id, game_mode: 'mini_cup' }, players, holes, scores);
  const at = { round: link.round_no as KnockoutRound, ball: link.ball_no, gameId: game.id };
  return {
    row: { ...at, ...game },
    input: {
      ...at,
      status: game.status,
      teeOffAt: game.scheduled_tee_off_at,
      startedAt: game.started_at,
      timeZone: game.timezone,
      // The CHECK on `places` holds it to four.
      lockedOrder: link.places as BallSeats | null,
      result: result && result.kind === 'mini_cup' ? result : null,
    },
  };
}
