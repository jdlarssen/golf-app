import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { roundGroupNumber } from '@/lib/cup/roundPlan';
import type { Database } from '@/lib/database.types';

/** What the delete of an old round gives back per scorecard: its links went with it. */
export const REMOVED_CARD_COLUMNS =
  'id, tournament_match_label, game_players(user_id), scoring_links(link_key, created_at, revoked_at)';

type RemovedCard = {
  tournament_match_label: string | null;
  game_players: { user_id: string }[];
  scoring_links: { link_key: string; created_at: string; revoked_at: string | null }[];
};

/**
 * The links that worked on the old scorecards go on to the new ones (#3174), so
 * a phone that has the link open keeps its card. Only for exactly the same four
 * players: otherwise a link could open the card of people it was never given
 * for. It is then written as turned off on the card with the same group number,
 * and the organiser's list offers a new one. A link that was off stays gone.
 *
 * Answers with how many links the organiser has to share again. `newCards` is
 * the new round in group order.
 *
 * The key is a secret: a unique violation has it in `details`, so only the
 * error's code is logged.
 */
export async function carryScoringLinks(
  admin: SupabaseClient<Database>,
  removed: readonly RemovedCard[],
  newCards: readonly { id: string; userIds: readonly string[] }[],
): Promise<number> {
  const four = (userIds: readonly string[]) => [...userIds].sort().join();
  const rows = removed.flatMap((old) => {
    const link = old.scoring_links.find((candidate) => candidate.revoked_at === null);
    if (!link) return [];
    const players = four(old.game_players.map((player) => player.user_id));
    const same = newCards.find((card) => four(card.userIds) === players);
    const card = same ?? newCards[(roundGroupNumber(old.tournament_match_label) ?? 0) - 1];
    if (!card) return [];
    const { link_key, created_at } = link;
    return [{ game_id: card.id, link_key, created_at, revoked_at: same ? null : new Date().toISOString() }];
  });
  if (rows.length === 0) return 0;

  const { error } = await admin.from('scoring_links').insert(rows);
  if (error) {
    console.error('[scoringLink] links not carried to the new round', { code: error.code, links: rows.length });
    return rows.length;
  }
  return rows.filter((row) => row.revoked_at !== null).length;
}
