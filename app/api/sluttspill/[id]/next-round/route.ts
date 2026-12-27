import { NextResponse, type NextRequest } from 'next/server';
import { jsonObject } from '@/lib/cup/cupRouteGate';
import { answerError, asCaller, forUser, isGlobalAdmin, refused } from '@/lib/knockout/knockoutRoute';
import { readId, readRoundPlan } from '@/lib/knockout/roundPlan';
import { setUpRound2 } from '@/lib/knockout/setUpRound2';

// Sets up round 2 of a knockout (#3199).
//
//   POST  RoundPlan, with the balls the screen showed
//         200 { guestOnlyBalls } · 400 invalid_request · 401 unauthorized · 500 save_failed
//         a refusal from `setUpRound2`: { error, userIds?, balls? }, see `knockoutRoute.ts`
//
// The same POST once more is safe, and another plan for a round that is there is refused. The invitations go out before the answer.
export const maxDuration = 60;

export function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return forUser(request, 'save_failed', async (userId) => {
    const id = readId((await ctx.params).id);
    if (!id) return answerError('not_found', 404);
    const plan = readRoundPlan(await jsonObject(request));
    if (!plan) return answerError('invalid_request', 400);
    const result = await setUpRound2({
      actorId: userId,
      isAdmin: await isGlobalAdmin(userId),
      caller: asCaller(request),
      knockoutId: id,
      plan,
    });
    return result.ok ? NextResponse.json({ guestOnlyBalls: result.guestOnlyBalls }) : refused(result);
  });
}
