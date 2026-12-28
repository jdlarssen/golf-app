// What the organiser is told before finishing a round with matches nobody has won
// (#3199). It never stops the finish.
//
// Pure file, no server imports: the app bundles it through Metro.
import type { MiniCupT } from '@/lib/leaderboard/miniCupText';
import type { MiniCupResult } from '@/lib/scoring/modes/miniCup';
import { named } from './listText';
import { canDecideMatch, type KnockoutView } from './view';

/** Four players: the final and the bronze final. Nobody can decide them afterwards. */
export function openFinalsLine({ matches }: MiniCupResult, t: MiniCupT): string | null {
  const open = matches.filter(({ id, status }) => (id === 'final' || id === 'bronze') && status !== 'decided');
  if (open.length === 0) return null;
  return t('openFinals', { match: open.length === 1 ? open[0].id : 'both' });
}

/**
 * One ball in a knockout for eight or sixteen. It says that the matches can be decided
 * afterwards only when that is true of every one of them now, by the rule «Avgjør
 * matchen» has. A match that waits for its players is not one to promise.
 */
export function openMatchesLine(view: KnockoutView, gameId: string, t: MiniCupT): string | null {
  const ball = view.balls.find((b) => b.gameId === gameId);
  const open = ball?.matches.filter((match) => match.status !== 'decided') ?? [];
  if (!ball || open.length === 0) return null;
  const canDecide = open.every((match) => canDecideMatch(view, ball, match));
  return t('openMatches', { n: open.length, ...named(open[0].name), later: canDecide ? 'yes' : 'no' });
}
