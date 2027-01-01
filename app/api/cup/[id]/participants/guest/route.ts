import { NextResponse, type NextRequest } from 'next/server';
import { addCupGuest } from '@/lib/cup/cupGuests';
import { cupActionFailure, jsonObject, requireCupManager } from '@/lib/cup/cupRouteGate';
import { revalidateCupSetup } from '@/lib/cup/setupCore';
import { getAdminClient } from '@/lib/supabase/admin';

// «Legg til gjest» under «Spillere» (#3174): a player without an account, on the
// cup's list with a team and a group. The rules are in `lib/cup/cupGuests.ts`.
//
// WIRE: POST CupGuestBody { name, hcp, tee: 'M' | 'D' | 'J', teamNumber: 1 | 2, groupNumber: number | null, guestId?: string }
//   `guestId` is a guest from before. Used again when nothing was changed, else a new guest is made.
//   200 { ok: true, userId, seat?: { teamNumber: 1 | 2 | null, groupNumber: number | null } }
//     `seat` only for a guest who was on the list already: the team and the group stored there.
//   400 invalid_request | guest_invalid_name | guest_invalid_hcp | guest_invalid_tee
//   401 unauthorized · 403 not_manager · 404 not_found
//   409 not_draft | too_many_players | invalid_group | group_full | blocked_word
//   429 rate_limited · 500 guest_add_failed

const BAD_INPUT = new Set<string>(['guest_invalid_name', 'guest_invalid_hcp', 'guest_invalid_tee']);

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const gate = await requireCupManager(request, id);
    if (!gate.ok) return gate.response;

    const { name, hcp, tee, teamNumber, groupNumber, guestId } = await jsonObject(request);
    if (
      (teamNumber !== 1 && teamNumber !== 2) ||
      (groupNumber !== undefined && groupNumber !== null && typeof groupNumber !== 'number')
    ) {
      return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
    }

    const result = await addCupGuest(getAdminClient(), {
      tournamentId: id,
      groupId: gate.groupId,
      actor: { userId: gate.userId, isAdmin: gate.isAdmin },
      guest: { name, hcp, tee },
      ...(typeof guestId === 'string' && { guestId }),
      teamNumber,
      groupNumber: groupNumber ?? null,
    });
    if (!result.ok) {
      const { error } = result;
      if (BAD_INPUT.has(error)) return NextResponse.json({ error }, { status: 400 });
      if (error === 'rate_limited') return NextResponse.json({ error }, { status: 429 });
      return cupActionFailure(error, 'guest_add_failed');
    }

    revalidateCupSetup(id, gate.groupId);
    return NextResponse.json({ ok: true, userId: result.userId, ...(result.seat && { seat: result.seat }) });
  } catch (err) {
    console.error('[api/cup/[id]/participants/guest] threw', err);
    return NextResponse.json({ error: 'guest_add_failed' }, { status: 500 });
  }
}
