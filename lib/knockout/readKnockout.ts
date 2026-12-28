import 'server-only';
import { buildModeResultForGame } from '@/lib/scoring/buildModeResultForGame';
import type { GameModeConfig } from '@/lib/scoring/modes/types';
import { getAdminClient } from '@/lib/supabase/admin';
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

/** `null` for one that does not exist. Throws when something cannot be read. */
export async function readKnockout(id: string): Promise<KnockoutView | null> {
  return (await readKnockoutWithRows(id))?.view ?? null;
}

export async function readKnockoutWithRows(
  id: string,
): Promise<{ view: KnockoutView; knockout: KnockoutRow; balls: ReadBall[] } | null> {
  const admin = getAdminClient();
  const [knockoutRes, linksRes] = await Promise.all([
    admin.from('knockouts').select('id, name, created_by, size, tie, round2_for').eq('id', id).maybeSingle(),
    admin.from('knockout_balls').select('round_no, ball_no, game_id, places').eq('knockout_id', id),
  ]);
  if (knockoutRes.error) throw new Error(`readKnockout: ${knockoutRes.error.message}`);
  if (linksRes.error) throw new Error(`readKnockout balls: ${linksRes.error.message}`);
  const knockout = knockoutRes.data;
  if (!knockout) return null;

  const games = new Map((await readGames(linksRes.data.map((link) => link.game_id))).map((g) => [g.id, g]));
  // A link without its game was deleted between the two reads, so the ball is gone.
  const balls = await Promise.all(
    linksRes.data.flatMap((link) => {
      const game = games.get(link.game_id);
      return game ? [withResult(game, link)] : [];
    }),
  );
  const userIds = balls.flatMap(({ input }) => [
    ...(input.result?.players.map((p) => p.userId) ?? []),
    ...(input.lockedOrder ?? []),
  ]);
  const { players, isPresent } = await readPeople([...new Set([knockout.created_by, ...userIds])]);

  const view = buildKnockoutView({
    id: knockout.id,
    name: knockout.name,
    createdBy: knockout.created_by,
    // The CHECKs on `knockouts` hold these two to the lists in setup.ts.
    size: knockout.size as KnockoutSize,
    round2For: knockout.round2_for as KnockoutRound2For,
    organiserGone: !isPresent(knockout.created_by),
    balls: balls.map(({ input }) => input),
    players,
  });
  return { view, knockout, balls: balls.map(({ row }) => row) };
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

async function withResult(game: GameRow, link: LinkRow) {
  // 0289 links no other format, and no ball without a course.
  const { course_id } = game;
  const result =
    course_id && (await buildModeResultForGame(getAdminClient(), { ...game, course_id, game_mode: 'mini_cup' }));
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

async function readPeople(ids: string[]) {
  const { data, error } = await getAdminClient()
    .from('users')
    .select('id, name, nickname, deleted_at')
    .in('id', ids);
  if (error) throw new Error(`readKnockout players: ${error.message}`);
  const present = new Set(data.filter((user) => user.deleted_at === null).map((user) => user.id));
  return {
    players: Object.fromEntries(data.map((user) => [user.id, { name: displayNameForOthers({ ...user, email: null }) }])),
    isPresent: (id: string) => present.has(id),
  };
}
