import 'server-only';
import { after } from 'next/server';
import { startRestOfRound } from '@/lib/games/syncDerivedGamesStatus';
import { getAdminClient } from '@/lib/supabase/admin';
import type { CupSnapshot } from './getCupSnapshot';
import { leftBehindMatches } from './leftBehindMatches';

/**
 * Starts the matches their round started without, once the answer has been sent
 * (#3174). Somebody who runs the cup opened it, and not all of them may open a
 * match and start it there. Costs nothing when no match is left.
 *
 * Call it only behind the cup's own gate: it writes with the service role.
 */
export function startLeftBehindMatches(
  snapshot: Pick<CupSnapshot, 'leaderboard' | 'roundCards' | 'tournament'>,
): void {
  if (snapshot.tournament.status !== 'active') return;
  const roundIds = [...new Set(leftBehindMatches(snapshot).map((match) => match.sourceGameId))];
  if (roundIds.length === 0) return;
  after(async () => {
    for (const roundId of roundIds) await startRestOfRound(getAdminClient(), roundId);
  });
}
