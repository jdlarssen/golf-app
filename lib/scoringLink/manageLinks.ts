import 'server-only';
import { randomBytes } from 'node:crypto';
import { APP_BASE_URL } from '@/lib/mail/i18n';
import { playerShortName } from '@/lib/names/playerName';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import { LINK_KEY_BYTES, SCORING_LINK_PATH } from './linkKey';

/**
 * The organiser's side of the scoring links (#3174): one per round card in a
 * cup. Every caller has asked `requireCupManager` first; these functions only
 * see to it that the card belongs to that cup.
 */

/** A link that works. `url` holds the key: give it to the organiser only. */
export type ActiveLink = { url: string; createdAt: string };

/**
 * A hole whose number came through the link. `clientUpdatedAt` is the stroke's own
 * clock: the app marks its number only while it is that very stroke, so a
 * correction loses the mark at once, also without a network.
 */
export type LinkStroke = { userId: string; hole: number; clientUpdatedAt: string };

export type ScoringLinkGroup = {
  gameId: string;
  /** «Gruppe 1», or null. */
  group: string | null;
  finished: boolean;
  /** First names, in the card's order. */
  players: string[];
  /** Null when no link works: never made, or turned off. */
  link: ActiveLink | null;
  /** Also after the link is turned off: the strokes stay. */
  linkStrokes: LinkStroke[];
};

export type CreateLinkResult =
  | { ok: true; link: ActiveLink; isNew: boolean }
  | { ok: false; reason: 'not_found' | 'not_round_card' | 'finished' };

function newLinkKey(): string {
  return randomBytes(LINK_KEY_BYTES).toString('base64url');
}

function linkUrl(key: string): string {
  return `${APP_BASE_URL}${SCORING_LINK_PATH}#${key}`;
}

/** Every group in the cup with the link that works, if there is one. */
export async function listScoringLinks(tournamentId: string): Promise<ScoringLinkGroup[]> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('games')
    .select(
      `id, status, tournament_match_label,
       game_players(team_number, withdrawn_at, users!game_players_user_id_fkey(name, nickname)),
       scoring_links(link_key, created_at, revoked_at)`,
    )
    .eq('tournament_id', tournamentId)
    .eq('is_round_card', true)
    .order('created_at')
    .order('id');
  if (error) throw new Error(`scoring links: ${error.message}`);
  if (data.length === 0) return [];

  const strokes = await selectAllRows(
    (from, to) =>
      admin
        .from('scores')
        .select('game_id, user_id, hole_number, client_updated_at')
        .in('game_id', data.map((game) => game.id))
        .not('scoring_link_id', 'is', null)
        .not('strokes', 'is', null)
        .order('id')
        .range(from, to),
    'scoring link strokes',
  );

  return data.map((game) => {
    const players = game.game_players.filter((player) => player.withdrawn_at === null);
    const active = game.scoring_links.find((link) => link.revoked_at === null);
    return {
      gameId: game.id,
      group: game.tournament_match_label,
      finished: game.status === 'finished',
      players: players
        .map((player) => ({
          team: player.team_number ?? 0,
          name:
            playerShortName(
              player.users,
              players.filter((other) => other !== player).map((other) => other.users?.name),
            ) ?? '',
        }))
        .sort((a, b) => a.team - b.team || a.name.localeCompare(b.name, 'nb'))
        .map((player) => player.name),
      link: active ? { url: linkUrl(active.link_key), createdAt: active.created_at } : null,
      linkStrokes: strokes
        .filter((stroke) => stroke.game_id === game.id)
        .map((stroke) => ({
          userId: stroke.user_id,
          hole: stroke.hole_number,
          clientUpdatedAt: stroke.client_updated_at,
        })),
    };
  });
}

/**
 * The group's link. `replace` makes a new one and stops the old one in the same
 * transaction; without it, the link that already works is returned.
 */
export async function createScoringLink(
  tournamentId: string,
  gameId: string,
  replace: boolean,
): Promise<CreateLinkResult> {
  const { data, error } = await getAdminClient().rpc('create_scoring_link', {
    p_tournament_id: tournamentId,
    p_game_id: gameId,
    p_link_key: newLinkKey(),
    p_replace: replace,
  });
  if (error) throw new Error(`create_scoring_link: ${error.message}`);
  const row = data?.[0];
  switch (row?.outcome) {
    case 'ok':
      return {
        ok: true,
        link: { url: linkUrl(row.active_key), createdAt: row.active_since },
        isNew: row.is_new,
      };
    case 'not_found':
    case 'not_round_card':
    case 'finished':
      return { ok: false, reason: row.outcome };
    default:
      throw new Error('create_scoring_link: unknown answer');
  }
}

/**
 * Stops the link at once; strokes already entered stay. False when the card is
 * not in this cup. A card without a link that works is already where the
 * organiser wants it, so that is true.
 */
export async function turnOffScoringLink(tournamentId: string, gameId: string): Promise<boolean> {
  const admin = getAdminClient();
  const { data: game, error: gameError } = await admin
    .from('games')
    .select('id')
    .eq('id', gameId)
    .eq('tournament_id', tournamentId)
    .eq('is_round_card', true)
    .maybeSingle();
  if (gameError) throw new Error(`games: ${gameError.message}`);
  if (!game) return false;

  const { error } = await admin
    .from('scoring_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('game_id', gameId)
    .is('revoked_at', null)
    .select('id');
  if (error) throw new Error(`scoring_links: ${error.message}`);
  return true;
}
