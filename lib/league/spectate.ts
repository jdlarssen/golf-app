'use server';

import 'server-only';
import { revalidatePath } from 'next/cache';
import { getAdminClient } from '@/lib/supabase/admin';
import { getServerClient } from '@/lib/supabase/server';
import { requireAdminOrClubAdminOfLeague } from '@/lib/admin/auth';
import { expectAffected } from '@/lib/supabase/affectedRows';

// UUID v4 shape: 8-4-4-4-12 hex groups separated by hyphens.
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Look up a league by its public `spectate_token` (#1024).
 *
 * Uses the admin client (service-role) to bypass RLS — the token in the URL
 * is the authz mechanism for the public embed route; no session is available
 * there. Mirrors `getGameBySpectateToken` (#938).
 *
 * Returns `{ id }` when found, or `null` when the token is invalid, not a
 * valid UUID shape, or points to a league where the embed is disabled (token
 * revoked). Callers should `notFound()` on null. A failed read throws, as in
 * `getGameBySpectateToken`: the route's error boundary retries (#3192).
 */
export async function getLeagueBySpectateToken(
  token: string,
): Promise<{ id: string } | null> {
  // Cheap guard: reject obviously-wrong tokens before hitting the DB.
  if (!UUID_RE.test(token)) return null;

  const admin = getAdminClient();
  const { data, error } = await admin
    .from('leagues')
    .select('id')
    .eq('spectate_token', token)
    .maybeSingle();

  if (error) {
    console.error('[getLeagueBySpectateToken] lookup failed', error);
    throw new Error(`getLeagueBySpectateToken: ${error.message}`);
  }
  return data;
}

/**
 * Toggle the public embed for a league (#1024).
 *
 * - `enabled: true` — sets `spectate_token` to a new UUID (only when it is
 *   currently NULL; does not rotate an already-active token, which would kill
 *   iframes already pasted into club sites). Returns the token.
 * - `enabled: false` — nullifies `spectate_token`. Old embeds die. Returns null.
 *
 * Gates on `requireAdminOrClubAdminOfLeague` (same guard as the other league
 * management actions); the authed update + `expectAffected` catches silent
 * 0-row writes on top of the RLS write policies.
 *
 * `spectate_token` is not selectable through a user session (migration 0250),
 * so the token already set is read with the service role, behind the gate
 * above, and a write asks back `id`: the token it returns is the one it wrote.
 * A failed read throws: answering «no token» would draw a new one and kill
 * the embeds already pasted.
 */
export async function setLeagueEmbed(
  leagueId: string,
  enabled: boolean,
): Promise<string | null> {
  const supabase = await getServerClient();
  await requireAdminOrClubAdminOfLeague(supabase, leagueId);

  if (enabled) {
    const { data: current, error } = await getAdminClient()
      .from('leagues')
      .select('spectate_token')
      .eq('id', leagueId)
      .maybeSingle();
    if (error) throw new Error(`setLeagueEmbed:read: ${error.message}`);

    if (current?.spectate_token) {
      // Already enabled — return the existing token without rotating.
      return current.spectate_token;
    }

    const newToken = crypto.randomUUID();
    expectAffected(
      await supabase
        .from('leagues')
        .update({ spectate_token: newToken })
        .eq('id', leagueId)
        .select('id'),
      'setLeagueEmbed:enable',
    );

    revalidatePath(`/admin/liga/${leagueId}`);
    return newToken;
  }

  expectAffected(
    await supabase
      .from('leagues')
      .update({ spectate_token: null })
      .eq('id', leagueId)
      .select('id'),
    'setLeagueEmbed:disable',
  );

  revalidatePath(`/admin/liga/${leagueId}`);
  return null;
}
