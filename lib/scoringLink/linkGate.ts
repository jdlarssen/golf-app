import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { linkKeyFromHeader } from './linkKey';
import { allowScoringLink, allowScoringLinkIp } from './rateLimit';
import { findLink } from './readLink';

const NO_STORE = { 'cache-control': 'no-store' };

/** Names and strokes behind a key: never kept by a cache on the way. */
export function linkJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/** One answer for a wrong key, a link that is turned off and one that is replaced. */
export function linkOff(): NextResponse {
  return linkJson({ state: 'link_off' }, 404);
}

/**
 * The gate for the three routes behind `/foring` (#3174). There is no user: the
 * key is the whole permission, and it opens one group's card.
 *
 *   429 too_many · 404 link_off
 */
export async function requireScoringLink(
  request: NextRequest,
): Promise<{ ok: false; response: NextResponse } | { ok: true; key: string; gameId: string }> {
  if (!(await allowScoringLinkIp())) return tooMany();
  const key = linkKeyFromHeader(request.headers.get('authorization'));
  const link = key ? await findLink(key) : null;
  if (!key || !link) return { ok: false, response: linkOff() };
  if (!(await allowScoringLink(link.linkId))) return tooMany();
  return { ok: true, key, gameId: link.gameId };
}

function tooMany(): { ok: false; response: NextResponse } {
  return { ok: false, response: linkJson({ error: 'too_many' }, 429) };
}
