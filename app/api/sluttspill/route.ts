import { NextResponse, type NextRequest } from 'next/server';
import { jsonObject } from '@/lib/cup/cupRouteGate';
import { allowedKnockoutSizes } from '@/lib/knockout/allowedSizes';
import { createKnockout } from '@/lib/knockout/createKnockout';
import { answerError, asCaller, forUser, isGlobalAdmin, refused } from '@/lib/knockout/knockoutRoute';
import { readMyKnockouts } from '@/lib/knockout/readMyKnockouts';
import { readKnockoutRequest } from '@/lib/knockout/roundPlan';
import type { KnockoutListResponse } from '@/lib/knockout/wire';

// The knockouts for eight and sixteen (#3199).
//
//   GET   200 KnockoutListResponse · 401 unauthorized · 500 load_failed
//   POST  KnockoutRequest without `size`: the balls say it
//         200 { id } · 400 invalid_request · 401 unauthorized · 500 save_failed
//         a refusal from `createKnockout`: { error, userIds?, balls? }, see `knockoutRoute.ts`
//
// The same POST once more is safe: the id is made on the phone, and gives the
// knockout from the first when it is the same one. Sixteen players
// are invited before the answer, and that is why it may take a minute.
export const maxDuration = 60;

export function GET(request: NextRequest) {
  return forUser(request, 'load_failed', async (userId) => {
    const body: KnockoutListResponse = { knockouts: await readMyKnockouts(userId), sizes: allowedKnockoutSizes() };
    return NextResponse.json(body);
  });
}

export function POST(request: NextRequest) {
  return forUser(request, 'save_failed', async (userId) => {
    const knockout = readKnockoutRequest(await jsonObject(request));
    if (!knockout) return answerError('invalid_request', 400);
    const created = await createKnockout({
      actorId: userId,
      isAdmin: await isGlobalAdmin(userId),
      caller: asCaller(request),
      allowedSizes: allowedKnockoutSizes(),
      request: knockout,
    });
    return created.ok ? NextResponse.json({ id: created.id }) : refused(created);
  });
}
