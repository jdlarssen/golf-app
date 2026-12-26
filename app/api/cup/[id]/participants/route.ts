import { NextResponse, type NextRequest } from 'next/server';
import { APP_CUP_UNKNOWN_PLAYER } from '@/lib/cup/buildAppCupView';
import { buildAppCupParticipantsView } from '@/lib/cup/buildAppCupSetupView';
import { cupActionFailure, jsonObject, requireCupManager } from '@/lib/cup/cupRouteGate';
import { getCupCandidatePlayers } from '@/lib/cup/getCupCandidatePlayers';
import { MAX_PERSONAL_CUP_PLAYERS } from '@/lib/cup/limits';
import { addCupParticipantCore, revalidateCupSetup } from '@/lib/cup/setupCore';
import { getAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/url/isUuid';
import { playerName } from '@/lib/names/playerName';

// Spillerlista i en cup fra appen (#2752), samme kilde og kjerne som nettets
// Spillere-rom. `tournament_participants` har ingen skrive-policy (0155), så porten
// ER håndhevelsen (AGENTS.md felle 3).
//
// WIRE (`lib/cup/appCupSetupView.ts`):
//   GET 200 AppCupParticipantsView · 401 · 403 not_manager · 404 · 500 load_failed
//   POST { userId } 200 { ok: true } · 400 invalid_request · 401 · 403 · 404
//        409 not_draft | not_candidate | too_many_players · 500 plan_save_failed

type RouteContext = { params: Promise<{ id: string }> };

type UserRel = { name: string | null; nickname: string | null; hcp_index: number | string | null; is_guest: boolean } | null;

export async function GET(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const gate = await requireCupManager(request, id);
    if (!gate.ok) return gate.response;

    const admin = getAdminClient();
    const [cupRes, participantRes, gamesRes] = await Promise.all([
      admin
        .from('tournaments')
        .select('id, name, status, team_1_name, team_2_name, short_id, tournament_plans(preset_id)')
        .eq('id', id)
        .maybeSingle(),
      admin
        .from('tournament_participants')
        .select('user_id, team_number, is_captain, group_number, users:users!tournament_participants_user_id_fkey(name, nickname, hcp_index, is_guest)')
        .eq('tournament_id', id)
        .order('created_at', { ascending: true }),
      // Bare en runde kan lages på nytt. Matcher fra nettets veiviser ville fått nye ved siden av seg.
      admin.from('games').select('id', { count: 'exact', head: true }).eq('tournament_id', id).eq('is_round_card', true),
    ]);
    if (cupRes.error) throw cupRes.error;
    if (participantRes.error) throw participantRes.error;
    if (gamesRes.error) throw gamesRes.error;
    if (!cupRes.data) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    // En startet cup har en låst liste, så det er ingen å legge til.
    const candidates =
      cupRes.data.status === 'draft'
        ? await getCupCandidatePlayers(gate.caller, {
            groupId: gate.groupId,
            userId: gate.userId,
            isAdmin: gate.isAdmin,
            unknownLabel: APP_CUP_UNKNOWN_PLAYER,
          })
        : [];

    return NextResponse.json(
      buildAppCupParticipantsView({
        cup: cupRes.data,
        // #526: personlig cup hos en vanlig bruker har tak, admin og klubb har ikke.
        presetId: cupRes.data.tournament_plans?.preset_id ?? null,
        matchesMade: (gamesRes.count ?? 0) > 0,
        cap: !gate.groupId && !gate.isAdmin ? MAX_PERSONAL_CUP_PLAYERS : null,
        participants: (participantRes.data ?? []).map((row) => {
          const user = row.users as UserRel;
          return {
            userId: row.user_id,
            name: playerName(user) ?? APP_CUP_UNKNOWN_PLAYER,
            hcpIndex: Number(user?.hcp_index ?? 0),
            teamNumber: row.team_number === 1 || row.team_number === 2 ? row.team_number : null,
            isCaptain: row.is_captain === true,
            groupNumber: row.group_number,
            isGuest: user?.is_guest === true,
          };
        }),
        candidates: candidates.map((candidate) => ({
          userId: candidate.id,
          name: candidate.displayName,
          hcpIndex: candidate.hcpIndex,
          pending: candidate.pending ?? false,
        })),
      }),
    );
  } catch (err) {
    console.error('[api/cup/[id]/participants] load threw', err);
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
}

export async function POST(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const gate = await requireCupManager(request, id);
    if (!gate.ok) return gate.response;

    const { userId } = await jsonObject(request);
    if (typeof userId !== 'string' || !isUuid(userId)) {
      return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
    }

    const result = await addCupParticipantCore(getAdminClient(), gate.caller, {
      tournamentId: id,
      targetUserId: userId,
      actor: { userId: gate.userId, isAdmin: gate.isAdmin },
      groupId: gate.groupId,
    });
    if (!result.ok) return cupActionFailure(result.error, 'plan_save_failed');

    revalidateCupSetup(id, gate.groupId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[api/cup/[id]/participants] add threw', err);
    return NextResponse.json({ error: 'plan_save_failed' }, { status: 500 });
  }
}
