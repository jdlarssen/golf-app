import type { NextRequest } from 'next/server';
import { linkJson, linkOff, requireScoringLink } from '@/lib/scoringLink/linkGate';
import { readLinkState } from '@/lib/scoringLink/readLink';
import { parseStrokeEntries, saveLinkStrokes } from '@/lib/scoringLink/saveStrokes';
import type { SaveStrokesAnswer } from '@/lib/scoringLink/types';

// Saves strokes through a scoring link (#3174). Every rule is checked again in
// the transaction that writes (`save_scoring_link_strokes`, 0275).
//
// WIRE (lib/scoringLink/types.ts):
//   POST, Authorization: Bearer <key>, { strokes: StrokeEntry[] }
//     200 SaveStrokesAnswer: one outcome per stroke, and the card as it is now
//     400 bad_request · 404 link_off · 429 too_many · 500 save_failed

export async function POST(request: NextRequest) {
  try {
    const gate = await requireScoringLink(request);
    if (!gate.ok) return gate.response;

    const body: unknown = await request.json().catch(() => null);
    const entries = parseStrokeEntries((body as { strokes?: unknown } | null)?.strokes);
    if (!entries) return linkJson({ error: 'bad_request' }, 400);

    const outcomes = await saveLinkStrokes(gate.key, entries);
    // Turned off between the gate and the write.
    if (outcomes.some((stroke) => stroke.outcome === 'link_off')) return linkOff();

    const answer: SaveStrokesAnswer = { outcomes, link: await readLinkState(gate.gameId) };
    return linkJson(answer);
  } catch (err) {
    console.error('[api/foring/slag] threw', err);
    return linkJson({ error: 'save_failed' }, 500);
  }
}
