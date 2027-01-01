import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import type { LiveBoardStripAction } from '@/lib/leaderboard/liveBoard';
import { halfForRange, holeRangeForGame, rangeForSegment } from '@/lib/scoring/holeSegment';
import { firstHoleForRange } from './holeScope';
import { segmentCards } from './segmentCards';
import { findSegmentSibling } from './segmentSibling';
import { frontNineNotBegun, type SegmentSibling } from './segmentSiblingRules';

/**
 * My holes in the other half of a split cup day, while it is undelivered. Null
 * when the read fails: the button is then the one for a round nobody knows.
 */
export async function siblingHoles(match: SegmentSibling, userId: string): Promise<ReadonlySet<number> | null> {
  try {
    const cards = await segmentCards(getAdminClient(), [{ id: match.gameId, game_mode: match.gameMode }]);
    const card = cards.get(userId);
    return card ? new Set(card.filled.keys()) : null;
  } catch (err) {
    console.error('[siblingHoles] the other half of the day read failed', err);
    return null;
  }
}

/**
 * #3174: the game with holes 1–9 of a split cup day, asked from a full card for
 * holes 10–18, when I have not begun it: hole 1 there is next. Null otherwise,
 * and then the button is the delivery.
 */
export async function frontNineStart(
  userId: string,
  game: Parameters<typeof findSegmentSibling>[1],
): Promise<SegmentSibling | null> {
  if (game.tournamentId == null || halfForRange(game.holeRange) !== 'back9') return null;
  const match = await findSegmentSibling(userId, game);
  if (match == null || match.mySubmittedAt != null) return null;
  return frontNineNotBegun(game.holeRange, match, await siblingHoles(match, userId)) ? match : null;
}

/** The button in a board's strip, with {@link frontNineStart} before the delivery. */
export async function stripWithFrontNine(
  action: LiveBoardStripAction | null,
  userId: string,
  game: { id: string; tournament_id: string | null; source_game_id: string | null } & Parameters<typeof holeRangeForGame>[0],
): Promise<LiveBoardStripAction | null> {
  if (action?.kind !== 'submit') return action;
  const front = await frontNineStart(userId, {
    gameId: game.id,
    holeRange: holeRangeForGame(game),
    sourceGameId: game.source_game_id,
    tournamentId: game.tournament_id,
  }).catch((err: unknown) => {
    console.error('[stripWithFrontNine] the other half of the day read failed', err);
    return null;
  });
  if (!front) return action;
  const holeNumber = firstHoleForRange(rangeForSegment('front9'));
  return { kind: 'hole', holeNumber, href: `/games/${front.gameId}/holes/${holeNumber}` };
}
