'use server';

import 'server-only';
import { expireGameCache } from './expireGameCache';
import { isGroupScorecard } from './groupScorecard';
import type { GameMode } from '@/lib/scoring/modes/types';
import { getAdminClient } from '@/lib/supabase/admin';
import { getServerClient } from '@/lib/supabase/server';
import { expectAffected } from '@/lib/supabase/affectedRows';

// UUID v4 shape: 8-4-4-4-12 hex groups separated by hyphens.
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Look up a game by its public `spectate_token`.
 *
 * Uses the admin client (service-role) to bypass RLS — the spectate token
 * is the authz mechanism for the public route; no session is available on
 * the spectate page (#938).
 *
 * Returns `{ id }` when found, or `null` when the token is invalid, not a
 * valid UUID shape, or points to a game where live-follow is disabled (token
 * revoked). Callers should `notFound()` on null. A cup group's scorecard
 * (#3174) answers null too: it decides nothing, so it has no board to show.
 *
 * A DB error throws (#2298): returned as null it became a 404, so a blink
 * looked like a revoked link on the live page, the TV and the embed. Thrown,
 * the route's error boundary retries.
 */
export async function getGameBySpectateToken(
  token: string,
): Promise<{ id: string } | null> {
  // Cheap guard: reject obviously-wrong tokens before hitting the DB.
  if (!UUID_RE.test(token)) return null;

  const admin = getAdminClient();
  const { data, error } = await admin
    .from('games')
    .select('id, is_round_card, game_mode, mode_config')
    .eq('spectate_token', token)
    .maybeSingle<{ id: string; is_round_card: boolean; game_mode: GameMode; mode_config: unknown }>();

  if (error) {
    console.error('[getGameBySpectateToken] lookup failed', error);
    throw new Error(`getGameBySpectateToken: ${error.message}`);
  }
  return data && !isGroupScorecard(data) ? { id: data.id } : null;
}

/**
 * Toggle the live-follow feature for a game.
 *
 * - `enabled: true` — sets `spectate_token` to a new UUID (only when it is
 *   currently NULL; does not rotate an already-active token). Returns the token.
 * - `enabled: false` — nullifies `spectate_token`. Old links die. Returns null.
 *
 * Uses the authed server client so RLS enforces that only the creator/admin
 * can UPDATE the `games` row. Asserts affected rows via `expectAffected` to
 * catch silent 0-row writes (AGENTS.md trap #2).
 *
 * Invalidates the `game-${gameId}` cache tag so the toggle UI reflects the
 * new state on next render.
 *
 * Refs #938
 */
export async function setLiveFollow(
  gameId: string,
  enabled: boolean,
): Promise<string | null> {
  const supabase = await getServerClient();

  if (enabled) {
    // Only set the token when it is currently NULL — don't rotate an
    // already-active token (would break already-shared live links).
    const { data: current } = await supabase
      .from('games')
      .select('spectate_token')
      .eq('id', gameId)
      .maybeSingle();

    if (current?.spectate_token) {
      // Already enabled — return the existing token without rotating.
      return current.spectate_token;
    }

    const newToken = crypto.randomUUID();
    const rows = expectAffected(
      await supabase
        .from('games')
        .update({ spectate_token: newToken })
        .eq('id', gameId)
        .select('spectate_token'),
      'setLiveFollow:enable',
    );

    expireGameCache(gameId);
    return rows[0].spectate_token;
  }

  expectAffected(
    await supabase
      .from('games')
      .update({ spectate_token: null })
      .eq('id', gameId)
      .select('id'),
    'setLiveFollow:disable',
  );

  expireGameCache(gameId);
  return null;
}
