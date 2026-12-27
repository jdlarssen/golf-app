import { NextResponse, type NextRequest } from 'next/server';
import { jsonObject } from '@/lib/cup/cupRouteGate';
import { answerError, forUser, isGlobalAdmin, refused } from '@/lib/knockout/knockoutRoute';
import { readRoundPlan } from '@/lib/knockout/roundPlan';
import { setUpRound2 } from '@/lib/knockout/setUpRound2';
import { isUuid } from '@/lib/url/isUuid';

// Sets up round 2 of a knockout (#3199).
//
//   POST  RoundPlan, with the balls the screen showed
//         200 { ok } · 400 invalid_request · 401 unauthorized · 500 save_failed
//         a refusal from `setUpRound2`: { error, userIds?, balls? }, see `knockoutRoute.ts`
//
// The same POST once more is safe. The invitations go out before the answer.
export const maxDuration = 60;

export function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return forUser(request, 'save_failed', async (userId) => {
    const { id } = await ctx.params;
    if (!isUuid(id)) return answerError('not_found', 404);
    const plan = readRoundPlan(await jsonObject(request));
    if (!plan) return answerError('invalid_request', 400);
    const result = await setUpRound2({
      actorId: userId,
      isAdmin: await isGlobalAdmin(userId),
      knockoutId: id,
      plan,
    });
    return result.ok ? NextResponse.json({ ok: true }) : refused(result);
  });
}
