import { NextResponse, type NextRequest } from 'next/server';
import { answerError, asCaller, forUser, isGlobalAdmin } from '@/lib/knockout/knockoutRoute';
import { readKnockout } from '@/lib/knockout/readKnockout';
import { readId } from '@/lib/knockout/roundPlan';
import type { KnockoutResponse } from '@/lib/knockout/wire';

// One knockout with every ball, match and place (#3199).
//
//   GET  200 KnockoutResponse · 401 unauthorized · 404 not_found · 500 load_failed
//
// `can_view_knockout` (0289) is asked with the caller's own login. The answer is
// 404 also for one they may not see, so nobody learns that it exists.
export const maxDuration = 60;

export function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return forUser(request, 'load_failed', async (userId) => {
    const id = readId((await ctx.params).id);
    if (!id) return answerError('not_found', 404);
    const { data: canView, error } = await asCaller(request).rpc('can_view_knockout', { p_knockout_id: id });
    if (error) throw new Error(`can_view_knockout: ${error.message}`);
    const knockout = canView === true ? await readKnockout(id) : null;
    if (!knockout) return answerError('not_found', 404);
    const canManage = knockout.createdBy === userId || (await isGlobalAdmin(userId));
    return NextResponse.json({ knockout, canManage } satisfies KnockoutResponse);
  });
}
