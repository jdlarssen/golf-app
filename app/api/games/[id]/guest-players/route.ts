import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId } from '@/lib/api/appAuth';
import { refusalBody } from '@/lib/api/refusalBody';
import {
  addGuestRowsCore,
  parseGuestRows,
  type AddGuestRowsRefusal,
} from '@/lib/games/addGuestRows';

// Guest rows on a planned round, from the native app (#3097): the wizard's
// guests at publish, and «+ Gjest» under «Styr spillere». The rule lives in
// `lib/games/addGuestRows.ts`; this route is transport only.
//
// AUTH: `authenticatedUserId`. The organiser comes only from the token and the
// game only from the path. The body carries the guests' ids, like `submit-team`
// carries the partners' (`native/app/src/data/webApi.ts`): a wish the core
// checks id by id, and refuses whole when one of them is not the caller's guest.
//
// WIRE (the app mirrors it, `native/app/src/data/guests.ts`):
//   POST { players: [{ user_id, team_number, flight_number, tee: 'M' | 'D' | 'J' }] }
//     200 { added: number }
//     400 { error: 'invalid_body' }   401 { error: 'unauthorized' }
//     403 { error: 'forbidden' | 'not_guest' | 'foreign_guest' }
//     404 { error: 'not_found' }
//     409 { error: 'game_locked' | 'game_full' }
//         ('cup_roster_locked' goes out as { error: 'game_locked', reason }, `refusalBody`)
//     500 { error: 'db_players' }

/** The core's refusals as HTTP. Exhaustive: a new code fails tsc here. */
const REFUSAL_STATUS: Record<AddGuestRowsRefusal, number> = {
  invalid_body: 400,
  forbidden: 403,
  not_guest: 403,
  foreign_guest: 403,
  not_found: 404,
  game_locked: 409,
  cup_roster_locked: 409,
  game_full: 409,
  db_players: 500,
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

export async function POST(request: NextRequest, ctx: RouteContext) {
  try {
    const { id: gameId } = await ctx.params;
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const players = parseGuestRows(await readJson(request));
    if (!players) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });

    const result = await addGuestRowsCore({ gameId, actorUserId: userId, players });
    if (!result.ok) {
      return NextResponse.json(refusalBody(result.reason), { status: REFUSAL_STATUS[result.reason] });
    }
    return NextResponse.json({ added: result.added });
  } catch (err) {
    console.error('[api/games/[id]/guest-players] add threw', err);
    return NextResponse.json({ error: 'db_players' }, { status: 500 });
  }
}
