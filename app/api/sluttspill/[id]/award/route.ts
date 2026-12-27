import { NextResponse, type NextRequest } from 'next/server';
import { jsonObject } from '@/lib/cup/cupRouteGate';
import { awardMatch } from '@/lib/knockout/awardMatch';
import { answerError, forUser, isGlobalAdmin, refused } from '@/lib/knockout/knockoutRoute';
import { readId } from '@/lib/knockout/roundPlan';

// The organiser decides a match nobody won (#3199).
//
//   POST  AwardMatchRequest
//         200 { resultUpdated } · 400 invalid_request · 401 unauthorized · 500 save_failed
//         a refusal from `awardMatch`: { error }, see `knockoutRoute.ts`
//
// `resultUpdated: false`: the choice is stored, but the history may still show the
// old result. The same POST once more tries again.
export const maxDuration = 60;

export function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return forUser(request, 'save_failed', async (userId) => {
    const id = readId((await ctx.params).id);
    if (!id) return answerError('not_found', 404);
    const body = await jsonObject(request);
    const { matchId } = body;
    const gameId = readId(body.gameId);
    const winnerUserId = readId(body.winnerUserId);
    const shownWinnerUserId = body.shownWinnerUserId === null ? null : (readId(body.shownWinnerUserId) ?? undefined);
    if (!gameId || !winnerUserId || typeof matchId !== 'string' || shownWinnerUserId === undefined) {
      return answerError('invalid_request', 400);
    }
    const result = await awardMatch({
      actorId: userId,
      isAdmin: await isGlobalAdmin(userId),
      knockoutId: id,
      gameId,
      matchId,
      winnerUserId,
      shownWinnerUserId,
    });
    return result.ok ? NextResponse.json({ resultUpdated: result.resultUpdated }) : refused(result);
  });
}
