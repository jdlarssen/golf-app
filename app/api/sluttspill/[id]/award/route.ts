import { NextResponse, type NextRequest } from 'next/server';
import { jsonObject } from '@/lib/cup/cupRouteGate';
import { awardMatch } from '@/lib/knockout/awardMatch';
import { answerError, forUser, isGlobalAdmin, refused } from '@/lib/knockout/knockoutRoute';
import { isUuid } from '@/lib/url/isUuid';

// The organiser decides a match nobody won (#3199).
//
//   POST  { gameId, matchId, winnerUserId }
//         200 { resultUpdated } · 400 invalid_request · 401 unauthorized · 500 save_failed
//         a refusal from `awardMatch`: { error }, see `knockoutRoute.ts`
//
// `resultUpdated: false`: the choice is stored, but the places in the history are
// not. The same POST once more tries again.
export const maxDuration = 60;

export function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return forUser(request, 'save_failed', async (userId) => {
    const { id } = await ctx.params;
    if (!isUuid(id)) return answerError('not_found', 404);
    const { gameId, matchId, winnerUserId } = await jsonObject(request);
    if (typeof gameId !== 'string' || typeof matchId !== 'string' || typeof winnerUserId !== 'string') {
      return answerError('invalid_request', 400);
    }
    const result = await awardMatch({
      actorId: userId,
      isAdmin: await isGlobalAdmin(userId),
      knockoutId: id,
      gameId,
      matchId,
      winnerUserId,
    });
    return result.ok ? NextResponse.json({ resultUpdated: result.resultUpdated }) : refused(result);
  });
}
