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
 * One ball in a knockout for eight or sixteen. When some of the matches can be decided
 * afterwards, by the rule «Avgjør matchen» has, the line is about those: a match that
 * waits for its players gets them then. When none can, it is about every open match.
 */
export function openMatchesLine(view: KnockoutView, gameId: string, t: MiniCupT): string | null {
  const ball = view.balls.find((b) => b.gameId === gameId);
  if (!ball) return null;
  const open = ball.matches.filter((match) => match.status !== 'decided');
  const decidable = open.filter((match) => canDecideMatch(view, ball, match));
  const told = decidable.length > 0 ? decidable : open;
  if (told.length === 0) return null;
  return t('openMatches', { n: told.length, ...named(told[0].name), later: decidable.length > 0 ? 'yes' : 'no' });
}
