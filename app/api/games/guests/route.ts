import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId } from '@/lib/api/appAuth';
import { consumeAdminInviteRateLimit, getClientIp } from '@/lib/admin/rateLimit';
import {
  createGuestUser,
  guestTeeToLevel,
  guestTeeToUserGender,
  parseGuestProfile,
} from '@/lib/games/createGuestPlayer';
import { myEarlierGuests } from '@/lib/games/myGuests';

// «+ Gjest» in the native app's «Nytt spill» (#3097): makes the guest's shadow
// user before the game exists, like the web wizard's `createGuestForWizard`.
// The roster row is written at publish, by `POST /api/games/{id}/guest-players`.
// A guest made in a wizard that is then left stays behind without a game, as
// on the web (decision 5 in #1009).
//
// GET (#3174) gives the caller's own guests from earlier rounds, for the list
// above the form (`lib/games/myGuests.ts`).
//
// AUTH: `authenticatedUserId`. The creator (`users.guest_created_by`) comes
// only from the token; the body carries the guest's own fields and no id.
//
// RATE LIMIT: every POST makes an auth user. The buckets are the e-mail
// invitation's (`invite-admin:<id>` / `invite-ip:<ip>`), so an app that spams
// guests and invitations shares one ceiling.
//
// WIRE (the app mirrors it, `native/app/src/data/guests.ts`):
//   GET
//     200 { guests: [{ id, name, hcp_index, tee }] }   newest first; the form shows at most 12
//     401 { error: 'unauthorized' }   500 { error: 'guests_read_failed' }
//   POST { name, hcp, tee: 'M' | 'D' | 'J' }
//     200 { id, name, hcp_index, tee, gender, level }
//     400 { error: 'guest_invalid_name' | 'guest_invalid_hcp' | 'guest_invalid_tee'
//                  | 'blocked_word' }  (the word filter in 0259 refused the name)
//     401 { error: 'unauthorized' }   429 { error: 'rate_limited' }
//     500 { error: 'guest_auth_create_failed' }
//
// The two server failures (`guest_auth_create_failed`,
// `guest_profile_update_failed`) both answer the first: nothing was left
// behind (the profile failure deletes the auth user), and the organiser tries
// again either way.

/** The body's fields, or empty ones when the body cannot be read (a 400, not a 500). */
async function readBody(request: NextRequest): Promise<{ name: unknown; hcp: unknown; tee: unknown }> {
  try {
    const parsed: unknown = await request.json();
    if (parsed === null || typeof parsed !== 'object') return { name: '', hcp: '', tee: '' };
    const body = parsed as Record<string, unknown>;
    return { name: body.name, hcp: body.hcp, tee: body.tee };
  } catch {
    return { name: '', hcp: '', tee: '' };
  }
}

export async function GET(request: NextRequest) {
  try {
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const guests = await myEarlierGuests(userId);
    return NextResponse.json({
      guests: guests.map(({ id, name, hcpIndex, tee }) => ({ id, name, hcp_index: hcpIndex, tee })),
    });
  } catch (err) {
    console.error('[api/games/guests] list threw', err);
    return NextResponse.json({ error: 'guests_read_failed' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const parsed = parseGuestProfile(await readBody(request));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const allowed = await consumeAdminInviteRateLimit({ adminId: userId, ip: await getClientIp() });
    if (!allowed) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });

    const { profile } = parsed;
    const created = await createGuestUser(profile, { createdBy: userId });
    if (!created.ok) {
      if (created.error === 'blocked_word') {
        return NextResponse.json({ error: created.error }, { status: 400 });
      }
      return NextResponse.json({ error: 'guest_auth_create_failed' }, { status: 500 });
    }

    return NextResponse.json({
      id: created.userId,
      name: profile.name,
      hcp_index: profile.hcpIndex,
      tee: profile.tee,
      gender: guestTeeToUserGender(profile.tee),
      level: guestTeeToLevel(profile.tee),
    });
  } catch (err) {
    console.error('[api/games/guests] create threw', err);
    return NextResponse.json({ error: 'guest_auth_create_failed' }, { status: 500 });
  }
}
