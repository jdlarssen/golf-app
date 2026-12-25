import 'server-only';
import { submitScorecardCore } from '@/lib/games/submitScorecardCore';
import { deliveryCoversWholeTeam } from '@/lib/games/teamDelivery';
import type { GameMode } from '@/lib/scoring/modes/types';
import { getAdminClient } from '@/lib/supabase/admin';
import type { LinkCard } from './types';

/**
 * Whether the link may deliver these cards: guests on this card, and nobody
 * else. A player with an account delivers in the app.
 */
export function mayDeliver(card: LinkCard, playerIds: readonly string[]): boolean {
  const guests = new Set(card.players.filter((player) => player.isGuest).map((player) => player.id));
  return playerIds.length > 0 && playerIds.every((id) => guests.has(id));
}

export type DeliverGuestsResult =
  | { ok: true; delivered: string[] }
  | { ok: false; reason: 'finished' | 'failed' };

/**
 * Delivers the guests' cards with the core every other delivery uses, so the
 * matches, the caches and the organiser's notices follow. The caller has
 * checked the key and `mayDeliver`. A card that is already delivered counts as
 * delivered, so a second try after a lost answer is safe.
 */
export async function deliverGuests(
  gameId: string,
  playerIds: readonly string[],
): Promise<DeliverGuestsResult> {
  const admin = getAdminClient();
  const { data: game, error } = await admin.from('games').select('game_mode').eq('id', gameId).single();
  if (error) throw new Error(`games: ${error.message}`);
  // One delivery covers the whole team in these formats, also a teammate with an
  // account, whom the link may not deliver for. A round card is not one of them:
  // there each player delivers their own card, also with team ball on some holes.
  if (deliveryCoversWholeTeam(game.game_mode as GameMode)) {
    throw new Error('a team-ball round has no delivery by link');
  }

  const delivered: string[] = [];
  // One at a time: «Alle har levert» goes out once, from the last card.
  for (const playerId of playerIds) {
    const result = await submitScorecardCore(admin, gameId, playerId);
    if (!result.ok) {
      // Withdrawn since the page was read: nothing to deliver for that guest.
      if (result.reason === 'withdrawn' || result.reason === 'not_player') continue;
      return { ok: false, reason: result.reason === 'not_active' ? 'finished' : 'failed' };
    }
    delivered.push(playerId);
  }
  return { ok: true, delivered };
}
