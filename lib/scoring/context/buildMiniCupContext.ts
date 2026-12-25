import type { ScoringContext } from '@/lib/scoring/modes/types';
import { buildRoundRobinContext } from './buildRoundRobinContext';

/**
 * The minicup's `ScoringContext` from raw rows (#3199). The same rows as Round
 * Robin: four players where `team_number` is the seat 1–4, and a player who
 * leaves midway (a deleted account) stays, so the matches keep both sides.
 */
export function buildMiniCupContext(
  opts: Parameters<typeof buildRoundRobinContext>[0],
): ScoringContext {
  const ctx = buildRoundRobinContext(opts);
  return { ...ctx, game: { ...ctx.game, game_mode: 'mini_cup' } };
}
