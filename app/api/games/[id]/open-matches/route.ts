import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId, gameOrganiserAccess } from '@/lib/api/appAuth';
import type { OpenFinal } from '@/lib/knockout/openMatches';
import { readOpenFinals } from '@/lib/knockout/readOpenFinals';
import { isUuid } from '@/lib/url/isUuid';

// The finals nobody has won in a knockout for four, for the app's finish screen
// (#3199). The app asks when the phone has no strokes of its own to work it out from.
//
// AUTH: the Bearer token, and whoever may finish the round (`gameOrganiserAccess`): its
// organiser and a club admin. Everyone else, an unknown id and any other format get 404.
// The answer names the finals and nothing more; the app writes the sentence itself.
//
// WIRE (the app mirrors it in `native/app/src/data/openFinals.ts`):
//   GET 200 OpenFinalsResponse · 401 unauthorized · 404 not_found · 500 load_failed

export type OpenFinalsResponse = { open: OpenFinal[] };

type RouteContext = { params: Promise<{ id: string }> };

const notFound = () => NextResponse.json({ error: 'not_found' }, { status: 404 });

export async function GET(request: NextRequest, ctx: RouteContext) {
  try {
    const { id: gameId } = await ctx.params;
    const userId = await authenticatedUserId(request);
    if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    if (!isUuid(gameId)) return notFound();
    if ((await gameOrganiserAccess(userId, gameId)) !== 'organiser') return notFound();

    const open = await readOpenFinals(gameId);
    return open ? NextResponse.json({ open } satisfies OpenFinalsResponse) : notFound();
  } catch (err) {
    console.error('[api/games/[id]/open-matches] load threw', err);
    return NextResponse.json({ error: 'load_failed' }, { status: 500 });
  }
}
