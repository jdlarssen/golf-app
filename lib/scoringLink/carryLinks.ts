import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';

/** What the delete of an old round gives back per scorecard: its links went with it. */
export const REMOVED_CARD_COLUMNS = 'id, game_players(user_id), scoring_links(link_key, created_at, revoked_at)';

type RemovedCard = {
  game_players: { user_id: string }[];
  scoring_links: { link_key: string; created_at: string; revoked_at: string | null }[];
};

/**
 * The links that worked on the old scorecards go on to the new ones (#3174), so
 * a phone that has the link open keeps its card. Only for exactly the same four
 * players: otherwise a link could open the card of people it was never given
 * for. It is then written as turned off on the card most of them are on now, and
 * the organiser's list offers a new one. A card without a link that works keeps
 * its newest one, still off, so the list knows that one was shared.
 *
 * Answers with how many links that worked the organiser has to share again.
 *
 * The key is a secret: a unique violation has it in `details`, so only the
 * error's code is logged.
 */
export async function carryScoringLinks(
  admin: SupabaseClient<Database>,
  removed: readonly RemovedCard[],
  newCards: readonly { id: string; userIds: readonly string[] }[],
): Promise<number> {
  const now = new Date().toISOString();
  let worked = 0;
  const rows = removed.flatMap((old) => {
    // The one that works, or else the one turned off last.
    const [link] = [...old.scoring_links].sort((a, b) => (b.revoked_at ?? '9').localeCompare(a.revoked_at ?? '9'));
    const players = new Set(old.game_players.map((player) => player.user_id));
    const [card] = newCards
      .map(({ id, userIds }) => ({ id, size: userIds.length, shared: userIds.filter((user) => players.has(user)).length }))
      .sort((a, b) => b.shared - a.shared);
    if (!link || !card?.shared) return [];
    if (link.revoked_at === null) worked += 1;
    const same = card.shared === players.size && card.shared === card.size;
    const { link_key, created_at, revoked_at } = link;
    return [{ game_id: card.id, link_key, created_at, revoked_at: revoked_at ?? (same ? null : now) }];
  });
  if (rows.length === 0) return 0;

  const { error } = await admin.from('scoring_links').insert(rows);
  if (error) {
    console.error('[scoringLink] links not carried to the new round', { code: error.code, links: rows.length });
    return worked;
  }
  return rows.filter((row) => row.revoked_at === now).length;
}

/**
 * The same rule for a swap (#3174): the scorecard keeps its id, but not its four
 * players, so a link that works is turned off. Answers with how many the
 * organiser has to share again. Not knowing counts too: the list shows what is on.
 */
export async function turnOffLinksAfterSwap(admin: SupabaseClient<Database>, cardIds: string[]): Promise<number> {
  if (cardIds.length === 0) return 0;
  const { data, error } = await admin
    .from('scoring_links')
    .update({ revoked_at: new Date().toISOString() })
    .in('game_id', cardIds)
    .is('revoked_at', null)
    .select('id');
  if (error) {
    console.error('[scoringLink] links not turned off after a swap', { code: error.code });
    return cardIds.length;
  }
  return data.length;
}
