import { NextResponse, type NextRequest } from 'next/server';
import type { AppCupGenerateView } from '@/lib/cup/appCupGenerateView';
import { APP_CUP_UNKNOWN_PLAYER } from '@/lib/cup/buildAppCupView';
import { cupActionFailure, jsonObject, requireCupManager } from '@/lib/cup/cupRouteGate';
import { generateCupRoundCore, revalidateCupGenerated } from '@/lib/cup/generateMatchesCore';
import { MAX_PERSONAL_CUP_MATCHES } from '@/lib/cup/limits';
import { loadCupGenerateInput } from '@/lib/cup/loadCupGenerateInput';
import { loadSavedRound } from '@/lib/cup/loadSavedRound';
import { parseRoundSetup } from '@/lib/cup/parseRoundSetup';
import { isUuid } from '@/lib/url/isUuid';
import { getAdminClient } from '@/lib/supabase/admin';

// Det «Fordel & generer» i appen bygger på (#2752): planen, de påmeldte og taket, lest
// av samme funksjon som nettets side. Bare for den som styrer cupen: svaret har
// spillernes handicap og kjønn, som regnehjelpen for greensomen trenger.
//
// WIRE (typen er `AppCupGenerateView` i `lib/cup/appCupGenerateView.ts`):
//   GET 200 view · 401 unauthorized · 403 not_manager · 404 not_found · 500 load_failed
//
// POST lager runden arrangøren har satt opp (#3174), i stedet for den cupen har. Kroppen
// er `CupRoundBody`. Reglene står i `lib/cup/roundBuild.ts`, og `message` er regelens egen
// setning, som skjermen viser. Et nytt forsøk etter et tapt svar gir `round_changed`.
// `linksOff` er antallet delte føringslenker som ikke virker lenger, når det er noen.
//   POST 200 { ok: true, linksOff? } · 400 invalid_request · 401 unauthorized · 403 not_manager
//        404 not_found
//        409 invalid_round_setup { message } | round_changed | round_started
//            | not_draft | no_matches | missing_plan | plan_tee
//            | tee_off_in_past | not_members | too_many_matches | too_many_players
//        500 insert_failed | profile_read_failed | rollback_failed

// #1894: en klubbrunde kan ha hundrevis av matcher, og rollbacken overlever ikke et tidsavbrudd.
export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const gate = await requireCupManager(request, id);
    if (!gate.ok) return gate.response;

    const admin = getAdminClient();
    const [cupRes, gamesRes, awardsRes, round, input] = await Promise.all([
      admin.from('tournaments').select('name, status, team_1_name, team_2_name').eq('id', id).maybeSingle(),
      // Admin-klienten: games-RLS lar bare den som laget kampen se den (#2214).
      admin
        .from('games')
        .select('id', { head: true, count: 'exact' })
        .eq('tournament_id', id)
        .eq('is_round_card', false),
      admin.from('tournament_side_awards').select('kind, points').eq('tournament_id', id).order('kind').order('slot'),
      loadSavedRound(admin, id),
      loadCupGenerateInput(gate.caller, admin, id, APP_CUP_UNKNOWN_PLAYER),
    ]);
    if (cupRes.error) throw cupRes.error;
    if (gamesRes.error) throw gamesRes.error;
    if (awardsRes.error) throw awardsRes.error;
    if (!cupRes.data) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    const cup = cupRes.data;

    const body: AppCupGenerateView = {
      id,
      name: cup.name,
      status: cup.status as AppCupGenerateView['status'],
      team1Name: cup.team_1_name,
      team2Name: cup.team_2_name,
      matchCap: !gate.groupId && !gate.isAdmin ? MAX_PERSONAL_CUP_MATCHES : null,
      existingMatchCount: gamesRes.count ?? 0,
      plan: input.selectedTee
        ? {
            courseName: input.planCourseName,
            teeName: input.planTeeName,
            tee: input.selectedTee,
            presetId: input.presetId,
            customSessions: input.customSessions,
            strategy: input.strategy,
            teeOffAt: input.teeOffAt,
          }
        : null,
      players: input.participants,
      sideAwards: awardsRes.data.map((award) => ({
        kind: award.kind as AppCupGenerateView['sideAwards'][number]['kind'],
        points: Number(award.points),
      })),
      round,
    };
    return NextResponse.json(body);
  } catch (err) {
    console.error('[api/cup/generate] threw', err);
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
}

export async function POST(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const gate = await requireCupManager(request, id);
    if (!gate.ok) return gate.response;

    const body = await jsonObject(request);
    const setup = parseRoundSetup(body.setup);
    const { replaces } = body;
    const cardIds =
      Array.isArray(replaces) && replaces.every((card): card is string => typeof card === 'string' && isUuid(card))
        ? replaces
        : null;
    if (!setup || !cardIds) return NextResponse.json({ error: 'invalid_request' }, { status: 400 });

    const outcome = await generateCupRoundCore(gate.caller, {
      tournamentId: id,
      userId: gate.userId,
      isAdmin: gate.isAdmin,
      setup,
      replaces: cardIds,
    });
    if ('error' in outcome) return cupActionFailure(outcome.error, 'insert_failed', outcome.message);

    revalidateCupGenerated(id, outcome.groupId);
    return NextResponse.json({ ok: true, linksOff: outcome.linksOff });
  } catch (err) {
    console.error('[api/cup/generate] POST threw', err);
    return NextResponse.json({ error: 'insert_failed' }, { status: 500 });
  }
}
