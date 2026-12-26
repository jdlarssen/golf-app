import type { ScoringContext } from '@/lib/scoring/modes/types';
import { buildRoundRobinContext, type RoundRobinContextPlayerRow } from './buildRoundRobinContext';

/** Round Robin's row, and whether the player withdrew. */
export interface MixedRoundContextPlayerRow extends RoundRobinContextPlayerRow {
  withdrawn_at: string | null;
}

/**
 * The `ScoringContext` of a round with new teams along the way, from raw rows
 * (#3209). The same rows as Round Robin: `team_number` is the seat 1–4. A player
 * who withdrew stays in `players` and is named in `withdrawnUserIds`, since the
 * points they won stand and the holes they played still count for the others.
 */
export function buildMixedRoundContext(
  opts: Omit<Parameters<typeof buildRoundRobinContext>[0], 'players'> & {
    players: MixedRoundContextPlayerRow[];
  },
): ScoringContext {
  const ctx = buildRoundRobinContext(opts);
  return {
    ...ctx,
    game: { ...ctx.game, game_mode: 'mixed_round' },
    withdrawnUserIds: opts.players.filter((p) => p.withdrawn_at != null).map((p) => p.user_id),
  };
}
