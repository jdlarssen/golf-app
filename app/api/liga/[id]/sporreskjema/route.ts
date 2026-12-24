import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId } from '@/lib/api/appAuth';
import { getAdminClient } from '@/lib/supabase/admin';
import type { AppLeagueSurvey } from '@/lib/league/appLeagueView';
import { loadPlayerSurvey } from '@/lib/league/leagueSurveyStore';
import { submitLeagueSurvey, type SubmitSurveyResult } from '@/lib/league/submitSurveyCore';
import { isUuid } from '@/lib/url/isUuid';

// Spørreskjemaet til ligaens deltakere, fra appen (#3044). Nettets side
// (`/liga/[id]/sporreskjema`) leser og sender inn med de samme kjernene.
//
// AUTH: `authenticatedUserId`. Id-en kommer bare fra det validerte tokenet,
// aldri fra kroppen. En som ikke er deltaker i ligaen, får 404, også når ligaen
// finnes. En liga uten skjema svarer også 404.
//
// Spørsmålene følger ikke med: appen har dem i `lib/league/survey.ts`.
//
// WIRE (appen speiler den i `native/app/src/data/leagueSurvey.ts`):
//   GET  200 { leagueName, state: 'open' | 'answered' | 'closed', closesAt }
//        401 { error: 'unauthorized' }   404 { error: 'not_found' }
//        500 { error: 'load_failed' }
//   POST { answers: { <nøkkel>: tall | tekst } }
//        200 { ok: true }
//        400 { error: 'invalid' | 'required_missing' }
//        401 { error: 'unauthorized' }   404 { error: 'not_found' }
//        409 { error: 'already_answered' | 'closed' }
//        500 { error: 'save_failed' }

type RouteContext = { params: Promise<{ id: string }> };

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function GET(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const userId = await authenticatedUserId(request);
    if (!userId) return fail('unauthorized', 401);
    if (!isUuid(id)) return fail('not_found', 404);

    const admin = getAdminClient();
    const { data: member, error } = await admin
      .from('league_players')
      .select('leagues!inner(name)')
      .eq('league_id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(`member: ${error.message}`);
    const survey = member && (await loadPlayerSurvey(admin, id, userId, Date.now()));
    if (!member || !survey) return fail('not_found', 404);
    const body: AppLeagueSurvey & { leagueName: string } = { leagueName: member.leagues.name, ...survey };
    return NextResponse.json(body);
  } catch (err) {
    console.error('[api/liga/[id]/sporreskjema] load failed', err);
    return fail('load_failed', 500);
  }
}

const REFUSED: Record<Exclude<SubmitSurveyResult, 'saved'>, [error: string, status: number]> = {
  invalid: ['invalid', 400],
  required_missing: ['required_missing', 400],
  not_participant: ['not_found', 404],
  already_answered: ['already_answered', 409],
  closed: ['closed', 409],
  failed: ['save_failed', 500],
};

export async function POST(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const userId = await authenticatedUserId(request);
    if (!userId) return fail('unauthorized', 401);
    if (!isUuid(id)) return fail('not_found', 404);

    const body: unknown = await request.json().catch(() => null);
    const answers = typeof body === 'object' && body !== null && 'answers' in body ? body.answers : null;
    const result = await submitLeagueSurvey(id, userId, answers);
    return result === 'saved' ? NextResponse.json({ ok: true }) : fail(...REFUSED[result]);
  } catch (err) {
    console.error('[api/liga/[id]/sporreskjema] submit failed', err);
    return fail('save_failed', 500);
  }
}
