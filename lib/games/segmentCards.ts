import 'server-only';
import type { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import type { GameMode } from '@/lib/scoring/modes/types';
import { halfForRange, holeRangeForGame } from '@/lib/scoring/holeSegment';
import { ownedScoresByPlayer, type FilledRosterRow } from './filledHoles';
import { sameDayHalfHosts } from './segmentSibling';
import { segmentCard, type SegmentCard } from './segmentSiblingRules';

type AdminClient = ReturnType<typeof getAdminClient>;

/**
 * #3174: the undelivered cards in `hosts`, the games with one half of a split
 * cup day, per active player. The one delivery locks both halves (#1466), so
 * whoever asks a player to deliver looks at the other half here first. A player
 * without an entry has delivered that half, or does not play it. So does a
 * player in two of the games, as in `pickSiblingCandidate`.
 *
 * A failed read throws: it must read neither as «nothing left» nor as «nothing
 * played».
 */
export async function segmentCards(
  admin: AdminClient,
  hosts: readonly { id: string; game_mode: GameMode }[],
): Promise<Map<string, SegmentCard>> {
  const ids = hosts.map((host) => host.id);
  const { data: roster, error } = await admin
    .from('game_players')
    .select('game_id, user_id, team_number, submitted_at, withdrawn_at')
    .in('game_id', ids)
    .returns<(FilledRosterRow & { game_id: string; submitted_at: string | null })[]>();
  if (error) throw new Error(`segmentCards players: ${error.message}`);
  const scores = await selectAllRows(
    (from, to) =>
      admin
        .from('scores')
        .select('game_id, user_id, hole_number, updated_at, client_updated_at')
        .in('game_id', ids)
        .not('strokes', 'is', null)
        .order('id')
        .range(from, to)
        .returns<{ game_id: string; user_id: string; hole_number: number; updated_at: string; client_updated_at: string }[]>(),
    'segmentCards scores',
  );

  const active = (roster ?? []).filter((p) => p.withdrawn_at == null);
  const cards = new Map<string, SegmentCard>();
  for (const host of hosts) {
    const owned = ownedScoresByPlayer({
      players: (roster ?? []).filter((p) => p.game_id === host.id),
      scores: scores.filter((s) => s.game_id === host.id),
      mode: host.game_mode,
    });
    for (const player of active) {
      if (player.game_id !== host.id || player.submitted_at != null) continue;
      if (active.filter((p) => p.user_id === player.user_id).length > 1) continue;
      cards.set(player.user_id, segmentCard(owned.get(player.user_id) ?? []));
    }
  }
  return cards;
}

/**
 * {@link segmentCards} for the cup day of `game`, when `game` is holes 10–18.
 * `undefined`, without a read, for every other game. The reminders ask here, as
 * they ask `undeliveredBack9SiblingUserIds` for the other half.
 */
export async function undeliveredFrontNineCards(
  admin: AdminClient,
  game: Parameters<typeof sameDayHalfHosts>[1],
): Promise<Map<string, SegmentCard> | undefined> {
  if (halfForRange(holeRangeForGame(game)) !== 'back9' || game.tournament_id == null) return undefined;
  // Nobody can enter a stroke in a game that is not active, so it is nothing to wait for.
  const hosts = (await sameDayHalfHosts(admin, game, 'front9')).filter((host) => host.status === 'active');
  return hosts.length === 0 ? undefined : segmentCards(admin, hosts);
}
