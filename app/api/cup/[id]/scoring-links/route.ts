import { NextResponse, type NextRequest } from 'next/server';
import { jsonObject, requireCupManager, uuidList } from '@/lib/cup/cupRouteGate';
import {
  createScoringLink,
  listScoringLinks,
  turnOffScoringLink,
} from '@/lib/scoringLink/manageLinks';

// The organiser's scoring links (#3174): one per group in the cup round.
//
// WIRE:
//   GET    200 { groups: ScoringLinkGroup[] }
//   POST   { gameId, replace?: boolean }  replace: true makes a new link, and
//          the old one stops at once
//          200 { link: { url, createdAt }, isNew } · 409 not_round_card | finished
//   DELETE { gameId }  the link stops at once, the strokes stay
//          200 { ok: true }
//   all    400 bad_request · 401 unauthorized · 403 not_manager · 404 not_found
//          500 scoring_links_failed
//
// `url` holds the key. It is in no log, and only the organiser gets it.

type RouteContext = { params: Promise<{ id: string }> };

const NO_STORE = { 'cache-control': 'no-store' };

function failed(method: string, err: unknown): NextResponse {
  console.error(`[api/cup/scoring-links] ${method} threw`, err);
  return NextResponse.json({ error: 'scoring_links_failed' }, { status: 500 });
}

export async function GET(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const gate = await requireCupManager(request, id);
    if (!gate.ok) return gate.response;
    return NextResponse.json({ groups: await listScoringLinks(id, gate.userId) }, { headers: NO_STORE });
  } catch (err) {
    return failed('GET', err);
  }
}

export async function POST(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const gate = await requireCupManager(request, id);
    if (!gate.ok) return gate.response;

    const body = await jsonObject(request);
    const [gameId] = uuidList([body.gameId]);
    if (!gameId) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

    const result = await createScoringLink(id, gameId, body.replace === true);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.reason },
        { status: result.reason === 'not_found' ? 404 : 409 },
      );
    }
    return NextResponse.json({ link: result.link, isNew: result.isNew }, { headers: NO_STORE });
  } catch (err) {
    return failed('POST', err);
  }
}

export async function DELETE(request: NextRequest, ctx: RouteContext) {
  try {
    const { id } = await ctx.params;
    const gate = await requireCupManager(request, id);
    if (!gate.ok) return gate.response;

    const [gameId] = uuidList([(await jsonObject(request)).gameId]);
    if (!gameId) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

    return (await turnOffScoringLink(id, gameId))
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: 'not_found' }, { status: 404 });
  } catch (err) {
    return failed('DELETE', err);
  }
}
