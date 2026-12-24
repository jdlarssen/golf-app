import type { NextRequest } from 'next/server';
import { deliverGuests, mayDeliver } from '@/lib/scoringLink/deliverGuests';
import { linkJson, linkOff, requireScoringLink } from '@/lib/scoringLink/linkGate';
import { readLinkState } from '@/lib/scoringLink/readLink';
import type { DeliverAnswer } from '@/lib/scoringLink/types';

// Delivers guests' cards through a scoring link (#3174). A player with an
// account delivers in the app, so the link is refused for them.
//
// WIRE (lib/scoringLink/types.ts):
//   POST, Authorization: Bearer <key>, { playerIds: string[] }
//     200 DeliverAnswer · 400 bad_request · 403 not_guest · 404 link_off
//     409 LinkState (not_started | finished) · 429 too_many · 500 deliver_failed

// The organiser's notices go out before the answer.
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const gate = await requireScoringLink(request);
    if (!gate.ok) return gate.response;

    const body: unknown = await request.json().catch(() => null);
    const playerIds = (body as { playerIds?: unknown } | null)?.playerIds;
    if (!Array.isArray(playerIds) || !playerIds.every((id) => typeof id === 'string')) {
      return linkJson({ error: 'bad_request' }, 400);
    }

    const link = await readLinkState(gate.gameId);
    if (link.state === 'link_off') return linkOff();
    if (link.state !== 'active') return linkJson(link, 409);
    // Each card is a delivery of its own, with notices: never more than the card has.
    if (playerIds.length > link.card.players.length) return linkJson({ error: 'bad_request' }, 400);
    if (!mayDeliver(link.card, playerIds)) return linkJson({ error: 'not_guest' }, 403);

    const result = await deliverGuests(gate.gameId, [...new Set(playerIds)]);
    if (!result.ok) {
      return result.reason === 'finished'
        ? linkJson({ state: 'finished' }, 409)
        : linkJson({ error: 'deliver_failed' }, 500);
    }

    const answer: DeliverAnswer = {
      delivered: result.delivered,
      link: await readLinkState(gate.gameId),
    };
    return linkJson(answer);
  } catch (err) {
    console.error('[api/foring/lever] threw', err);
    return linkJson({ error: 'deliver_failed' }, 500);
  }
}
