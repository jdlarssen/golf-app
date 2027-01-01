import 'server-only';
import { randomBytes } from 'node:crypto';
import { completeHoles } from '@/lib/cup/matchStanding';
import { holeNumbersForRange } from '@/lib/games/holeScope';
import { groupOrder } from '@/lib/games/nextHole';
import { FULL_ROUND } from '@/lib/scoring/holeSegment';
import { cardModeOf, type GameMode } from '@/lib/scoring/modes/types';
import { APP_BASE_URL } from '@/lib/mail/i18n';
import { playerShortName } from '@/lib/names/playerName';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import type { ActiveLink, ScoringLinkGroup } from './linkGroup';
import { LINK_KEY_BYTES, SCORING_LINK_PATH } from './linkKey';

/**
 * The organiser's side of the scoring links (#3174): one per round card in a
 * cup. Every caller has asked `requireCupManager` first; these functions only
 * see to it that the card belongs to that cup.
 */

export type CreateLinkResult =
  | { ok: true; link: ActiveLink; isNew: boolean }
  | { ok: false; reason: 'not_found' | 'not_round_card' | 'finished' };

function newLinkKey(): string {
  return randomBytes(LINK_KEY_BYTES).toString('base64url');
}

function linkUrl(key: string): string {
  return `${APP_BASE_URL}${SCORING_LINK_PATH}#${key}`;
}

/** A round card is the whole course. */
const HOLES = holeNumbersForRange(FULL_ROUND);

/** The next hole somebody who has not delivered lacks strokes on, in the order the group plays, or the last one. */
function nextHole(entered: ReadonlySet<number>, complete: ReadonlySet<number>): number {
  return groupOrder(HOLES, 'first_tee', entered).find((hole) => !complete.has(hole)) ?? FULL_ROUND.to;
}

/** Every group in the cup with the link that works, if there is one, as `userId` sees it. */
export async function listScoringLinks(tournamentId: string, userId: string): Promise<ScoringLinkGroup[]> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('games')
    .select(
      `id, status, created_by, tournament_match_label, game_mode, mode_config,
       game_players(user_id, team_number, withdrawn_at, submitted_at, users!game_players_user_id_fkey(name, nickname)),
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
        .select('game_id, user_id, hole_number, strokes, client_updated_at, scoring_link_id')
        .in('game_id', data.map((game) => game.id))
        .not('strokes', 'is', null)
        .order('id')
        .range(from, to),
    'round card strokes',
  );

  return data.map((game) => {
    const players = game.game_players.filter((player) => player.withdrawn_at === null);
    const working = game.scoring_links.find((link) => link.revoked_at === null);
    const own = strokes.filter((stroke) => stroke.game_id === game.id);
    return {
      gameId: game.id,
      group: game.tournament_match_label,
      active: game.status === 'active',
      finished: game.status === 'finished',
      canStart: game.created_by === userId,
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
      link: working ? { url: linkUrl(working.link_key), createdAt: working.created_at } : null,
      hadLink: game.scoring_links.length > 0,
      linkStrokes: own
        .filter((stroke) => stroke.scoring_link_id !== null)
        .map((stroke) => ({
          userId: stroke.user_id,
          hole: stroke.hole_number,
          clientUpdatedAt: stroke.client_updated_at,
        })),
      nextHole: nextHole(
        new Set(own.map((stroke) => stroke.hole_number)),
        completeHoles(
          own.map((stroke) => ({ userId: stroke.user_id, holeNumber: stroke.hole_number, gross: stroke.strokes })),
          game.game_players.map((player) => ({
            userId: player.user_id,
            team: player.team_number,
            withdrawnAt: player.withdrawn_at,
            submittedAt: player.submitted_at,
          })),
          cardModeOf(game.game_mode as GameMode, game.mode_config),
        ),
      ),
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
 * organiser wants it, so that is true. A card that goes in the meantime is not:
 * a new save of the round has taken its link along to the new card.
 */
export async function turnOffScoringLink(tournamentId: string, gameId: string): Promise<boolean> {
  const admin = getAdminClient();
  const cardIsHere = async () => {
    const { data, error } = await admin
      .from('games')
      .select('id')
      .eq('id', gameId)
      .eq('tournament_id', tournamentId)
      .eq('is_round_card', true)
      .maybeSingle();
    if (error) throw new Error(`games: ${error.message}`);
    return data !== null;
  };
  if (!(await cardIsHere())) return false;

  const { data, error } = await admin
    .from('scoring_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('game_id', gameId)
    .is('revoked_at', null)
    .select('id');
  if (error) throw new Error(`scoring_links: ${error.message}`);
  return data.length > 0 || cardIsHere();
}

/** Does a link still open this card? It is deleted with the round (0275), so the delete page says so. */
export async function hasScoringLink(gameId: string): Promise<boolean> {
  const { data, error } = await getAdminClient().from('scoring_links').select('id').eq('game_id', gameId).is('revoked_at', null).maybeSingle();
  // The page never leaves out what goes with the round because a read failed.
  if (error) throw new Error(`scoring_links: ${error.message}`);
  return data !== null;
}
