import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { playerShortName } from '@/lib/names/playerName';
import type { LinkCard, LinkPlayer, LinkState, LinkStroke } from './types';

/** The round behind a key that works, or null. */
export type FoundLink = { linkId: string; gameId: string };

/**
 * A wrong key, a link that is turned off and one that is replaced all give
 * null: the caller cannot tell them apart, and neither can someone who guesses.
 * Looked up with a function, never with a filter, so the key is not in the
 * address of the request to the database (0275).
 */
export async function findLink(key: string): Promise<FoundLink | null> {
  const { data, error } = await getAdminClient().rpc('find_scoring_link', { p_link_key: key });
  if (error) throw new Error(`find_scoring_link: ${error.message}`);
  const row = data?.[0];
  return row ? { linkId: row.link_id, gameId: row.game_id } : null;
}

const PAR_BY_TEE = { mens: 'par_mens', ladies: 'par_ladies', juniors: 'par_juniors' } as const;

/**
 * What the page may show for a round, read with the service role. A finished
 * round gives no names and no strokes. A player who has withdrawn is not on the
 * card. The columns are the whole answer to «what does a link show»: add none
 * without asking whether a stranger with the link may see it.
 */
export async function readLinkState(gameId: string): Promise<LinkState> {
  const admin = getAdminClient();
  const { data: game, error: gameError } = await admin
    .from('games')
    .select('id, name, status, course_id, tournament_id, tournament_match_label, scheduled_tee_off_at, timezone')
    .eq('id', gameId)
    .maybeSingle();
  if (gameError) throw new Error(`games: ${gameError.message}`);
  // Deleted between the lookup and this read: the link went with it.
  if (!game) return { state: 'link_off' };
  if (game.status === 'finished') return { state: 'finished' };

  const [cup, holes, players, scores] = await Promise.all([
    game.tournament_id
      ? admin.from('tournaments').select('name').eq('id', game.tournament_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    game.course_id
      ? admin
          .from('course_holes')
          .select('hole_number, stroke_index, par_mens, par_ladies, par_juniors')
          .eq('course_id', game.course_id)
          .order('hole_number')
      : Promise.resolve({ data: [], error: null }),
    admin
      .from('game_players')
      .select(
        'user_id, team_number, tee_gender, submitted_at, users!game_players_user_id_fkey(name, nickname, is_guest)',
      )
      .eq('game_id', gameId)
      .is('withdrawn_at', null),
    admin
      .from('scores')
      .select('user_id, hole_number, strokes, client_updated_at')
      .eq('game_id', gameId)
      .not('strokes', 'is', null),
  ]);
  const failed = cup.error ?? holes.error ?? players.error ?? scores.error;
  if (failed) throw new Error(`round card: ${failed.message}`);

  const holeRows = holes.data ?? [];
  if (holeRows.length !== 18) throw new Error(`round card: ${holeRows.length} holes on the course`);

  const strokesByPlayer = new Map<string, Record<number, LinkStroke>>();
  for (const row of scores.data ?? []) {
    if (row.strokes === null) continue;
    const own = strokesByPlayer.get(row.user_id) ?? {};
    own[row.hole_number] = { strokes: row.strokes, at: row.client_updated_at };
    strokesByPlayer.set(row.user_id, own);
  }

  const rows = players.data ?? [];
  const cardPlayers = rows
    .map((row): LinkPlayer & { team: number } => ({
      id: row.user_id,
      name:
        playerShortName(
          row.users,
          rows.filter((other) => other !== row).map((other) => other.users?.name),
        ) ?? '',
      isGuest: row.users?.is_guest === true,
      delivered: row.submitted_at !== null,
      pars: holeRows.map((hole) => hole[PAR_BY_TEE[row.tee_gender]]),
      strokes: strokesByPlayer.get(row.user_id) ?? {},
      team: row.team_number ?? 0,
    }))
    // PostgREST gives the rows in no set order; the same card must look the
    // same on every phone and after every fetch.
    .sort((a, b) => a.team - b.team || a.name.localeCompare(b.name, 'nb') || a.id.localeCompare(b.id));

  const card: LinkCard = {
    id: game.id,
    cupName: cup.data?.name ?? game.name,
    group: game.tournament_match_label,
    teeOffAt: game.scheduled_tee_off_at,
    timezone: game.timezone,
    strokeIndexes: holeRows.map((hole) => hole.stroke_index),
    players: cardPlayers.map((player) => ({
      id: player.id,
      name: player.name,
      isGuest: player.isGuest,
      delivered: player.delivered,
      pars: player.pars,
      strokes: player.strokes,
    })),
  };
  return { state: game.status === 'active' ? 'active' : 'not_started', card };
}
