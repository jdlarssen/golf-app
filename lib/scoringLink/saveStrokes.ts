import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/url/isUuid';
import {
  MAX_STROKES_PER_CALL,
  STROKE_OUTCOMES,
  type SaveStrokesAnswer,
  type StrokeEntry,
  type StrokeOutcome,
} from './types';

/**
 * The strokes in a request body, or null when one of them does not have the
 * right form. Which hole and which number are allowed is not decided here: the
 * database answers that per stroke, with the rest of the rules (0275).
 */
export function parseStrokeEntries(value: unknown): StrokeEntry[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_STROKES_PER_CALL) return null;
  const entries: StrokeEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const { playerId, hole, strokes, at } = item as Record<string, unknown>;
    if (typeof playerId !== 'string' || !isUuid(playerId)) return null;
    if (!isSmallInteger(hole) || !isSmallInteger(strokes)) return null;
    if (typeof at !== 'string') return null;
    const time = Date.parse(at);
    if (Number.isNaN(time)) return null;
    entries.push({ playerId, hole, strokes, at: new Date(time).toISOString() });
  }
  return entries;
}

/** Inside what the function's `integer` columns hold. */
function isSmallInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) < 1000;
}

function strokeOutcome(value: string): StrokeOutcome {
  const known = STROKE_OUTCOMES.find((outcome) => outcome === value);
  if (!known) throw new Error(`save_scoring_link_strokes: unknown outcome ${value}`);
  return known;
}

/** Every rule is in `save_scoring_link_strokes`: the link, the round, the player, the hole and the card. */
export async function saveLinkStrokes(
  key: string,
  entries: readonly StrokeEntry[],
): Promise<SaveStrokesAnswer['outcomes']> {
  const { data, error } = await getAdminClient().rpc('save_scoring_link_strokes', {
    p_link_key: key,
    p_strokes: entries.map((entry) => ({
      player_id: entry.playerId,
      hole: entry.hole,
      strokes: entry.strokes,
      client_updated_at: entry.at,
    })),
  });
  if (error) throw new Error(`save_scoring_link_strokes: ${error.message}`);
  const rows = data ?? [];
  if (rows.length !== entries.length) {
    throw new Error(`save_scoring_link_strokes: ${rows.length} answers to ${entries.length} strokes`);
  }
  return rows.map((row) => ({
    playerId: row.player_id,
    hole: row.hole,
    outcome: strokeOutcome(row.outcome),
  }));
}
