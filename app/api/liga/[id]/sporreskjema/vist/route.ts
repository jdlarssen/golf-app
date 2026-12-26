import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId } from '@/lib/api/appAuth';
import { claimSurveyOpening } from '@/lib/league/surveyOpening';
import { getAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/url/isUuid';

// Appens Hjem tar åpningen av spørreskjemaet før det åpner seg selv (#3044).
// Bare ett kall per spiller og liga får `open: true`, også fra to telefoner.
//
// AUTH: `authenticatedUserId`. Id-en kommer bare fra det validerte tokenet.
//
// WIRE (appen speiler den i `native/app/src/data/leagueSurvey.ts`):
//   POST 200 { open: boolean }
//        401 { error: 'unauthorized' }   404 { error: 'not_found' } (ingen uuid)
//        500 { error: 'save_failed' }

type RouteContext = { params: Promise<{ id: string }> };

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const userId = await authenticatedUserId(request);
    if (!userId) return fail('unauthorized', 401);
    if (!isUuid(id)) return fail('not_found', 404);
    return NextResponse.json({ open: await claimSurveyOpening(getAdminClient(), userId, id) });
  } catch (err) {
    console.error('[api/liga/[id]/sporreskjema/vist] claim failed', err);
    return fail('save_failed', 500);
  }
}
