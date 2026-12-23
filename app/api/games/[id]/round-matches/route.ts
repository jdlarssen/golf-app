import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId, callerScopedClient } from '@/lib/api/appAuth';
import { loadRoundMatches } from '@/lib/cup/loadRoundMatches';
import type { RoundCardMatch } from '@/lib/cup/matchStanding';
import { getAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/url/isUuid';

// The matches on a round card, for the app (#3174). The app keeps the answer in
// its bundle and works out every standing and stroke from it without a network
// connection.
//
// AUTH: the Bearer token. Whether the caller may see the round card is asked as
// the caller, so games-RLS decides: its players, whoever made it and an admin.
// The matches are then read with the admin client, since a player is not let in
// to a group mate's match (see `loadRoundMatches`). An unknown id, a game the
// caller cannot see and a game that is no round card all answer 404.
//
// WIRE (the app mirrors it in `native/app/src/data/roundMatches.ts`):
//   GET 200 RoundMatchesResponse · 401 unauthorized · 404 not_found · 500 load_failed

export type RoundMatchesResponse = { cupName: string; matches: RoundCardMatch[] };

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: RouteContext) {
  try {
    const { id: gameId } = await ctx.params;
    if (!(await authenticatedUserId(request))) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }
    if (!isUuid(gameId)) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const caller = callerScopedClient(request);
    if (!caller) throw new Error('caller-scoped client unavailable');
    const { data: card, error } = await caller
      .from('games')
      .select('tournament_id, is_round_card')
      .eq('id', gameId)
      .maybeSingle();
    if (error) throw error;
    if (!card?.is_round_card || !card.tournament_id) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }

    const body: RoundMatchesResponse = await loadRoundMatches(getAdminClient(), {
      gameId,
      tournamentId: card.tournament_id,
    });
    return NextResponse.json(body);
  } catch (err) {
    console.error('[api/games/[id]/round-matches] load threw', err);
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
}
