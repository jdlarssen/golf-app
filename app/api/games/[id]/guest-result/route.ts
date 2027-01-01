import { NextResponse, type NextRequest } from 'next/server';
import { getClientIp } from '@/lib/admin/rateLimit';
import { authenticatedUserId } from '@/lib/api/appAuth';
import {
  guestResultTargets,
  sendGuestResultCore,
  type SendGuestResultRefusal,
} from '@/lib/games/sendGuestResult';

// «Send resultatet til gjesten» from the native app (#3138). The rule lives in
// `lib/games/guestClaimAccess.ts` and the steps in `lib/games/sendGuestResult.ts`,
// which the web action on `/games/[id]/spillere` also calls; this route is
// transport only.
//
// AUTH: `authenticatedUserId`. The sender comes only from the token and the game
// only from the path. The body names the guest: a wish the core checks against
// the sender's scope (organiser and admin: every guest; host: their own).
//
// WIRE (the app mirrors it, `native/app/src/data/guestResult.ts`):
//   GET
//     200 { guests: [{ user_id, name, sent_to }] }   `[]` without access or
//         before the round is finished, so the status says nothing about who
//         the caller is
//     401 { error: 'unauthorized' }   404 { error: 'not_found' }
//   POST { guest_user_id, email }
//     200 { sent_to, mail: 'sent' | 'failed' }
//     400 { error: 'invalid_body' | 'guest_claim_invalid_email' | 'disposable_email' }
//     401 { error: 'unauthorized' }
//     403 { error: 'forbidden' | 'guest_claim_not_guest' | 'guest_claim_not_maker' }
//     404 { error: 'not_found' }
//     409 { error: 'guest_claim_not_finished' | 'guest_email_taken' }
//     429 { error: 'rate_limited' }
//     500 { error: 'guest_claim_failed' }

/** The core's refusals as HTTP. Exhaustive: a new code fails tsc here. */
const REFUSAL_STATUS: Record<SendGuestResultRefusal, number> = {
  guest_claim_invalid_email: 400,
  disposable_email: 400,
  forbidden: 403,
  guest_claim_not_guest: 403,
  guest_claim_not_maker: 403,
  not_found: 404,
  guest_claim_not_finished: 409,
  guest_email_taken: 409,
  rate_limited: 429,
  guest_claim_failed: 500,
};

type RouteContext = { params: Promise<{ id: string }> };

/** The body, or `null` when it cannot be read (a 400, not a 500). */
async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function readBody(raw: unknown): { guestUserId: string; email: string } | null {
  if (raw === null || typeof raw !== 'object') return null;
  const { guest_user_id: guestUserId, email } = raw as Record<string, unknown>;
  if (typeof guestUserId !== 'string' || !guestUserId.trim()) return null;
  if (typeof email !== 'string') return null;
  return { guestUserId: guestUserId.trim(), email };
}

export async function GET(request: NextRequest, ctx: RouteContext) {
  try {
    const { id: gameId } = await ctx.params;
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const guests = await guestResultTargets(userId, gameId);
    if (!guests) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({
      guests: guests.map((g) => ({ user_id: g.userId, name: g.name, sent_to: g.sentTo })),
    });
  } catch (err) {
    console.error('[api/games/[id]/guest-result] list threw', err);
    return NextResponse.json({ error: 'guest_claim_failed' }, { status: 500 });
  }
}

export async function POST(request: NextRequest, ctx: RouteContext) {
  try {
    const { id: gameId } = await ctx.params;
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const body = readBody(await readJson(request));
    if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });

    const result = await sendGuestResultCore({
      gameId,
      actorUserId: userId,
      guestUserId: body.guestUserId,
      rawEmail: body.email,
      ip: await getClientIp(),
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.reason }, { status: REFUSAL_STATUS[result.reason] });
    }
    return NextResponse.json({ sent_to: result.sentTo, mail: result.mail });
  } catch (err) {
    console.error('[api/games/[id]/guest-result] send threw', err);
    return NextResponse.json({ error: 'guest_claim_failed' }, { status: 500 });
  }
}
