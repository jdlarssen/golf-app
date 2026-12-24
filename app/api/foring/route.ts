import type { NextRequest } from 'next/server';
import { linkJson, linkOff, requireScoringLink } from '@/lib/scoringLink/linkGate';
import { readLinkState } from '@/lib/scoringLink/readLink';

// What the scoring link's page shows (#3174). No user: the key in the
// Authorization header is the permission, and it opens one group's card.
//
// WIRE (lib/scoringLink/types.ts):
//   GET, Authorization: Bearer <key>
//     200 LinkState (not_started | active | finished) · 404 link_off
//     429 too_many · 500 read_failed

export async function GET(request: NextRequest) {
  try {
    const gate = await requireScoringLink(request);
    if (!gate.ok) return gate.response;

    const link = await readLinkState(gate.gameId);
    return link.state === 'link_off' ? linkOff() : linkJson(link);
  } catch (err) {
    console.error('[api/foring] threw', err);
    return linkJson({ error: 'read_failed' }, 500);
  }
}
